import {cloud} from './cloud.js';
import {demo} from './demo.js';
import {openGuide} from './frame.js';
import {readMeta} from './meta.js';
import {canLaunchEdge, bookLink, edgeLink, requestPrompt} from './links.js';
import {Work, sendLeftovers} from './work.js';

const app = document.querySelector('#app');
let api, session, person = null, reading = null, tab = 'mine', sayTimer;
let wanted = new URLSearchParams(location.search).get('book'); // a link straight to one book

/* ---------- small helpers ---------- */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.entries(v).forEach(([a, b]) => n.style.setProperty(a, b));
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return n;
}
const button = (label, onclick, cls = '', props = {}) => el('button', {type: 'button', class: cls, onclick, ...props}, label);
const show = (...nodes) => { app.replaceChildren(...nodes); window.scrollTo(0, 0); };
function say(text) { const s = document.querySelector('#say'); s.textContent = text; s.classList.add('on'); clearTimeout(sayTimer); sayTimer = setTimeout(() => s.classList.remove('on'), 3500); }
/* Run something that may fail, and say so in plain words instead of failing silently. */
const attempt = async (fn, box) => {
  try { return await fn(); } catch (e) {
    const text = /fetch|network|load failed/i.test(e.message) ? 'No connection right now. Try again in a moment.' : e.message;
    if (box && box.isConnected) box.textContent = text; else say(text);
    if (e.pin && person && person.type === 'kid' && !['not_yours', 'too_many'].includes(e.pin)) { person = null; picker(); }
    return undefined;
  }
};
function dialog(title, ...body) {
  const d = el('dialog', {'aria-label': title}, el('h2', {}, title), ...body);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/* ---------- books ---------- */
const hex = (c, or) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : or);
function cover(b) {
  const c = b.cover || {}, color = hex(c.color, '#24424a'), accent = hex(c.accent, '#e6b94f');
  // The art goes in as a picture, never as page code.
  let art = String(c.art || '').replace(/currentColor/g, '#fff').replace(/var\(--accent\)/g, accent).replace(/var\(--(ink|text)\)/g, '#fff').replace(/var\(--[\w-]+\)/g, color);
  if (art && !/xmlns=/.test(art)) art = art.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return el('span', {class: 'cover', style: {'--c': color, '--a': accent}},
    art ? el('img', {src: 'data:image/svg+xml,' + encodeURIComponent(art), alt: ''}) : null,
    el('span', {class: 'cover-title'}, b.title), el('span', {class: 'cover-author'}, b.author || ''));
}
const progressText = b => (!b.opened ? 'Not started' : b.done >= b.sessions ? 'Finished' : `${b.done || 0} of ${b.sessions} sessions`);
const bar = b => el('span', {class: 'bar', role: 'img', 'aria-label': progressText(b)}, el('span', {style: {width: Math.min(100, 100 * (b.done || 0) / (b.sessions || 1)) + '%'}}));
const byRecent = (a, b) => (b.opened || '').localeCompare(a.opened || '');

/* A bookcase: every book is a spine with its title, standing on a plank. Picking one takes it off the shelf (see takeDown). */
function shelfOf(books, onpick) {
  return el('div', {class: 'case'}, el('ul', {}, books.map(b => el('li', {}, spine(b, () => onpick(b))))));
}
function spine(b, onclick) {
  const c = b.cover || {}, [, main, rest] = b.title.match(/^(.+?)(?:\s[—–-]\s|:\s)(.+)$/) || [, b.title, ''];
  let n = 0; for (const ch of b.slug) n = (n * 31 + ch.charCodeAt(0)) % 997;
  const high = 212 + n % 4 * 9, lines = Math.min(3, Math.ceil(main.length * 9.6 / (high - 62)));
  const mark = !b.opened ? '' : b.done >= b.sessions ? '✓' : `${b.done || 0}/${b.sessions}`;
  return el('button', {type: 'button', class: 'spine' + (b.opened ? ' started' : ''), onclick, 'aria-label': `${b.title}. ${progressText(b)}`, title: b.title,
    style: {'--c': hex(c.color, '#24424a'), '--a': hex(c.accent, '#e6b94f'), '--h': high + 'px', '--w': Math.max(48, lines * 21 + (rest ? 17 : 0) + 20) + 'px'}},
  el('span', {class: 'spine-title'}, el('b', {}, main), rest ? el('small', {}, rest) : null), el('span', {class: 'spine-mark'}, mark));
}
/* The book in your hands: its cover, how far you are, and what you can do with it. */
function takeDown(b, note, ...actions) {
  const d = dialog(b.title, el('div', {class: 'inhand'}, cover(b), el('div', {}, b.subtitle ? el('p', {}, b.subtitle) : null, bar(b), el('p', {class: 'muted'}, progressText(b)), note)),
    el('div', {class: 'row'}, actions.filter(Boolean).map(([label, run, cls]) => button(label, () => { d.close(); run(); }, cls)), button('Put it back', () => d.close(), 'quiet')));
}
const openActions = b => [[b.opened ? 'Continue' : 'Open', () => read(b), 'main'], canLaunchEdge() && ['Launch with Edge', () => launchEdge(b)]];

/* Edge has the most natural reading voices. Windows hands the link over; a page can't tell whether that worked, so there is always a link to copy. */
function launchEdge(b) {
  const link = bookLink(b.slug), box = el('input', {readonly: true, value: link, 'aria-label': 'Link to this book', onfocus: () => box.select()});
  const d = dialog('Opening in Edge', el('p', {}, `If your browser asks, choose to open Microsoft Edge. “${b.title}” opens there once you’ve picked who’s reading.`),
    el('p', {class: 'muted'}, api.demo ? 'The pretend family keeps its answers in one browser, so progress won’t carry over to Edge.' : 'The first time, sign in to the shelf in Edge too. Your answers will be there.'),
    el('p', {}, 'Nothing happened? Copy this link and paste it into Edge:'), box,
    el('div', {class: 'row'}, button('Copy link', () => copy(link, box), 'main'), button('Done', () => d.close())));
  location.href = edgeLink(b.slug);
}
async function copy(text, box) {
  try { await navigator.clipboard.writeText(text); say('Copied.'); } catch { box.focus(); box.select(); say('Press Ctrl+C to copy.'); }
}

/* ---------- who is here ---------- */
function signIn(message) {
  const err = el('p', {class: 'error', role: 'alert'}, message || '');
  const user = el('input', {id: 'user', autocomplete: 'username', autocapitalize: 'none', required: true});
  const pass = el('input', {id: 'pass', type: 'password', autocomplete: 'current-password', required: true});
  const go = el('button', {class: 'main'}, 'Sign in');
  show(el('main', {class: 'door'}, el('img', {src: 'icon.svg', alt: '', width: 72, height: 72}), el('h1', {}, 'Family study shelf'),
    el('p', {class: 'muted'}, 'Use your Bank of Dad username and password. On a device the kids share, use the tablet login.'),
    el('form', {onsubmit: async e => {
      e.preventDefault(); go.disabled = true; err.textContent = '';
      await attempt(async () => { await api.signIn(user.value, pass.value); await start(); }, err);
      go.disabled = false;
    }}, el('label', {for: 'user'}, 'Username'), user, el('label', {for: 'pass'}, 'Password'), pass, err, go)));
}

async function picker() {
  person = null; tab = 'mine';
  const kids = await attempt(() => api.kids()); if (!kids) return;
  const tile = (avatar, name, onclick) => el('button', {type: 'button', class: 'person', onclick}, el('span', {class: 'face'}, avatar), name);
  show(el('main', {class: 'door'}, el('h1', {}, 'Who’s reading?'),
    el('div', {class: 'people'}, kids.map(k => tile(k.avatar, k.name, () => pinPad(k))),
      session.parents.map(p => tile(p.name.slice(0, 1), p.name, () => enter({type: 'parent', id: p.id, name: p.name, key: 'parent:' + p.id})))),
    api.demo ? el('p', {class: 'note'}, 'This is a pretend family, so you can try everything. The kids’ PIN is 1234. Nothing leaves this browser.')
      : button('Sign out of this device', async () => { await attempt(() => api.signOut()); signIn(); }, 'quiet')));
}

function pinPad(kid) {
  let pin = '', busy = false;
  const dots = el('div', {class: 'dots', 'aria-hidden': 'true'}, [0, 1, 2, 3].map(() => el('span')));
  const err = el('p', {class: 'error', role: 'alert'});
  const draw = () => [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async key => {
    if (busy) return;
    if (key === '⌫') pin = pin.slice(0, -1); else if (pin.length < 4) { pin += key; err.textContent = ''; }
    draw(); if (pin.length < 4) return;
    busy = true;
    const result = await attempt(() => api.enter(kid.id, pin), err);
    if (result === 'ok') { d.close(); return enter({type: 'kid', id: kid.id, name: kid.name, avatar: kid.avatar, pin, key: 'kid:' + kid.id}); }
    if (result) err.textContent = {wrong: 'That’s not it. Try again.', locked: 'Too many tries. Wait a minute, then try again.', no_pin: 'Ask a parent to set your PIN in Bank of Dad.'}[result] || result;
    pin = ''; busy = false; draw();
  };
  const d = dialog(`Hi, ${kid.name}. What’s your PIN?`, dots, err,
    el('div', {class: 'pad'}, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => (k ? button(k, () => press(k), '', {'aria-label': k === '⌫' ? 'Delete' : k}) : el('span')))));
  d.classList.add('pin');
  d.addEventListener('keydown', e => { if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); });
}

async function enter(who) {
  person = who; tab = 'mine';
  sendLeftovers(api, person).catch(() => {});
  await home();
  if (!wanted || !person) return;
  const slug = wanted, books = await attempt(() => api.books(person)); if (!books) return;
  wanted = null; history.replaceState(null, '', location.pathname);
  const b = books.find(x => x.slug === slug);
  if (b) await read(b); else say(`That book isn’t on ${person.name}’s shelf.`);
}

/* ---------- home ---------- */
function topBar() {
  return el('header', {class: 'top'}, el('span', {class: 'brand'}, el('img', {src: 'icon.svg', alt: '', width: 30, height: 30}), 'Study shelf'),
    el('span', {class: 'me'}, person.avatar ? person.avatar + ' ' : '', person.name), button('Switch person', picker, 'quiet'));
}
function goOn(books) {
  const b = books.filter(x => x.opened && !(x.done >= x.sessions)).sort(byRecent)[0];
  return b && el('section', {class: 'goon'}, cover(b), el('div', {}, el('p', {class: 'muted'}, 'Pick up where you stopped'), el('h2', {}, b.title), bar(b), el('p', {class: 'muted'}, progressText(b)), button('Continue', () => read(b), 'main')));
}

async function home() {
  if (person.type === 'parent') return parentHome();
  const got = await attempt(() => Promise.all([api.books(person), api.requests(person)])); if (!got) return;
  const [books, asked] = got;
  show(topBar(), el('main', {}, el('h1', {}, `${person.name}’s shelf`), goOn(books),
    books.length ? shelfOf(books, b => takeDown(b, null, ...openActions(b))) : el('p', {class: 'empty'}, 'Your shelf is empty. Ask a parent to add a book for you.'),
    requestSection(asked)));
}

async function parentHome() {
  const got = await attempt(() => Promise.all([api.books(person), api.kids(), api.access(), api.kidProgress(), api.requests(person)])); if (!got) return;
  const [books, kids, access, kidDone, asked] = got, open = asked.filter(r => r.status === 'asked').length;
  const tabs = el('nav', {class: 'tabs', 'aria-label': 'Sections'}, [['mine', 'All books'], ...kids.map(k => [k.id, `${k.avatar} ${k.name}`]), ['asked', open ? `Requests (${open})` : 'Requests']].map(([id, label]) =>
    button(label, () => { tab = id; parentHome(); }, tab === id ? 'on' : '', {'aria-current': tab === id ? 'page' : null})));
  const kid = kids.find(k => k.id === tab);
  show(topBar(), el('main', {}, tabs, tab === 'asked' ? requestsPage(asked, kids, books) : kid ? kidSection(kid, books, access[kid.id] || [], kidDone[kid.id] || {}) : allBooks(books, kids, access, asked)));
}

function allBooks(books, kids, access, asked) {
  const whose = b => kids.filter(k => (access[k.id] || []).includes(b.slug));
  const pick = b => takeDown(b, whose(b).length ? el('p', {class: 'muted'}, 'In: ' + whose(b).map(k => k.avatar + ' ' + k.name).join(', ')) : null,
    ...openActions(b), ['Add to…', () => addTo(b, kids, access)], ['Remove', () => removeBook(b), 'quiet']);
  return el('div', {}, goOn(books), el('h1', {}, 'All books'),
    books.length ? shelfOf(books, pick) : el('p', {class: 'empty'}, 'No books yet. Add the first one below.'), dropBox(kids, asked));
}

function kidSection(kid, books, mine, done) {
  const theirs = books.filter(b => mine.includes(b.slug)).map(b => ({...b, done: 0, opened: null, ...done[b.slug]}));
  return el('div', {}, el('h1', {}, `${kid.name}’s section`),
    el('p', {class: 'muted'}, 'You can see how far they’ve got, but not what they wrote.'),
    theirs.length ? shelfOf(theirs, b => takeDown(b, el('p', {class: 'muted'}, b.opened ? 'Last opened ' + new Date(b.opened).toLocaleDateString() : `${kid.name} opens this from their own shelf.`),
      ['Take out', async () => { if (await attempt(async () => { await api.setAccess(kid.id, b.slug, false); return true; })) { await parentHome(); say(`Taken out. ${kid.name}’s answers are kept if you add it back.`); } }]))
      : el('p', {class: 'empty'}, `${kid.name} has no books yet.`),
    button('Add a book', () => addBook(kid, books.filter(b => !mine.includes(b.slug)).sort((x, y) => (x.audience === 'adults') - (y.audience === 'adults'))), 'main'));
}

/* Any book can go in any section. Adult ones ask first. */
async function give(kid, b) {
  const yes = b.audience !== 'adults' || await new Promise(done => {
    let ok = false;
    const d = dialog('This one is written for adults', el('p', {}, `“${b.title}” wasn’t written with kids in mind. Add it to ${kid.name}’s section anyway?`),
      el('div', {class: 'row'}, button('Add it', () => { ok = true; d.close(); }, 'main'), button('Not now', () => d.close())));
    d.addEventListener('close', () => done(ok));
  });
  return yes && !!(await attempt(async () => { await api.setAccess(kid.id, b.slug, true); return true; }));
}
const audience = b => (b.audience === 'adults' ? el('span', {class: 'tag'}, 'Written for adults') : b.audience === 'teens' ? el('span', {class: 'tag'}, 'For teens') : el('span', {class: 'tag'}, 'For kids'));

function addBook(kid, books) {
  const list = el('ul', {class: 'pick'}, books.map(b => el('li', {}, cover(b), el('div', {}, el('b', {}, b.title), el('p', {class: 'muted'}, b.subtitle || ''), audience(b)),
    button('Add', async e => { const li = e.currentTarget.closest('li'); if (await give(kid, b)) { li.remove(); say(`Added to ${kid.name}’s section.`); } }, 'small', {'aria-label': `Add ${b.title}`}))));
  const d = dialog(`Add a book for ${kid.name}`, books.length ? list : el('p', {}, `Every book on the shelf is already in ${kid.name}’s section.`), button('Done', () => d.close(), 'main'));
  d.addEventListener('close', parentHome);
}
function addTo(b, kids, access) {
  const d = dialog(`Whose section gets “${b.title}”?`, audience(b), el('div', {class: 'checks'}, kids.map(k => {
    const box = el('input', {type: 'checkbox', onchange: async () => {
      box.disabled = true;
      const ok = box.checked ? await give(k, b) : !!(await attempt(async () => { await api.setAccess(k.id, b.slug, false); return true; }));
      if (!ok) box.checked = !box.checked; box.disabled = false;
    }});
    box.checked = (access[k.id] || []).includes(b.slug);
    return el('label', {}, box, `${k.avatar} ${k.name}`);
  })), el('p', {class: 'muted'}, 'Everyone gets their own answers. Taking a book out keeps them.'), button('Done', () => d.close(), 'main'));
  d.addEventListener('close', parentHome);
}
function removeBook(b) {
  const d = dialog(`Remove “${b.title}”?`, el('p', {}, 'It leaves everyone’s shelf. Saved answers are kept, and come back if you add the guide again.'),
    el('div', {class: 'row'}, button('Remove it', async () => { d.close(); if (await attempt(async () => { await api.removeGuide(b.slug); return true; })) { await parentHome(); say('Removed.'); } }, 'main'), button('Keep it', () => d.close())));
}

/* ---------- asking for a book ---------- */
const ASKED = {asked: 'Asked', making: 'Being made', shelf: 'On the shelf', no: 'Not now'};
const requestText = r => el('div', {}, el('b', {}, r.title), r.author ? el('p', {class: 'muted'}, 'by ' + r.author) : null, r.why ? el('p', {class: 'why'}, r.why) : null);
function requestForm() {
  const err = el('p', {class: 'error', role: 'alert'});
  const field = (id, label, props) => { const i = el(props.rows ? 'textarea' : 'input', {id, ...props}); return [el('label', {for: id}, label), i]; };
  const [l1, title] = field('ask-title', 'Which book?', {maxlength: 150, required: true, autocomplete: 'off'});
  const [l2, author] = field('ask-author', 'Who wrote it? (if you know)', {maxlength: 150, autocomplete: 'off'});
  const [l3, why] = field('ask-why', 'Why do you want it? (if you like)', {maxlength: 500, rows: 3});
  const go = el('button', {class: 'main'}, 'Ask for it');
  const d = dialog('Request a book', el('form', {onsubmit: async e => {
    e.preventDefault(); go.disabled = true; err.textContent = '';
    if (await attempt(async () => { await api.ask(person, {title: title.value.trim(), author: author.value.trim(), why: why.value.trim()}); return true; }, err)) { d.close(); await home(); say('Asked. You’ll see here when it’s on the shelf.'); }
    go.disabled = false;
  }}, l1, title, l2, author, l3, why, err, el('div', {class: 'row'}, go, button('Not now', () => d.close()))));
}
function requestSection(asked) {
  return el('section', {class: 'asks'}, el('h2', {}, 'Request a book'), el('p', {class: 'muted'}, 'Want a guide to a book that isn’t here? Ask, and a parent will see it.'),
    asked.length ? el('ul', {}, asked.map(r => el('li', {}, requestText(r), el('span', {class: 'tag'}, ASKED[r.status])))) : null, button('Request a book', requestForm));
}
function requestsPage(asked, kids, books) {
  const who = r => { const k = kids.find(x => x.id === r.kid); return k ? `${k.avatar} ${k.name}` : r.user === person.id ? 'You' : r.name || 'The other parent'; };
  const mark = (r, status, slug) => attempt(async () => { await api.answerRequest(r.id, {status, slug: slug || null}); await parentHome(); return true; });
  const order = ['asked', 'making', 'no', 'shelf'];
  return el('div', {}, el('h1', {}, 'Requests'), el('p', {class: 'muted'}, 'Books the family would like a guide to.'),
    asked.length ? el('ul', {class: 'asks wide'}, [...asked].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map(r => el('li', {}, requestText(r),
      el('p', {class: 'muted'}, `${who(r)} · ${new Date(r.at).toLocaleDateString()} `, el('span', {class: 'tag'}, ASKED[r.status])),
      el('div', {class: 'row'}, r.status === 'shelf' ? null : [button('Copy for Claude', () => copyRequest(r), 'small'),
        r.status === 'making' ? null : button('Being made', () => mark(r, 'making'), 'small'), button('It’s on the shelf', () => pickGuide(r, books, kids), 'small'),
        r.status === 'no' ? null : button('Not now', () => mark(r, 'no'), 'small')],
      button('Delete', () => attempt(async () => { await api.dropRequest(r.id); await parentHome(); say('Request deleted.'); }), 'small quiet', {'aria-label': `Delete the request for ${r.title}`})))))
      : el('p', {class: 'empty'}, 'Nothing asked for yet.'),
    button('Request a book', requestForm, 'main'));
}
function copyRequest(r) {
  const box = el('textarea', {rows: 7, readonly: true, 'aria-label': 'Request for Claude'}); box.value = requestPrompt(r);
  const d = dialog('Ask Claude to make it', el('p', {class: 'muted'}, 'Paste this into Claude Code, then drop the finished page onto the shelf.'), box,
    el('div', {class: 'row'}, button('Copy', () => copy(box.value, box), 'main'), button('Done', () => d.close())));
}
/* The guide is here: put it in the section of whoever asked, and tell them. */
async function fulfil(r, b, kids) {
  const kid = kids.find(k => k.id === r.kid);
  if (kid && !(await give(kid, b))) return;
  if (await attempt(async () => { await api.answerRequest(r.id, {status: 'shelf', slug: b.slug}); return true; })) { await parentHome(); say(kid ? `It’s in ${kid.name}’s section.` : 'Marked as on the shelf.'); }
}
function pickGuide(r, books, kids) {
  const d = dialog(`Which guide is “${r.title}”?`, books.length ? el('ul', {class: 'pick'}, books.map(b => el('li', {}, cover(b), el('div', {}, el('b', {}, b.title), audience(b)),
    button('This one', () => { d.close(); fulfil(r, b, kids); }, 'small', {'aria-label': `It’s ${b.title}`})))) : el('p', {}, 'Add the guide under All books first.'), button('Cancel', () => d.close()));
}
function matchRequest(b, asked, kids) {
  const d = dialog(`Did someone ask for “${b.title}”?`, el('ul', {class: 'asks'}, asked.map(r => el('li', {}, requestText(r),
    button('Yes, this one', () => { d.close(); fulfil(r, b, kids); }, 'small', {'aria-label': `Yes, ${r.title}`})))), button('No', () => d.close()));
}

/* ---------- a new guide, or a newer version ---------- */
function dropBox(kids, asked) {
  const err = el('p', {class: 'error', role: 'alert'});
  const file = el('input', {type: 'file', accept: '.html,text/html', id: 'file', onchange: () => { if (file.files[0]) take(file.files[0]); file.value = ''; }});
  async function take(f) {
    err.textContent = '';
    await attempt(async () => {
      if (!/\.html?$/i.test(f.name)) throw new Error('Drop the guide’s .html page. If you have a zip, unpack it first.');
      if (f.size > 8e6) throw new Error('This page is over 8 MB, which is too big for the shelf.');
      const html = await f.text(), meta = readMeta(html);
      if (!/^[a-z0-9-]{1,80}$/.test(meta.slug || '') || !meta.title || !(meta.sessions > 0)) throw new Error('This guide is missing its short id, title or sessions.');
      const before = await api.items(meta.slug), lost = (before || []).filter(i => !(meta.items || []).includes(i));
      const put = async () => { await api.putGuide(meta, html); await parentHome(); say(before ? `“${meta.title}” updated. Everyone keeps their answers.` : `“${meta.title}” is on the shelf.`);
        const waiting = asked.filter(r => r.status === 'asked' || r.status === 'making'); if (!before && waiting.length) matchRequest(meta, waiting, kids); };
      if (!lost.length) return put();
      const d = dialog('Some answers would be hidden', el('p', {}, `The new version of “${meta.title}” no longer has ${plural(lost.length, 'part')} the current one has. Answers there would stay saved, but nobody would see them:`),
        el('p', {class: 'lost'}, lost.slice(0, 12).join(', ') + (lost.length > 12 ? '…' : '')),
        el('div', {class: 'row'}, button('Keep the current one', () => d.close(), 'main'), button('Replace anyway', () => { d.close(); attempt(put, err); })));
    }, err);
  }
  const box = el('section', {class: 'drop', ondragover: e => { e.preventDefault(); box.classList.add('over'); }, ondragleave: () => box.classList.remove('over'),
    ondrop: e => { e.preventDefault(); box.classList.remove('over'); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); }},
    el('h2', {}, 'Add or update a guide'), el('p', {class: 'muted'}, 'Drop a guide’s page here. A newer version replaces the old one and keeps everyone’s answers.'),
    el('label', {class: 'button', for: 'file'}, 'Choose a file'), file, err);
  return box;
}

/* ---------- reading ---------- */
const STATUS = {saved: 'Saved', saving: 'Saving…', waiting: 'Saved on this device; will send when online', unsaved: 'Not saved: this device’s storage is full'};
async function read(b) {
  const who = person;
  const got = await attempt(() => api.open(who, b.slug)); if (!got) return;
  let couple = null;
  if (b.couple && who.type === 'parent') {
    try { couple = await api.couple(who); } catch { say('Your partner’s answers can’t be reached, so this copy is just yours for now.'); }
  }
  const status = el('span', {class: 'status', role: 'status'}, '');
  const work = new Work({backend: api, person: who, slug: b.slug, doc: got.doc, couple: !!couple, onStatus: s => { status.textContent = STATUS[s]; status.classList.toggle('warn', s === 'waiting' || s === 'unsaved'); }});
  const host = el('div', {class: 'reader'}, el('header', {class: 'strip'}, button('← Shelf', () => { history.replaceState(null, ''); stopReading(); }, 'quiet'), el('b', {}, b.title), status,
    canLaunchEdge() ? button('Launch with Edge', async () => { await Promise.race([work.flush(), new Promise(r => setTimeout(r, 2500))]); launchEdge(b); }, 'small') : null));
  show(host); document.body.classList.add('reading');
  const shut = await openGuide(host, {html: got.html, title: b.title, work, kid: who.type === 'kid', couple});
  reading = {work, shut};
  history.pushState({reading: b.slug}, ''); // so a phone's Back button steps back through the guide, then to the shelf
}
async function stopReading() {
  if (!reading) return;
  const {work, shut} = reading; reading = null; shut(); document.body.classList.remove('reading');
  const sent = await Promise.race([work.close(), new Promise(r => setTimeout(r, 4000, false))]);
  if (!sent) say(STATUS.waiting);
  if (person) await home(); else await picker();
}
window.addEventListener('popstate', e => { if (reading && !(e.state && e.state.reading)) stopReading(); });
document.addEventListener('visibilitychange', () => { if (reading && document.visibilityState === 'hidden') reading.work.flush(); });
window.addEventListener('online', () => reading && reading.work.flush());

/* ---------- start ---------- */
async function start() {
  session = await api.session();
  if (!session) return signIn();
  if (session.role === 'parent' && !api.demo) return enter({type: 'parent', id: session.parents[0].id, name: session.parents[0].name, key: 'parent:' + session.parents[0].id});
  return picker();
}
try {
  if (history.state && history.state.reading) history.replaceState(null, '');
  const cfg = window.SHELF_CONFIG;
  api = cfg && cfg.url ? await cloud(cfg) : await demo(readMeta);
  await start();
} catch (e) { show(el('main', {class: 'door'}, el('h1', {}, 'The shelf didn’t open'), el('p', {}, e.message), button('Try again', () => location.reload(), 'main'))); }
