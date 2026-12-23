import test from 'node:test';
import assert from 'node:assert/strict';
import {build, diff, doneCount, merge, nextTime, staysHere} from '../progress.js';

const J = JSON.stringify;
const roundtrip = value => JSON.parse(build(diff('k', null, J(value), 1)).k);

test('a guide gets back exactly what it saved', () => {
  const state = {done: {a: true, b: false}, notes: {'x/y~z': 'hi', '': 'blank key'}, list: [1, {a: 2}], empty: {}, none: [], nil: null, n: 0, s: ''};
  assert.deepEqual(roundtrip(state), state);
});
test('plain text is kept as plain text', () => {
  assert.deepEqual(build(diff('t', null, 'dark', 1)), {t: 'dark'});
  assert.deepEqual(build(diff('t', null, '12', 1)), {t: '12'});
  assert.deepEqual(build(diff('t', null, '', 1)), {t: ''});
});
test('only what changed is sent', () => {
  assert.deepEqual(diff('k', J({a: 1, b: 2}), J({a: 1, b: 3}), 5), {'/k/b': [5, 3]});
  assert.deepEqual(diff('k', J({a: 1}), J({a: 1}), 5), {});
});
test('two devices keep both sets of answers, in either order', () => {
  const start = diff('k', null, J({done: {a: true}, note: 'old'}), 1);
  const tablet = diff('k', J({done: {a: true}, note: 'old'}), J({done: {a: true, b: true}, note: 'old'}), 10);
  const phone = diff('k', J({done: {a: true}, note: 'old'}), J({done: {a: true, c: true}, note: 'new'}), 11);
  const want = {done: {a: true, b: true, c: true}, note: 'new'};
  assert.deepEqual(JSON.parse(build(merge(merge(start, tablet), phone)).k), want);
  assert.deepEqual(JSON.parse(build(merge(merge(start, phone), tablet)).k), want);
});
test('an old tablet cannot bring back an older answer', () => {
  const doc = merge(diff('k', null, J({a: 'new'}), 20), diff('k', null, J({a: 'old'}), 10));
  assert.equal(JSON.parse(build(doc).k).a, 'new');
});
test('a retaken quiz stays cleared', () => {
  const s1 = J({quiz: {s1: {0: 2, 1: 1}}}), s2 = J({quiz: {}});
  const doc = merge(diff('k', null, s1, 1), diff('k', s1, s2, 2));
  assert.deepEqual(JSON.parse(build(doc).k), {quiz: {}});
  assert.deepEqual(JSON.parse(build(merge(doc, diff('k', null, s1, 1))).k), {quiz: {}});
  const again = merge(doc, diff('k', s2, J({quiz: {s1: {0: 3}}}), 3));
  assert.deepEqual(JSON.parse(build(again).k), {quiz: {s1: {0: 3}}});
});
test('a value that turns into a group, or back, follows the newest', () => {
  const a = J({x: 5}), b = J({x: {y: 1}});
  assert.deepEqual(JSON.parse(build(merge(diff('k', null, a, 1), diff('k', a, b, 2))).k), {x: {y: 1}});
  assert.deepEqual(JSON.parse(build(merge(diff('k', null, b, 1), diff('k', b, a, 2))).k), {x: 5});
});
test('names like __proto__ are only data', () => {
  build({'/__proto__/polluted': [1, true], '/k/__proto__/polluted': [1, true]});
  assert.equal({}.polluted, undefined);
});
test('a slow clock can still change an answer', () => {
  assert.equal(nextTime({'/k/a': [5000, 1]}, 100), 5001);
  assert.equal(nextTime({}, 100), 100);
});
test('device settings stay on the device', () => {
  for (const p of ['/sg-mo/theme', '/sg-mo/voice', '/apb-course-v1/voice/rate', '/coi-theme', '/mfc-voice', '/mfc-guide-v1/sync/on']) assert.ok(staysHere(p), p);
  for (const p of ['/sg-mo/done/a', '/sg-mo/ex-a-b/0', '/mfc-guide-v1/p/a/ours']) assert.ok(!staysHere(p), p);
  assert.ok(staysHere('/mfc-guide-v1/p/a/ours', true));
});
test('finished sessions are counted', () => {
  assert.equal(doneCount({'/k/done/a': [1, true], '/k/done/b': [1, false], '/k/done/c': [2], '/k/other/done/d': [1, true]}), 1);
});
