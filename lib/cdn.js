// Static files from jsDelivr instead of this server, to keep the host's outbound bandwidth down (the free plan has a
// monthly cap). jsDelivr serves any file of a public GitHub repo; pinned to the deployed commit, a URL never changes
// content, so it is cached for good and a deploy can never mix old and new files.
//   base: https://cdn.jsdelivr.net/gh/<repo>@<RENDER_GIT_COMMIT>/public/   (Render sets RENDER_GIT_COMMIT)
//   STATIC_CDN=<url ending in /> uses another base (tests); STATIC_CDN=off turns it off. Unset commit: same-origin.
// index.html itself always comes from this server (small, and it is where the commit is chosen). Every CDN file falls
// back to the same file from this server if the CDN fails, so the page still works when jsDelivr is blocked or down.
const REPO = process.env.CDN_REPO || 'Vihaancoding/chess-with-friends';

function cdnBase(env = process.env) {
  const o = String(env.STATIC_CDN || '').trim();
  if (o === 'off' || o === '0') return '';
  if (o) return /^https?:\/\/[^\s"'<>]+\/$/.test(o) ? o : '';
  const sha = String(env.RENDER_GIT_COMMIT || '').trim();
  return /^[0-9a-f]{7,40}$/.test(sha) ? `https://cdn.jsdelivr.net/gh/${REPO}@${sha}/public/` : '';
}

// index.html with its stylesheet, scripts and piece preloads pointed at the CDN. Each script tag becomes the CDN copy
// plus a line that loads this server's copy instead if the CDN one failed (script order is kept: both are parser-blocking).
// window.CDN tells the page's own code (lazy scripts, workers, Stockfish) where to look; it is '' once anything failed.
function rewriteIndex(html, base) {
  if (!base) return html;
  const q = JSON.stringify(base);
  const head = `<script>var CDN=${q},cdnMiss={};function cdnFell(f){cdnMiss[f]=1;CDN=''}function cdnBack(f){if(cdnMiss[f])document.write('<script src="'+f+'"><\\/script>')}</script>`;
  let out = html.replace(/<link rel="stylesheet" href="([\w.-]+\.css)">/g, (all, f) => `${head}<link rel="stylesheet" href="${base}${f}" onerror="this.onerror=null;CDN='';this.href='${f}'">`);
  if (out === html) return html;   // no stylesheet tag to hang the helpers on: leave the page as it is
  out = out.replace(/<script src="([\w.-]+\.js)"><\/script>/g, (all, f) => `<script src="${base}${f}" onerror="cdnFell('${f}')"></script><script>cdnBack('${f}')</script>`);
  out = out.replace(/<link rel="preload" as="image" href="\/(piece\/[\w/.-]+\.svg)">/g, (all, f) => `<link rel="preload" as="image" href="${base}${f}">`);
  out = out.replace(/<img src="\/(piece\/[\w/.-]+\.svg)" alt="" onerror="this.remove\(\)">/g, (all, f) => `<img src="${base}${f}" alt="" onerror="if(this.src.indexOf(location.host+'/${f}')<0)this.src='/${f}';else this.remove()">`);
  return out;
}

// A reel puzzle's page (/p12, /puzzle): what main.js would ask for one after another is asked for with the page itself. The scripts are the ones
// enterPuzzles and Puzzles.reel load; the puzzle is picked up by Puzzles.reel (public/reelpuzzle.js) as window.reelSoon.
const PUZZLE_JS = ['daily.js', 'boardkit.js', 'puzzles.js', 'reelpuzzle.js', 'gate.js'];
function puzzleHead(html, base) {
  const early = `<script>(function(){var m=/^\\/(?:puzzle|p(\\d{1,6}))$/.exec(location.pathname),n=m?+(m[1]||new URLSearchParams(location.search).get('n'))||0:null;if(n!==null)window.reelSoon={n:n,p:fetch('/api?r=reel_puzzle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({n:n})}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}})()</script>`;
  return html.replace('</head>', () => PUZZLE_JS.map((f) => `<link rel="preload" as="script" href="${base || '/'}${f}">`).join('') + early + '</head>');
}

module.exports = { cdnBase, rewriteIndex, puzzleHead };
