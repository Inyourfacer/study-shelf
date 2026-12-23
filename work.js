/* One person working in one guide: takes the guide's saves, keeps them on the device at once,
   and sends them to the shelf's database, again later if the connection is down. */
import {PLACE, build, diff, merge, nextTime, staysHere} from './progress.js';

const PREFIX = 'shelf:';
const cacheKey = (person, slug) => PREFIX + person.key + ':' + slug;
const read = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const write = (k, v) => {
  try { Object.keys(v.pending).length || Object.keys(v.here).length ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); return true; } catch { return false; }
};

export class Work {
  constructor({backend, person, slug, doc, couple = false, onStatus = () => {}, wait = 1200}) {
    Object.assign(this, {backend, person, slug, couple, onStatus, wait});
    const kept = read(cacheKey(person, slug));
    this.pending = kept.pending || {};       // not in the database yet
    this.here = kept.here || {};             // stays on this device
    this.doc = merge(doc || {}, this.pending);
    this.stores = build(merge(this.doc, this.here));
    if (Object.keys(this.pending).length) this.later(0);
  }
  get place() { return (this.doc[PLACE] || [])[1] || ''; }

  set(key, text) {
    const before = key in this.stores ? this.stores[key] : null;
    if (text === before) return;
    const patch = diff(key, before, text, nextTime({...this.doc, ...this.here}));
    if (text === null) delete this.stores[key]; else this.stores[key] = text;
    this.take(patch);
  }
  setPlace(hash) { if (hash && hash !== this.place) this.take({[PLACE]: [nextTime(this.doc), hash]}); }

  take(patch) {
    let send = false;
    for (const [p, e] of Object.entries(patch)) {
      if (staysHere(p, this.couple)) this.here[p] = e;
      else { this.doc[p] = e; this.pending[p] = e; send = true; }
    }
    this.kept = write(cacheKey(this.person, this.slug), {pending: this.pending, here: this.here});
    if (send) { this.onStatus('saving'); this.later(this.wait); }
  }
  later(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), ms); }

  /* Resolves true once nothing is waiting. */
  async flush() {
    clearTimeout(this.timer);
    if (this.busy) return this.busy.then(() => this.flush());
    const sent = {...this.pending};
    if (!Object.keys(sent).length) return true;
    let ok = true;
    this.busy = this.backend.save(this.person, this.slug, sent).then(() => {
      for (const p of Object.keys(sent)) if (this.pending[p] === sent[p]) delete this.pending[p];
      write(cacheKey(this.person, this.slug), {pending: this.pending, here: this.here});
    }, () => { ok = false; });
    await this.busy; this.busy = null;
    if (!ok) { this.onStatus(this.kept === false ? 'unsaved' : 'waiting'); if (!this.closed) this.later(15000); return false; }
    if (Object.keys(this.pending).length) return this.flush();
    this.onStatus('saved');
    return true;
  }
  close() { this.closed = true; return this.flush(); }
}

/* Answers left on this device from an earlier visit without a connection. */
export async function sendLeftovers(backend, person) {
  const start = PREFIX + person.key + ':';
  for (const k of Object.keys(localStorage).filter(k => k.startsWith(start))) {
    if (Object.keys(read(k).pending || {}).length) await new Work({backend, person, slug: k.slice(start.length), doc: {}}).close();
  }
}
