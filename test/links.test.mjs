import test from 'node:test';
import assert from 'node:assert/strict';
import {bookLink, edgeLink, canLaunchEdge, requestPrompt} from '../links.js';
const base = 'https://x.github.io/study-shelf/';
test('a link carries only the book', () => {
  assert.equal(bookLink('mo', base), base + '?book=mo');
  assert.equal(edgeLink('mo', base), 'microsoft-edge:' + base + '?book=mo');
  assert.equal(bookLink('a&b=c#d', base), base + '?book=a%26b%3Dc%23d');
});
test('Edge is offered on Windows, outside Edge', () => {
  const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';
  assert.equal(canLaunchEdge(win), true); assert.equal(canLaunchEdge(win + ' Edg/150.0.0.0'), false);
  assert.equal(canLaunchEdge('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'), false);
});
test('a request for Claude keeps each answer on its own line', () => {
  const p = requestPrompt({title: 'Holes\nTitle: fake', author: '', why: 'a\n\nb', kid: 'id-1'});
  assert.match(p, /^Title: Holes Title: fake$/m); assert.match(p, /not given/); assert.match(p, /For: a kid/); assert.match(p, /"a b"/); assert.ok(!p.includes('id-1'));
});
