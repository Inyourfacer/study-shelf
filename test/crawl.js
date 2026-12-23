/* Used with drive.html: fills in every field on every page of a guide, reopens it as a fresh device, and compares. */
const FIELDS = `main input:not([type=file]):not([type=button]), main select, main textarea`;
const inGuide = async ({pages, fields, fill}) => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
  const skip = e => e.closest('.player, dialog') || e.readOnly || ['chs', 'lg-t', 'lg-o', 'lg-c', 'lg-n', 'rate'].includes(e.id) || /speed|voice|punctuation|code/i.test(e.getAttribute('aria-label') || (e.parentElement && e.parentElement.textContent.length < 40 && e.parentElement.textContent) || '') && !e.closest('.lec, #act, #ex');
  const all = pages || [...document.querySelectorAll('nav a[href^="#"]')].map(a => a.getAttribute('href'));
  for (const p of [...new Set(all)]) {
    location.hash = p; await wait(60);
    if (fill) for (let i = 0; i < 400; i++) { // the page may redraw after each change, so look again every time
      const list = [...document.querySelectorAll(fields)].filter(e => !skip(e)); const e = list[i]; if (!e) break;
      if (e.type === 'checkbox') { if (!e.checked && !e.disabled) e.click(); }
      else if (e.type === 'radio') { if (!e.disabled) e.click(); }
      else if (e.tagName === 'SELECT') { e.selectedIndex = Math.min(e.options.length - 1, 1 + i % Math.max(1, e.options.length - 1)); e.dispatchEvent(new Event('change', {bubbles: true})); }
      else { e.value = e.type === 'range' ? String(+e.min + (i % 3 + 1) * (+e.step || 1)) : e.type === 'number' || e.inputMode === 'decimal' || e.inputMode === 'numeric' ? String(100 + i) : 'Answer ' + i + ' <b>&"\'/~';
        e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }
    }
    if (fill) for (const b of [...document.querySelectorAll('main button')].filter(b => /^(Mark (session|this)|Mark session (done|complete))/.test(b.textContent.trim()))) b.click();
    await wait(30);
    out[p] = [...document.querySelectorAll(fields)].filter(e => !skip(e)).map(e => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value));
  }
  return {pages: [...new Set(all)], out, errors: window.ERRS, done: document.querySelectorAll('nav .done, nav a').length};
};
window.crawl = async (slug, opts = {}) => {
  await open_(slug, opts);
  await run(inGuide, {fields: FIELDS, fill: true});                      // first pass may reveal more fields
  const a = await run(inGuide, {fields: FIELDS, fill: true});
  const settled = await run(inGuide, {fields: FIELDS, fill: false});
  await open_(slug, opts);                                               // clears this device; only the shelf's copy is left
  const b = await run(inGuide, {fields: FIELDS, fill: false});
  const diff = settled.pages.filter(p => JSON.stringify(settled.out[p]) !== JSON.stringify(b.out[p]));
  const k = (opts.who || 'x') + '|' + slug;
  const {doneCount} = await import('../progress.js');
  return {slug, pages: b.pages.length, fields: Object.values(settled.out).flat().length, answers: Object.keys(store[k] || {}).length, done: doneCount(store[k] || {}), differ: diff.map(p => [p, settled.out[p].map((v, i) => [i, v, b.out[p][i]]).filter(x => x[1] !== x[2]).slice(0, 3), settled.out[p].length, b.out[p].length]), errors: [...a.errors, ...b.errors].slice(0, 4)};
};

/* The same idea for buttons: press every answer button, then compare how each page is drawn after reopening. */
const pressAll = async ({pages, press}) => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), out = {}; let pressed = 0;
  const avoid = /play|pause|stop|resume|listen|download|copy|print|save|reset|retake|again|clear|remove|delete|start over|mark (this )?session|completed|done|voice|test|shuffle|^×$|←|→|alone|together|practice|our own|names|load code/i;
  const all = pages || [...new Set([...document.querySelectorAll('nav a[href^="#"]')].map(a => a.getAttribute('href')))];
  for (const p of all) {
    location.hash = p; await wait(50);
    if (press) for (let i = 0; i < 300; i++) {
      const b = [...document.querySelectorAll('main button')].filter(x => !x.closest('.player, a, dialog') && !avoid.test(x.textContent + ' ' + (x.getAttribute('aria-label') || '')))[i];
      if (!b) break; if (b.disabled) continue; b.click(); pressed++;
    }
  }
  for (const p of all) { location.hash = p; await wait(50); out[p] = document.querySelector('main').innerHTML.replace(/<select[^>]*voice[\s\S]*?<\/select>/gi, ''); }
  return {pages: all, out, pressed, errors: window.ERRS};
};
window.buttons = async (slug, opts = {}) => {
  await open_(slug, {...opts, who: 'btn'}); const a = await run(pressAll, {press: true});
  await open_(slug, {...opts, who: 'btn'}); const b = await run(pressAll, {pages: a.pages, press: false});
  const at = (x, y) => { let i = 0; while (x[i] === y[i] && i < x.length) i++; return [x.slice(i - 40, i + 60), y.slice(i - 40, i + 60)]; };
  return {slug, pressed: a.pressed, differ: a.pages.filter(p => a.out[p] !== b.out[p]).map(p => [p, ...at(a.out[p], b.out[p])]).slice(0, 3), errors: [...a.errors, ...b.errors].slice(0, 4)};
};

/* Money for Couples: each parent answers alone, neither sees the other's answers, then both show together. */
window.pair = async () => {
  const {demo} = await import('../demo.js'), {readMeta} = await import('../meta.js');
  localStorage.removeItem('shelf-demo-v1'); const wait = ms => new Promise(r => setTimeout(r, ms));
  const api = await demo(readMeta), out = {};
  const as = async id => {
    const kept = localStorage.getItem('shelf-demo-v1'); const c = await api.couple({id});
    await open_('money-for-couples', {who: id, couple: c}); if (kept) localStorage.setItem('shelf-demo-v1', kept); await wait(400);
  };
  const go = async (mode, who) => run(async ({mode, who}) => {
    location.hash = '#s2'; await new Promise(r => setTimeout(r, 80));
    const c = s => { const b = document.querySelector(s); if (!b) throw new Error('missing ' + s); b.click(); };
    c(`[data-m="${mode}"]`); if (who) c(`[data-w="${who}"]`); await new Promise(r => setTimeout(r, 60));
    return {bar: document.querySelector('#modebar').innerText.replace(/\s+/g, ' '), main: document.querySelector('main').innerText};
  }, {mode, who});
  const type = text => run(async text => { let t; for (let i = 0; i < 40 && !t; i++) { t = [...document.querySelectorAll('main textarea, main input[type=text]')].filter(e => !e.readOnly && e.offsetParent)[0]; if (!t) await new Promise(r => setTimeout(r, 50)); } t.value = text; t.dispatchEvent(new Event('input', {bubbles: true})); await new Promise(r => setTimeout(r, 1500)); return t.id || t.placeholder; }, text);
  const seen = word => run(w => [...document.querySelectorAll('main textarea, main input')].some(e => e.value.includes(w) && e.offsetParent) || document.querySelector('main').innerText.includes(w), word);
  await as('dad'); out.dadBar = (await go('ours', 'a')).bar; out.typed = await type('DAD-SECRET');
  await as('mom'); out.momBar = (await go('ours')).bar; out.momSeesDadAlone = await seen('DAD-SECRET'); await type('MOM-SECRET');
  await go('ours', 'together'); await run(() => { const b = [...document.querySelectorAll('main button')].find(x => /compare/i.test(x.textContent)); if (b) b.click(); }); await wait(200);
  out.togetherSeesDad = await seen('DAD-SECRET'); out.togetherSeesMom = await seen('MOM-SECRET');
  const couple = JSON.parse(localStorage.getItem('shelf-demo-v1')).couple; out.shared = Object.keys(couple);
  out.leakIntoPersonal = JSON.stringify(store).includes('SECRET');
  await open_('money-for-couples', {who: 'ben', kid: true}); out.kidBar = (await go('ours')).bar; out.kidSees = await seen('SECRET');
  out.kidButtons = await run(() => !!document.querySelector('#syncBtn'));
  return out;
};
