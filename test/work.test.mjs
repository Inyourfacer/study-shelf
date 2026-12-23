import test from 'node:test';
import assert from 'node:assert/strict';
import {merge} from '../progress.js';

const data = new Map();
globalThis.localStorage = new Proxy({
  getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); }
}, {ownKeys: () => [...data.keys()], getOwnPropertyDescriptor: () => ({enumerable: true, configurable: true})});
const {Work, sendLeftovers} = await import('../work.js');

const person = {key: 'kid:1'};
const shelf = () => ({docs: {}, down: false, saves: 0, async save(p, slug, patch) {
  if (this.down) throw new Error('offline'); this.saves++;
  this.docs[slug] = merge(this.docs[slug] || {}, structuredClone(patch));
}});
const open = (backend, slug = 'mo', extra = {}) => new Work({backend, person, slug, doc: backend.docs[slug], wait: 1e6, ...extra});

test('answers reach the shelf and come back on the next visit', async () => {
  data.clear(); const b = shelf(); const w = open(b);
  w.set('sg-mo', '{"done":{"a":true}}'); w.setPlace('#a');
  assert.equal(await w.close(), true);
  const next = open(b); clearTimeout(next.timer);
  assert.deepEqual(next.stores, {'sg-mo': '{"done":{"a":true}}'}); assert.equal(next.place, '#a');
  assert.equal(data.size, 0, 'nothing left on the device');
});
test('without a connection answers wait on the device, then go', async () => {
  data.clear(); const b = shelf(); b.down = true; const w = open(b); let status; w.onStatus = s => { status = s; };
  w.set('sg-mo', '{"note":"hello"}');
  assert.equal(await w.close(), false); assert.equal(status, 'waiting');
  assert.deepEqual(open(b, 'mo').stores, {'sg-mo': '{"note":"hello"}'}, 'still there after a reload');
  b.down = false; await sendLeftovers(b, person);
  assert.equal(b.docs.mo['/sg-mo/note'][1], 'hello'); assert.equal(data.size, 0);
});
test('something typed while a save is on its way is not lost', async () => {
  data.clear(); const b = shelf(); const w = open(b); const save = b.save.bind(b);
  b.save = async (...a) => { if (!b.saves) w.set('sg-mo', '{"note":"two"}'); return save(...a); };
  w.set('sg-mo', '{"note":"one"}'); await w.close();
  assert.equal(b.docs.mo['/sg-mo/note'][1], 'two');
});
test('voice and light stay on this device', async () => {
  data.clear(); const b = shelf(); const w = open(b);
  w.set('sg-mo', '{"theme":"dark","done":{"a":true}}'); await w.close();
  assert.deepEqual(Object.keys(b.docs.mo), ['/sg-mo/done/a']);
  assert.equal(JSON.parse(open(b).stores['sg-mo']).theme, 'dark');
});
test('two people on one device stay apart', async () => {
  data.clear(); const b = shelf(); b.down = true; const w = open(b); w.set('sg-mo', '{"note":"mine"}'); await w.close();
  const other = new Work({backend: b, person: {key: 'kid:2'}, slug: 'mo', doc: {}, wait: 1e6});
  assert.deepEqual(other.stores, {});
});
