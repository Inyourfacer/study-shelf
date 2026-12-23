/* Runs the real cloud.js against a real database holding shelf.sql, with a stand-in for the Supabase client that
   turns each call into the SQL Supabase would run, as the signed-in user. Needs a database made by:
     supabase/tests/run.sh setup
   and SHELF_PSQL, the command that opens it, e.g. "psql -d shelf_test". */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {merge} from '../progress.js';

const PSQL = process.env.SHELF_PSQL;
if (!PSQL) { console.error('Set SHELF_PSQL first; see the top of this file.'); process.exit(1); }
const IDS = {dad: '00000000-0000-0000-0000-00000000000d', mom: '00000000-0000-0000-0000-00000000000a', tablet: '00000000-0000-0000-0000-0000000000de'};
const lit = v => (v === null || v === undefined ? 'null' : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const [cmd, ...args] = PSQL.split(' ');
let user = null;
function sql(q, as = user) {
  const who = as ? `select set_config('request.jwt.claim.sub', '${as}', false) \\g /dev/null\nset role authenticated;\n` : '';
  const r = spawnSync(cmd, [...args, '-qAt', '-v', 'ON_ERROR_STOP=1'], {input: who + q + ';\n', encoding: 'utf8'});
  if (r.status) return {data: null, error: {message: (r.stderr.match(/ERROR:\s+(.*)/) || [, r.stderr])[1].trim()}};
  return {data: r.stdout.trim() ? JSON.parse(r.stdout) : null, error: null};
}
class Query {
  constructor(table) { this.t = 'public.' + table; this.where = []; }
  select(cols) { this.cols = cols; return this; }
  eq(c, v) { this.where.push(`${c} = ${lit(v)}`); return this; }
  order(c, o = {}) { this.by = c + (o.ascending === false ? ' desc' : ''); return this; }
  insert(row) { this.row = row; return this; }
  update(row) { this.change = row; return this; }
  maybeSingle() { this.one = true; return this; }
  delete() { this.del = true; return this; }
  upsert(row, o = {}) { this.row = row; this.o = o; return this; }
  run() {
    const w = this.where.length ? ' where ' + this.where.join(' and ') : '';
    if (this.del) return sql(`delete from ${this.t}${w}`);
    if (this.change) return sql(`update ${this.t} set ${Object.entries(this.change).map(([k, v]) => `${k} = ${lit(v)}`)}${w}`);
    if (this.row && !this.o) return sql(`insert into ${this.t} (${Object.keys(this.row)}) values (${Object.values(this.row).map(lit)})`);
    if (this.row) {
      const c = Object.keys(this.row).filter(k => this.row[k] !== undefined);
      const conflict = this.o.onConflict || 'family_id,key';
      return sql(`insert into ${this.t} (${c}) values (${c.map(k => lit(this.row[k]))}) on conflict (${conflict}) do ` + (this.o.ignoreDuplicates ? 'nothing' : 'update set ' + c.map(k => `${k} = excluded.${k}`)));
    }
    const inner = `select ${this.cols} from ${this.t}${w}${this.by ? ' order by ' + this.by : ''}`;
    return sql(this.one ? `select to_json(q) from (${inner}) q` : `select coalesce(json_agg(q), '[]') from (${inner}) q`);
  }
  then(ok, no) { return Promise.resolve(this.run()).then(ok, no); }
}
globalThis.window = {supabase: {createClient: () => ({
  from: t => new Query(t),
  rpc: async (fn, a = {}) => sql(`select to_json(public.${fn}(${Object.entries(a).map(([k, v]) => `${k} => ${lit(v)}`)}))`),
  auth: {
    getSession: async () => ({data: {session: user ? {user: {id: user}} : null}}),
    signInWithPassword: async ({email}) => { user = IDS[email.split('@')[0]] || null; return {error: user ? null : {message: 'Invalid login credentials'}}; },
    signOut: async () => { user = null; }
  }
})}};
const {cloud} = await import('../cloud.js');
const api = await cloud({url: 'x', key: 'x'});
const meta = (slug, audience, more = {}) => ({slug, title: `It's ${slug}`, subtitle: 'Sub', author: 'Someone', sessions: 3, audience, cover: {color: '#123456', art: '<svg></svg>'}, items: ['one', 'one/a'], ...more});
let ava, ben, dad;

test('signing in', async () => {
  assert.equal(await api.session(), null);
  await assert.rejects(api.signIn('nobody', 'x'), /don’t match/);
  await api.signIn(' Dad ', 'x');
  const s = await api.session(); assert.equal(s.role, 'parent'); assert.equal(s.parents[0].name, 'Dad');
  dad = {type: 'parent', id: s.parents[0].id, key: 'parent:dad'};
  const kids = await api.kids(); assert.deepEqual(kids.map(k => k.name), ['Ava', 'Ben', 'Cal']);
  ava = {type: 'kid', id: kids[0].id, pin: '1234'}; ben = {type: 'kid', id: kids[1].id, pin: '5678'};
});
test('a parent adds guides, updates one, and fills sections', async () => {
  await api.putGuide(meta('mo', 'kids'), "<p>mo's page</p>"); await api.putGuide(meta('grown', 'adults', {couple: true}), '<p>g</p>');
  await api.putGuide(meta('mo', 'kids', {items: ['one']}), '<p>mo 2</p>');
  const books = await api.books(dad); assert.deepEqual(books.map(b => b.slug), ['grown', 'mo']); assert.equal(books[0].couple, true); assert.equal(books[0].html, undefined);
  assert.deepEqual(await api.items('mo'), ['one']); assert.equal(await api.items('none'), null);
  await api.setAccess(ava.id, 'mo', true); await api.setAccess(ava.id, 'mo', true); await api.setAccess(ava.id, 'grown', true); await api.setAccess(ava.id, 'grown', false);
  assert.deepEqual(await api.access(), {[ava.id]: ['mo']});
});
test('a parent reads and saves', async () => {
  const g = await api.open(dad, 'mo'); assert.equal(g.html, '<p>mo 2</p>'); assert.deepEqual(g.doc, {});
  await api.save(dad, 'mo', {'/s/done/one': [5, true], "/s/it's": [5, 'a "quoted" \\ answer']});
  assert.deepEqual((await api.open(dad, 'mo')).doc, {'/s/done/one': [5, true], "/s/it's": [5, 'a "quoted" \\ answer']});
  assert.equal((await api.books(dad)).find(b => b.slug === 'mo').done, 1);
});
test('a kid on the tablet', async () => {
  await api.signOut(); await api.signIn('tablet', 'x');
  const s = await api.session(); assert.equal(s.role, 'device'); assert.deepEqual(s.parents, []);
  assert.equal(await api.enter(ava.id, '1234'), 'ok'); assert.equal(await api.enter(ava.id, '9999'), 'wrong');
  const books = await api.books(ava); assert.deepEqual(books.map(b => [b.slug, b.done, b.opened]), [['mo', 0, null]]);
  assert.deepEqual((await api.open(ava, 'mo')).doc, {});
  await api.save(ava, 'mo', {'/s/done/one': [7, true]});
  assert.equal((await api.books(ava))[0].done, 1);
  assert.deepEqual(await api.books(ben), []);
  await assert.rejects(api.open(ben, 'mo'), e => e.pin === 'not_yours' && /isn’t in your section/.test(e.message));
  await assert.rejects(api.books({...ava, pin: '0000'}), e => e.pin === 'wrong');
});
test('the parent sees progress and can remove a guide', async () => {
  await api.signOut(); await api.signIn('dad', 'x'); await api.session();
  const p = await api.kidProgress(); assert.equal(p[ava.id].mo.done, 1); assert.ok(Date.parse(p[ava.id].mo.opened));
  await api.removeGuide('mo'); assert.deepEqual(await api.access(), {});
});
test('asking for a book, and answering', async () => {
  await api.ask(dad, {title: "Dad's book", author: 'A', why: ''}); await assert.rejects(api.ask(dad, {title: ''}), /its title/);
  await api.signOut(); await api.signIn('tablet', 'x'); await api.session();
  await api.ask(ava, {title: 'Holes', author: '', why: "it's \"great\""});
  assert.deepEqual((await api.requests(ava)).map(r => [r.title, r.why, r.status, r.kid]), [['Holes', "it's \"great\"", 'asked', ava.id]]);
  assert.deepEqual(await api.requests(ben), []);
  for (let i = 0; i < 9; i++) await api.ask(ava, {title: 'More ' + i, author: '', why: ''});
  await assert.rejects(api.ask(ava, {title: 'Eleventh', author: '', why: ''}), /ten books/);
  await api.signOut(); await api.signIn('dad', 'x'); await api.session();
  const all = await api.requests(dad); assert.equal(all.length, 11);
  const his = all.find(r => r.user), hers = all.find(r => r.title === 'Holes');
  assert.deepEqual([his.name, his.user, hers.kid], ['Dad', dad.id, ava.id]); assert.ok(Date.parse(hers.at));
  await api.answerRequest(hers.id, {status: 'shelf', slug: 'grown'}); await api.dropRequest(his.id);
  const now = await api.requests(dad); assert.equal(now.length, 10); assert.equal(now.find(r => r.id === hers.id).status, 'shelf');
});
test('both parents share Money for Couples; the tablet can’t', {skip: sql(`select to_json(to_regclass('public.mfc_docs') is not null)`, null).data !== true && 'made without Money for Couples'}, async () => {
  const d = await api.couple(); assert.deepEqual(d.me, {seat: 'a', name: 'Dad', partner: 'Mom'});
  await d.set('a', {s1: {x: 'hi'}});
  await api.signOut(); await api.signIn('mom', 'x'); await api.session();
  const m = await api.couple(); assert.equal(m.me.seat, 'b'); await m.set('b', {s1: {x: 'yo'}});
  assert.deepEqual(sql(`select json_object_agg(key, data) from public.mfc_docs`).data, {a: {s1: {x: 'hi'}}, b: {s1: {x: 'yo'}}});
  await api.signOut(); await api.signIn('tablet', 'x'); await api.session(); await assert.rejects(api.couple(), /isn't a parent/);
});
test('the browser and the database merge answers the same way', () => {
  const pick = a => a[Math.floor(Math.random() * a.length)], values = [true, false, null, 0, 1.5, '', "it's", 'é🦊', [], {}, ['a', {b: 1}]];
  const doc = () => Object.fromEntries(Array.from({length: 6}, () => ['/s/' + pick('abcdefgh'), Math.random() < .2 ? [pick([1, 2, 3])] : [pick([1, 2, 3]), pick(values)]]));
  const cases = Array.from({length: 300}, () => [doc(), doc()]);
  const {data, error} = sql(`select json_agg(public.shelf_merge(a -> 0, a -> 1) order by n) from jsonb_array_elements(${lit(cases)}) with ordinality t(a, n)`, null);
  assert.equal(error, null); cases.forEach(([a, b], i) => assert.deepEqual(data[i], merge(a, b)));
});
