/* Opens a guide in a sealed frame: it can run and save, but can't touch the shelf's page, sign-in or storage. */
let bridge;
const embed = v => JSON.stringify(v).replace(/</g, '\\u003c');

export async function openGuide(host, {html, title, work, kid = false, couple = null}) {
  bridge ||= await fetch(new URL('bridge.js', import.meta.url)).then(r => { if (!r.ok) throw new Error('Part of the shelf didn’t load.'); return r.text(); });
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random());
  const boot = {id, origin: location.origin, stores: work.stores, place: work.place, kid, couple: couple && couple.me};
  // In a kid's section a guide may not call online services (such as Microsoft's voices); the browser's own voices still read aloud.
  const seal = kid ? `<meta http-equiv="Content-Security-Policy" content="connect-src 'none'">` : '';
  // The guides have their own dark mode too, so the Dark Reader extension leaves them alone.
  const start = `${seal}<meta name="darkreader-lock"><script>window.__SHELF=${embed(boot)}</script><script>${bridge}</script>`;
  const at = html.match(/<head[^>]*>/i);
  const frame = document.createElement('iframe');
  frame.title = title;
  frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-forms allow-modals');
  frame.allow = 'clipboard-write; autoplay';
  frame.srcdoc = at ? html.slice(0, at.index + at[0].length) + start + html.slice(at.index + at[0].length) : start + html;

  let stopCouple = null;
  const send = msg => frame.contentWindow && frame.contentWindow.postMessage({shelf: id, ...msg}, '*');
  const hear = e => {
    const m = e.data;
    if (e.source !== frame.contentWindow || !m || m.shelf !== id) return;
    if (m.type === 'set' && typeof m.key === 'string') work.set(m.key, m.value === null ? null : String(m.value));
    if (m.type === 'place') work.setPlace(String(m.hash).slice(0, 200));
    if (couple && m.type === 'couple-watch' && !stopCouple) stopCouple = couple.watch(docs => send({type: 'couple-docs', docs}));
    if (couple && m.type === 'couple-set') couple.set(m.key, m.data).then(() => send({type: 'couple-saved', n: m.n}), err => send({type: 'couple-saved', n: m.n, error: err.message || 'error'}));
  };
  window.addEventListener('message', hear);
  host.append(frame);
  return () => { window.removeEventListener('message', hear); if (stopCouple) stopCouple(); frame.remove(); };
}
