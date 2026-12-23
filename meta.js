/* What a guide says about itself: its id, title, sessions and cover. */
export function readMeta(html) {
  const page = new DOMParser().parseFromString(html, 'text/html'); // reads it without running it
  const tag = page.querySelector('#shelf-meta');
  if (tag) { try { return JSON.parse(tag.textContent); } catch { throw new Error('This guide’s label is damaged. Build it again.'); } }
  // Pages made with the study-guide skill carry their content, so older builds work too.
  const src = [...page.scripts].map(s => s.textContent.trim()).find(t => t.startsWith('window.SG='));
  if (!src) throw new Error('This page isn’t a study guide the shelf knows. Drop the built index.html of a guide.');
  let d; try { d = JSON.parse(src.slice('window.SG='.length).replace(/;$/, '')); } catch { throw new Error('This guide’s content can’t be read. Build it again.'); }
  const t = d.theme || {};
  return {slug: d.slug, title: d.title, subtitle: d.subtitle, author: d.book.author, sessions: d.sessions.length, audience: d.audience || 'adults',
    items: [...d.sessions.flatMap(s => [s.id, ...s.exercises.map(x => s.id + '/' + x.id)]), ...d.capstone.fields.map(f => 'capstone/' + f.id)],
    cover: {color: (t.side || [])[0], accent: (t.accent || [])[1], art: t.motif || ''}};
}
