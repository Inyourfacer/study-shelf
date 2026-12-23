/* The pretend family: everything stays in this browser. Used until the shelf is connected, and for testing. */
import {merge, doneCount} from './progress.js';

const KEY = 'shelf-demo-v1', TOO_MANY = 'You’ve asked for ten books already. Wait for a parent to answer some.';
const KIDS = [{id: 'ava', name: 'Ava', avatar: '🦊', pin: '1234'}, {id: 'ben', name: 'Ben', avatar: '🐢', pin: '1234'}];
const PARENTS = [{id: 'dad', name: 'Dad', seat: 'a'}, {id: 'mom', name: 'Mom', seat: 'b'}];
const FIRST = {ava: ['psychology-of-money-teen', 'sample-guide'], ben: ['money-seeds-kids', 'sample-guide']};
const blank = () => ({access: null, progress: {}, couple: {}, removed: [], requests: []});
const load = () => { try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY))); } catch { return blank(); } };
const store = s => localStorage.setItem(KEY, JSON.stringify(s));

/* Guides a tester adds; too big for localStorage. */
const box = new Promise((ok, no) => {
  const r = indexedDB.open('shelf-demo', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('guides'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const db = async (mode, fn) => { const t = (await box).transaction('guides', mode).objectStore('guides'); return new Promise((ok, no) => { const r = fn(t); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };

export async function demo(readMeta) {
  const pages = new Map();
  for (const base of location.port === '4178' ? ['dev-books/', 'sample/'] : ['sample/']) {
    const list = await fetch(base + 'index.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (!list) continue;
    for (const f of list) { const html = await fetch(base + f).then(r => r.text()); pages.set(readMeta(html).slug, html); }
    break;
  }
  for (const [slug, html] of await Promise.all((await db('readonly', t => t.getAllKeys())).map(async k => [k, await db('readonly', t => t.get(k))]))) pages.set(slug, html);
  const metas = new Map([...pages].map(([slug, html]) => [slug, readMeta(html)]));
  const s = load();
  if (!s.access) { s.access = Object.fromEntries(Object.entries(FIRST).map(([k, v]) => [k, v.filter(x => pages.has(x))])); store(s); }

  const listed = () => [...metas.values()].filter(m => !load().removed.includes(m.slug)).sort((a, b) => a.title.localeCompare(b.title));
  const progress = key => Object.fromEntries(Object.entries(load().progress).filter(([k]) => k.startsWith(key + '|')).map(([k, v]) => [k.slice(key.length + 1), {done: doneCount(v.doc), opened: v.opened}]));
  const allowed = (person, slug) => person.type === 'parent' || (load().access[person.id] || []).includes(slug);
  const kid = id => KIDS.find(k => k.id === id);

  return {
    demo: true,
    async session() { return {role: 'device', parents: PARENTS}; },
    async signIn() {}, async signOut() {},
    async kids() { return KIDS.map(({pin, ...k}) => k); },
    async enter(id, pin) { return pin === kid(id).pin ? 'ok' : 'wrong'; },
    async books(person) {
      const p = progress(person.key);
      return listed().filter(m => allowed(person, m.slug)).map(m => ({...m, ...p[m.slug]}));
    },
    async open(person, slug) {
      if (!allowed(person, slug)) throw new Error('This book isn’t in your section.');
      const st = load(), k = person.key + '|' + slug; const had = st.progress[k] || {doc: {}};
      st.progress[k] = {...had, opened: new Date().toISOString()}; store(st);
      return {html: pages.get(slug), doc: had.doc};
    },
    async save(person, slug, patch) {
      const st = load(), k = person.key + '|' + slug; const had = st.progress[k] || {doc: {}};
      st.progress[k] = {...had, doc: merge(had.doc, patch)}; store(st);
    },
    async access() { return structuredClone(load().access); },
    async setAccess(id, slug, on) {
      const st = load(); st.access[id] = (st.access[id] || []).filter(x => x !== slug); if (on) st.access[id].push(slug); store(st);
    },
    async kidProgress() { return Object.fromEntries(KIDS.map(k => [k.id, progress('kid:' + k.id)])); },
    async items(slug) { return (metas.get(slug) || {}).items || null; },
    async putGuide(meta, html) {
      await db('readwrite', t => t.put(html, meta.slug)); pages.set(meta.slug, html); metas.set(meta.slug, meta);
      const st = load(); st.removed = st.removed.filter(x => x !== meta.slug); store(st);
    },
    async removeGuide(slug) { const st = load(); st.removed.push(slug); for (const k in st.access) st.access[k] = st.access[k].filter(x => x !== slug); store(st); },
    async requests(person) {
      return load().requests.filter(r => person.type === 'parent' || r.kid === person.id).map(r => ({...r, name: (PARENTS.find(p => p.id === r.user) || {}).name}));
    },
    async ask(person, {title, author, why}) {
      if (!title) throw new Error('Which book? Type its title.');
      const st = load(), mine = person.type === 'kid' ? {kid: person.id} : {user: person.id};
      if (mine.kid && st.requests.filter(r => r.kid === mine.kid && r.status === 'asked').length >= 10) throw new Error(TOO_MANY);
      st.requests.unshift({id: String(Math.random()), ...mine, title, author, why, status: 'asked', slug: null, at: new Date().toISOString()}); store(st);
    },
    async answerRequest(id, change) { const st = load(); Object.assign(st.requests.find(r => r.id === id), change); store(st); },
    async dropRequest(id) { const st = load(); st.requests = st.requests.filter(r => r.id !== id); store(st); },
    async couple(person) {
      const me = PARENTS.find(p => p.id === person.id), other = PARENTS.find(p => p.id !== person.id);
      const listeners = new Set(); const tell = () => listeners.forEach(fn => fn(load().couple));
      return {
        me: {seat: me.seat, name: me.name, partner: other.name},
        async set(key, data) { const st = load(); st.couple[key] = data; store(st); tell(); },
        watch(fn) {
          const hear = e => { if (e.key === KEY) tell(); };
          listeners.add(fn); window.addEventListener('storage', hear); setTimeout(tell, 0);
          return () => { listeners.delete(fn); window.removeEventListener('storage', hear); };
        }
      };
    }
  };
}
