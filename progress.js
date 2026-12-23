/* Answers, stored one by one so two devices can be merged without wiping each other.
   A "doc" maps a path to [time, value], or to [time] for something that was removed:
     {"/sg-mo/done/the-swap": [1798000000000, true]}
   Lists count as one answer; everything else is split down to single values. */

const esc = s => String(s).replace(/~/g, '~0').replace(/\//g, '~1');
const unesc = s => s.replace(/~1/g, '/').replace(/~0/g, '~');
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const PLACE = '/@place';

/* What a guide keeps in localStorage is text. Read objects and lists so they can be split; leave other text alone. */
export function parse(text) {
  if (text === null || text === undefined) return undefined;
  try { const v = JSON.parse(text); return v !== null && typeof v === 'object' ? v : text; } catch { return text; }
}

export function flatten(value, path, out = {}) {
  if (value === undefined) return out;
  if (isObj(value) && Object.keys(value).length) for (const k of Object.keys(value)) flatten(value[k], path + '/' + esc(k), out);
  else out[path] = value;
  return out;
}

/* The changes that turn one saved text into the next. */
export function diff(key, before, after, time) {
  const a = flatten(parse(before), '/' + esc(key)), b = flatten(parse(after), '/' + esc(key)), patch = {};
  for (const p of Object.keys(b)) if (!(p in a) || !same(a[p], b[p])) patch[p] = [time, b[p]];
  for (const p of Object.keys(a)) if (!(p in b)) patch[p] = [time];
  return patch;
}

/* Newest wins, answer by answer. supabase/shelf.sql does the same on the server. */
export function merge(doc, patch) {
  const out = {...doc};
  for (const p of Object.keys(patch)) if (!out[p] || patch[p][0] >= out[p][0]) out[p] = patch[p];
  return out;
}

/* Never behind what is already saved, so a device with a slow clock can still change an answer. */
export const nextTime = (doc, now = Date.now()) => Math.max(now, ...Object.values(doc).map(e => e[0] + 1));

/* Back to the text a guide expects to find: {storageKey: text}. */
export function build(doc) {
  const root = Object.create(null);
  const entries = Object.entries(doc).filter(([p, e]) => p !== PLACE && e.length > 1).sort((x, y) => x[1][0] - y[1][0]);
  for (const [path, [, value]] of entries) {
    const keys = path.split('/').slice(1).map(unesc), last = keys.pop();
    let at = root;
    for (const k of keys) { if (!isObj(at[k])) at[k] = Object.create(null); at = at[k]; }
    if (isObj(value) && isObj(at[last])) continue; // an empty box that has been filled since
    at[last] = isObj(value) ? Object.create(null) : value;
  }
  return Object.fromEntries(Object.entries(root).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
}

/* Settings that belong to this device: voices differ between devices, and so may the light.
   In a couple's guide the partners' answers (p) travel through their own shared table instead. */
const SETTINGS = new Set(['theme', 'voice', 'rate', 'nopunct', 'sync', 'who']);
export function staysHere(path, couple = false) {
  const [, store, key] = path.split('/');
  return /-(theme|voice)$/.test(store) || SETTINGS.has(key) || (couple && key === 'p');
}

/* Every guide marks a finished session as done: {<session>: true}. */
export const doneCount = doc => Object.entries(doc).filter(([p, e]) => /^\/[^/]+\/done\/[^/]+$/.test(p) && e[1] === true).length;
