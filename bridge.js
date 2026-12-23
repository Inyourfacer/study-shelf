/* Runs inside each guide's frame, before the guide's own code.
   The frame is sealed (no access to the shelf's page or storage), so this gives the guide a stand-in for
   localStorage that passes every save up to the shelf. Guides need no changes to work here.
   The shelf fills in window.__SHELF first; see frame.js. */
(() => {
  const boot = window.__SHELF || {stores: {}};
  const post = msg => parent.postMessage({shelf: boot.id, ...msg}, boot.origin || '*');

  const mem = new Map(Object.entries(boot.stores));
  const storage = {
    getItem: k => (mem.has(String(k)) ? mem.get(String(k)) : null),
    setItem(k, v) { mem.set(String(k), String(v)); post({type: 'set', key: String(k), value: String(v)}); },
    removeItem(k) { if (mem.delete(String(k))) post({type: 'set', key: String(k), value: null}); },
    clear() { [...mem.keys()].forEach(k => storage.removeItem(k)); },
    key: i => [...mem.keys()][i] ?? null,
    get length() { return mem.size; }
  };
  Object.defineProperty(window, 'localStorage', {configurable: true, get: () => storage});
  const temp = new Map();
  Object.defineProperty(window, 'sessionStorage', {configurable: true, get: () => ({
    getItem: k => (temp.has(k) ? temp.get(k) : null), setItem: (k, v) => temp.set(k, String(v)),
    removeItem: k => temp.delete(k), clear: () => temp.clear()})});

  /* Menu links like #s3 would otherwise resolve against the shelf's address and leave the guide. */
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    const to = a.getAttribute('href');
    if (to.length > 1) location.hash = to;
  });
  if (boot.place) location.hash = boot.place;
  window.addEventListener('hashchange', () => post({type: 'place', hash: location.hash}));

  /* Read aloud with the best voice here: natural ones first (Edge has them), in this device's own English. */
  const synth = window.speechSynthesis;
  if (synth) {
    const all = synth.getVoices.bind(synth), speak = synth.speak.bind(synth);
    const rank = v => (/natural/i.test(v.name) ? 0 : 2) + (v.lang.replace('_', '-') === navigator.language ? 0 : 1);
    const best = () => all().sort((a, b) => rank(a) - rank(b));
    Object.defineProperty(synth, 'getVoices', {configurable: true, value: best});
    Object.defineProperty(synth, 'speak', {configurable: true, value: u => {
      if (!u.voice) { const v = best().find(x => /^en/i.test(x.lang)); if (v && /natural/i.test(v.name)) u.voice = v; }
      speak(u);
    }});
  }

  /* Two-person guides: the partner's answers, relayed by the shelf (which holds the sign-in). */
  if (boot.couple) {
    const listeners = new Set(); const waiting = new Map(); let n = 0;
    window.addEventListener('message', e => {
      if (e.source !== parent || !e.data || e.data.shelf !== boot.id) return;
      if (e.data.type === 'couple-docs') listeners.forEach(fn => fn(e.data.docs));
      if (e.data.type === 'couple-saved' && waiting.has(e.data.n)) {
        const {ok, no} = waiting.get(e.data.n); waiting.delete(e.data.n);
        e.data.error ? no({code: e.data.error}) : ok();
      }
    });
    window.SHELF_COUPLE = {
      me: boot.couple,
      db: {
        collection: () => ({onSnapshot(cb) {
          const fn = docs => cb({docs: Object.entries(docs).map(([id, data]) => ({id, exists: true, data: () => data}))});
          listeners.add(fn); post({type: 'couple-watch'});
          return () => listeners.delete(fn);
        }}),
        doc: path => ({set: data => new Promise((ok, no) => {
          waiting.set(++n, {ok, no}); post({type: 'couple-set', n, key: path.split('/')[1], data});
        })})
      }
    };
  }
  window.SHELF = {kid: !!boot.kid};
  window.addEventListener('DOMContentLoaded', () => post({type: 'ready'}));
})();
