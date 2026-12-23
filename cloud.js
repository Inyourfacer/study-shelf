/* The real shelf: Bank of Dad's Supabase project and logins, plus the tables in supabase/shelf.sql. */
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';
const LIB_HASH = 'sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p';
const INFO = 'slug,title,subtitle,author,sessions,audience,couple,cover';

const library = () => new Promise((ok, no) => {
  if (window.supabase) return ok();
  const s = document.createElement('script');
  Object.assign(s, {src: LIB, integrity: LIB_HASH, crossOrigin: 'anonymous', onload: ok, onerror: () => no(new Error('Couldn’t load the sign-in library. Check your connection.'))});
  document.head.append(s);
});
const must = ({data, error}) => { if (error) throw new Error(error.message); return data; };
const PIN = {wrong: 'That PIN isn’t right.', locked: 'Too many tries. Wait a minute, then try again.', no_pin: 'This kid has no PIN yet. Set one in Bank of Dad.', not_yours: 'This book isn’t in your section.', too_many: 'You’ve asked for ten books already. Wait for a parent to answer some.'};
const kidMust = r => { const d = must(r); if (d.status !== 'ok') throw Object.assign(new Error(PIN[d.status] || d.status), {pin: d.status}); return d; };

export async function cloud(cfg) {
  await library();
  // Default storage on purpose: this site and Bank of Dad share an address, so one sign-in serves both.
  const sb = window.supabase.createClient(cfg.url, cfg.key);
  let me = null;
  const kidArgs = person => ({p_kid: person.id, p_pin: person.pin});

  return {
    async session() {
      const {data} = await sb.auth.getSession();
      if (!data || !data.session) return null;
      const id = data.session.user.id;
      me = must(await sb.from('members').select('user_id,family_id,role,display_name').eq('user_id', id).maybeSingle());
      if (!me) { await sb.auth.signOut({scope: 'local'}); throw new Error('This login isn’t part of a Bank of Dad family.'); }
      return {role: me.role, parents: me.role === 'parent' ? [{id, name: me.display_name}] : []};
    },
    async signIn(user, password) {
      const u = user.trim().toLowerCase();
      const {error} = await sb.auth.signInWithPassword({email: u.includes('@') ? u : u + '@bankofdad.local', password});
      if (error) throw new Error(/invalid/i.test(error.message) ? 'That username and password don’t match.' : error.message);
    },
    async signOut() { me = null; await sb.auth.signOut({scope: 'local'}); },
    async kids() { return must(await sb.from('kids').select('id,name,avatar').order('name')); },
    // Not Bank of Dad's kid_sign_in: that would open the kid's bank account.
    async enter(id, pin) { return must(await sb.rpc('verify_kid_pin', {p_kid: id, p_pin: pin})); },

    async books(person) {
      if (person.type === 'kid') return kidMust(await sb.rpc('shelf_kid_books', kidArgs(person))).books;
      const [books, mine] = await Promise.all([sb.from('shelf_guides').select(INFO).order('title'), sb.rpc('shelf_my_progress')]);
      const p = must(mine); return must(books).map(b => ({...b, ...p[b.slug]}));
    },
    async open(person, slug) {
      if (person.type === 'kid') return kidMust(await sb.rpc('shelf_kid_open', {...kidArgs(person), p_slug: slug}));
      return must(await sb.rpc('shelf_open', {p_slug: slug}));
    },
    async save(person, slug, patch) {
      if (person.type === 'kid') return kidMust(await sb.rpc('shelf_kid_save', {...kidArgs(person), p_slug: slug, p_patch: patch}));
      must(await sb.rpc('shelf_save', {p_slug: slug, p_patch: patch}));
    },
    async access() {
      const out = {};
      must(await sb.from('shelf_access').select('kid_id,slug')).forEach(r => (out[r.kid_id] ||= []).push(r.slug));
      return out;
    },
    async setAccess(kid, slug, on) {
      must(on ? await sb.from('shelf_access').upsert({kid_id: kid, slug, family_id: me.family_id}, {onConflict: 'kid_id,slug', ignoreDuplicates: true})
        : await sb.from('shelf_access').delete().eq('kid_id', kid).eq('slug', slug));
    },
    async kidProgress() { return must(await sb.rpc('shelf_kid_progress')); },
    async items(slug) { const r = must(await sb.from('shelf_guides').select('items').eq('slug', slug).maybeSingle()); return r && r.items; },
    async putGuide({slug, title, subtitle, author, sessions, audience, couple, cover, items}, html) {
      must(await sb.from('shelf_guides').upsert({family_id: me.family_id, slug, title, subtitle, author, sessions, audience, couple: !!couple, cover, items, html, updated_at: new Date().toISOString()}, {onConflict: 'family_id,slug'}));
    },
    async removeGuide(slug) { must(await sb.from('shelf_guides').delete().eq('slug', slug)); },
    async requests(person) {
      if (person.type === 'kid') return kidMust(await sb.rpc('shelf_kid_requests', kidArgs(person))).requests;
      const [asked, people] = await Promise.all([sb.from('shelf_requests').select('id,kid_id,user_id,title,author,why,status,slug,created_at').order('created_at', {ascending: false}), sb.from('members').select('user_id,display_name')]);
      const names = Object.fromEntries(must(people).map(p => [p.user_id, p.display_name]));
      return must(asked).map(({kid_id, user_id, created_at, ...r}) => ({...r, kid: kid_id, user: user_id, name: names[user_id], at: created_at}));
    },
    async ask(person, {title, author, why}) {
      if (!title) throw new Error('Which book? Type its title.');
      if (person.type === 'kid') return void kidMust(await sb.rpc('shelf_kid_request', {...kidArgs(person), p_title: title, p_author: author, p_why: why}));
      must(await sb.from('shelf_requests').insert({family_id: me.family_id, user_id: me.user_id, title, author, why}));
    },
    async answerRequest(id, {status, slug}) { must(await sb.from('shelf_requests').update({status, slug}).eq('id', id)); },
    async dropRequest(id) { must(await sb.from('shelf_requests').delete().eq('id', id)); },
    // Money for Couples: the two parents' shared answers, in the tables it already has.
    async couple() {
      const who = must(await sb.rpc('mfc_me')); const fam = who.family_id; const docs = {};
      return {
        me: {seat: who.seat, name: who.name, partner: who.partner},
        async set(key, data) { must(await sb.from('mfc_docs').upsert({family_id: fam, key, data, updated_at: new Date().toISOString()})); docs[key] = data; },
        watch(fn) {
          let over = false;
          const all = async () => { const {data} = await sb.from('mfc_docs').select('key,data').eq('family_id', fam); if (data && !over) { data.forEach(r => { docs[r.key] = r.data; }); fn(docs); } };
          const ch = sb.channel('shelf-mfc-' + fam).on('postgres_changes', {event: '*', schema: 'public', table: 'mfc_docs', filter: 'family_id=eq.' + fam},
            e => { if (e.new && e.new.key) { docs[e.new.key] = e.new.data; fn(docs); } }).subscribe(st => { if (st === 'SUBSCRIBED') all(); });
          const seen = () => { if (document.visibilityState === 'visible') all(); };
          all(); document.addEventListener('visibilitychange', seen);
          return () => { over = true; document.removeEventListener('visibilitychange', seen); sb.removeChannel(ch); };
        }
      };
    }
  };
}
