/* Links that leave the shelf. They only ever carry a book's id: never a name, PIN or sign-in. */
export const bookLink = (slug, base = location.origin + location.pathname) => `${base}?book=${encodeURIComponent(slug)}`;
export const edgeLink = (slug, base) => 'microsoft-edge:' + bookLink(slug, base);
/* Only Windows hands microsoft-edge: links over, and there is no point offering it inside Edge. */
export const canLaunchEdge = (agent = navigator.userAgent) => /Windows/.test(agent) && !/Edg\//.test(agent);

/* What a parent pastes into Claude to have the guide made. The request is quoted, and says who it's for but not their name. */
export function requestPrompt({title, author, why, kid}) {
  const line = s => String(s || '').replace(/\s+/g, ' ').trim();
  return [`Use the study-guide skill to make a study guide for this book.`, `Title: ${line(title)}`, author ? `Author: ${line(author)}` : 'Author: not given, please check with me',
    kid ? 'For: a kid (age: ___). Set "audience" to "kids" or "teens" to match.' : 'For: an adult. Set "audience" to "adults".', why ? `Why they want it, in their words: "${line(why)}"` : null,
    'When it is built, give me the finished index.html so I can drop it onto our study shelf.'].filter(Boolean).join('\n');
}
