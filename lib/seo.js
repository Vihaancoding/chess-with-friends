// What search engines see: a title, description and address of its own for the home page, the puzzles, the lesson list and each lesson
// (they are all index.html), their text for robots that run no scripts, and robots.txt and sitemap.xml. Used by server.js.
// The titles match the ones public/main.js sets for visitors (HEAD_TITLE, openLesson). public/google….html proves to Google Search Console whose site it is: it has to stay.
const COURSES = require('../public/lessons.js');
const slug = (l) => l.id.replace(/^\w+-/, ''), esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LESSONS = Object.values(COURSES).flatMap((c) => c.lessons.map((l) => [`/learn-${slug(l)}`, l]));
const link = ([url, l]) => `<li><a href="${url}">${esc(l.title)}</a>: ${esc(l.summary)}</li>`;
const PAGES = {
  '/': { title: 'Play Chess With Friends Online: Free, No Sign-Up', desc: 'Play chess with a friend in seconds. Send one link, no sign-up. Keep the score, rematch, and turn it into a club.',
    text: '<p><a href="/puzzle">Chess puzzles</a> · <a href="/?learn">Chess lessons</a></p>' },
  '/puzzle': { title: 'Free Chess Puzzles Online, No Sign-Up', desc: 'Solve real chess puzzles in your browser: checkmates and tactics from real games. Free, with no account needed.', text: '<h1>Free chess puzzles</h1>' },
  '/?learn': { title: 'Learn Chess: Free Interactive Lessons', desc: `${LESSONS.length} short chess lessons you play on the board: openings, traps, tactics and endgames. Free, with no account needed.`, text: `<h1>Learn chess</h1><ul>${LESSONS.map(link).join('')}</ul>` },
  '/7days': { title: 'Beat Your Friend at Chess in 7 Days: Free Course', desc: 'One chess trick a day for 7 days, played on a real board. Free, with no account needed.',
    text: '<h1>Beat your friend in 7 days</h1><p>One trick a day: the opening, forks, pins, discovered attacks, back-rank mate and checkmate with a queen. Then play your friend.</p><p><a href="/?learn">All chess lessons</a></p>' },
  ...Object.fromEntries(LESSONS.map(([url, l]) => [url, { title: `${l.title}: Free Interactive Chess Lesson`, desc: `${l.summary} Play it move by move on the board. Free, with no account needed.`,
    text: `<h1>${esc(l.title)}</h1><p>${esc(l.summary)}</p>${l.parts.map((p) => `<p>${esc(p.intro || '')}</p><ol>${p.steps.map((s) => `<li>${esc(s.say)} ${esc(s.why || '')}</li>`).join('')}</ol>`).join('')}<p>${esc(l.outro || '')}</p><p><a href="/?learn">All chess lessons</a></p>` }])),
};
// which page an address is. A numbered puzzle (/p12) counts as /puzzle: there are a million of them, too alike to list one by one
const pageOf = (url) => (/^\/(puzzle|p\d{1,6})$/.test(url.pathname) ? '/puzzle' : url.pathname === '/' && url.searchParams.has('learn') ? '/?learn' : Object.hasOwn(PAGES, url.pathname) ? url.pathname : '/');
function head(html, page, origin) {
  const p = PAGES[page], t = esc(p.title), d = esc(p.desc), put = (re, v) => { html = html.replace(re, (_, a) => a + v); };
  put(/(<title>)[^<]*/, t); put(/(<meta name="description" content=")[^"]*/, d); put(/(<link rel="canonical" href=")[^"]*/, origin + page);
  if (page !== '/') for (const k of ['property="og:', 'name="twitter:']) { put(new RegExp(`(<meta ${k}title" content=")[^"]*`), t); put(new RegExp(`(<meta ${k}description" content=")[^"]*`), d); }   // the home page's link preview has its own words
  const site = page === '/' ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Chess With Friends', url: origin + '/' })}</script>` : '';
  put(/()(?=<\/head>)/, site);
  put(/(<body[^>]*>)/, `<noscript>${p.text}</noscript>`);
  return html;
}
// robots.txt and sitemap.xml, or null
function file(path, origin) {
  if (path === '/robots.txt') return { type: 'text/plain', body: `User-agent: *\nAllow: /\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}` };
  if (path === '/sitemap.xml' && origin) return { type: 'application/xml', body: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(PAGES).map((p) => `<url><loc>${esc(origin + p)}</loc></url>`).join('\n')}\n</urlset>\n` };
  return null;
}
module.exports = { PAGES, pageOf, head, file };
