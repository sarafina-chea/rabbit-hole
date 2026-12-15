// /api/feed?topic=City%20Pop&cursor=...
//
// Builds an endless, cursor-paginated feed for one topic. The aesthetic's own
// Aesthetics Wiki page is the backbone: its infobox (key motifs, colours,
// creators, iconic figures, related aesthetics, related media) and its lists
// (music artists, songs, films, TV, books, fashion, activities) decide what the
// feed goes looking for. Wikipedia is the fallback for topics the wiki has no
// page for (people, songs, places you fall into from an aesthetic).
//
//   Text                -> Aesthetics Wiki (CC BY-SA 3.0), else Wikipedia (CC BY-SA 4.0)
//   Images, no key      -> Wikimedia Commons, Openverse (CC BY, CC BY-SA, CC0, public domain only)
//   Museum art, no key  -> Art Institute of Chicago, Cleveland Museum of Art (public domain / CC0)
//   Music, no key       -> Apple iTunes Search (30 second previews, album art, link to Apple Music)
//   Playlist            -> the wiki's "Official Aesthetics Wiki Playlist" as a Spotify embed
//   Optional keys       -> YOUTUBE_API_KEY (videos), TMDB_API_KEY (film and TV posters)
//
// Every source is optional (see soft()). Wiki images are never used: their
// license is unclear. Vercel caches every response at the edge.

const seeds = require('./data/aesthetics.json');
const capture = require('./_capture.js');
const safety = require('./_safety.js');
const vision = require('./_vision.js');
const notAvailable = () => Object.assign(Error('This aesthetic isn’t available on Rabbit Hole.'), { status: 451 });

const FANDOM = 'https://aesthetics.fandom.com/api.php';
const FANDOM_PAGE = 'https://aesthetics.fandom.com/wiki/';
const WIKI = 'https://en.wikipedia.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
// Wikimedia asks for a contact in the User-Agent. Set CONTACT_EMAIL in Vercel's settings.
const UA = 'RabbitHole/3.0 (editorial discovery prototype' + (process.env.CONTACT_EMAIL ? '; ' + process.env.CONTACT_EMAIL : '') + ')';

const SKIP_SECTIONS = /^(see also|references|references and notes|external links|further reading|notes|sources|bibliography|citations|footnotes|gallery|navigation|resources|official aesthetics wiki playlist|playlists?|sites|communities|vendors|articles|reddit|lists and guides|youtube channels)$/i;
const BAD_IMAGE_TITLE = /logo|flag|\bmap\b|icon|diagram|coat of arms|signature|screenshot|\bscan\b|\bpage \d|stamp|chart|graph|\.svg|\.gif|\.tif/i;
const GOOD_LICENSE = /^(cc[ -]?by|cc0|cc[ -]?zero|public domain|pd[ -]|attribution)/i;
const BAD_LICENSE = /(\bnc\b|non-?commercial|\bnd\b|no.?deriv)/i;

const PER_PAGE = { text: 3, wiki: 4, commons: 4, openverse: 3, museum: 3, music: 3, wptext: 1, wpimg: 3, category: 3 };

// Pictures uploaded to the Aesthetics Wiki itself (lead image, inline pictures,
// galleries). Their rights are unclear, so this is a personal-project setting:
// set WIKI_IMAGES=off in Vercel to turn them all off (feeds and title cards).
const WIKI_IMAGES = process.env.WIKI_IMAGES !== 'off';

// ---------------------------------------------------------------- plumbing

const cache = new Map(); // small in-memory cache per serverless instance
function remember(key, ttl, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = Promise.resolve().then(make);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return value;
}

async function getJSON(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Error('Upstream HTTP ' + r.status + ' from ' + new URL(url).hostname);
  return r.json();
}
async function api(base, params) {
  const d = await getJSON(base + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params }));
  if (d.error) throw Object.assign(Error('Upstream ' + d.error.code), { code: d.error.code });
  return d;
}

// Every source is optional: if one is down or refuses us (Wikimedia answers
// "429 too many requests" to busy cloud servers), the page is built from the
// others instead of failing as a whole.
async function soft(label, work, fallback, failed) {
  try { return await work(); } catch (e) {
    console.warn('feed: ' + label + ' failed: ' + e.message);
    failed.push(label);
    return fallback;
  }
}

const decode = s => String(s || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

const stripHtml = s =>
  decode(String(s || '')
    // Commons hides machine-readable Wikidata codes in invisible spans; drop them.
    .replace(/<(span|div)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/(label|title|desc) QS:[^,\s]+(,"[^"]*")?/g, ''))
    .replace(/\s+/g, ' ').trim();

const uniq = (arr, key = x => String(x).toLowerCase()) => {
  const seen = new Set();
  return arr.filter(x => { const k = key(x); if (!k || seen.has(k)) return false; seen.add(k); return true; });
};
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const seedFor = topic => seeds[String(topic).trim().toLowerCase()];

// ---------------------------------------------------------------- wikitext

// Remove a balanced construct such as {{...}} or [[File:...]] wherever it starts.
function stripBalanced(s, open, close, test = () => true) {
  let out = '', i = 0;
  while (i < s.length) {
    if (s.startsWith(open, i)) {
      let depth = 0, j = i;
      while (j < s.length) {
        if (s.startsWith(open, j)) { depth++; j += open.length; continue; }
        if (s.startsWith(close, j)) { depth--; j += close.length; if (!depth) break; continue; }
        j++;
      }
      const chunk = s.slice(i, j);
      if (test(chunk)) { i = j; continue; }
      out += chunk; i = j; continue;
    }
    out += s[i++];
  }
  return out;
}

// Wiki markup -> plain text.
function plain(s) {
  let t = String(s || '');
  t = t.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '').replace(/<ref[\s\S]*?<\/ref>/gi, '')
    .replace(/<gallery[\s\S]*?<\/gallery>/gi, '');
  t = stripBalanced(t, '{{', '}}');
  t = stripBalanced(t, '[[', ']]', c => /^\[\[\s*(file|image|category)\s*:/i.test(c));
  t = t.replace(/\{\|[\s\S]*?\|\}/g, '');
  t = t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')            // [[target|label]] -> label
    .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, '$1')              // [url label] -> label
    .replace(/\[https?:\/\/[^\]]+\]/g, '')
    .replace(/'{2,}/g, '')
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/<[^>]+>/g, '');
  return decode(t).replace(/[ \t]+/g, ' ').trim();
}

// Split an infobox value on <br>, commas and semicolons (not inside parentheses).
function listValue(raw) {
  const parts = [];
  let depth = 0, cur = '';
  const s = String(raw || '').replace(/<br\s*\/?>/gi, '\n').replace(/'''[^']*:'''/g, '\n');
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (!depth && (ch === ',' || ch === ';' || ch === '\n')) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts.map(p => plain(p).replace(/^(and|or)\s+/i, '').replace(/\.$/, '').trim()).filter(p => p && p.length < 90);
}

// Internal link targets, e.g. related aesthetics: [[Baroque]] -> "Baroque".
const linkTargets = raw => [...String(raw || '').matchAll(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/g)]
  .map(m => m[1].trim()).filter(t => !/^(file|image|category|wikipedia)\s*:/i.test(t));

function parseInfobox(w) {
  const start = w.search(/\{\{\s*(aesthetic|infobox)/i);
  if (start < 0) return {};
  let depth = 0, j = start;
  for (; j < w.length; j++) {
    if (w.startsWith('{{', j)) { depth++; j++; continue; }
    if (w.startsWith('}}', j)) { depth--; j++; if (!depth) break; }
  }
  const body = w.slice(start + 2, j - 1);
  const fields = {};
  let d = 0, cur = '';
  const parts = [];
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '{{' || two === '[[') { d++; cur += two; i++; continue; }
    if (two === '}}' || two === ']]') { d--; cur += two; i++; continue; }
    if (body[i] === '|' && d === 0) { parts.push(cur); cur = ''; continue; }
    cur += body[i];
  }
  parts.push(cur);
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) fields[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
  }
  return fields;
}

// "''Picnic at Hanging Rock'' (1975)"  -> { title: 'Picnic at Hanging Rock', year: '1975' }
// "\"NEON\" by Yukika"                  -> { title: 'NEON', by: 'Yukika' }
function parseItem(raw) {
  const quoted = raw.match(/^\s*(?:''+|")(.+?)(?:''+|")\s*(.*)$/);
  const t = plain(quoted ? quoted[1] : raw), r = plain(quoted ? quoted[2] : '');
  const year = (t.match(/\((\d{4})[^)]*\)\s*$/) || r.match(/\((\d{4})[^)]*\)/) || [])[1] || '';
  let name = t.replace(/\s*\([^)]*\)\s*$/, '').trim();
  let by = (r.match(/\bby\s+(.+?)(?:\s*\(|$)/i) || (quoted ? [] : t.match(/\bby\s+(.+?)$/i)) || [])[1] || '';
  if (!quoted && by) name = name.replace(/\s+by\s+.+$/i, '').trim();
  if (!quoted) {
    const dash = name.match(/^(.+?)\s+[-–—]\s+(.+)$/);  // "Artist - Song"
    if (dash && !by) { by = dash[1]; name = dash[2]; }
  }
  name = name.replace(/^["“]|["”]$/g, '').trim();
  return { title: name, year, by: by.replace(/\.$/, '').trim() };
}

// One artist per list line: "Daniel Lopatin (a.k.a Chuck Person)" -> "Daniel Lopatin"
const cleanName = s => plain(s).replace(/\s*\(.*?\)\s*/g, ' ').split(/\s+\/\s+/)[0].replace(/\s+/g, ' ').trim();

const CATEGORY = [
  ['songs', /songs|tracks|singles|albums|playlist/],
  ['stage', /musicals|plays|opera|theat/],
  ['artists', /\bmusic\b|artists|musicians|bands|singers|composers|djs|producers/],
  ['films', /movies|films?\b|cinema/],
  ['tv', /television|\btv\b|series|shows|cartoons/],
  ['anime', /anime|manga/],
  ['books', /literature|books|novels|poetry|authors|comics|magazines/],
  ['games', /video games|games/],
  ['fashion', /fashion|clothing|tops|bottoms|dresses|outerwear|shoes|footwear|accessories|jewel|hair|make-?up|gowns|suits|men's|women's/],
  ['activities', /activities|hobbies/],
  ['places', /architecture|places|locations|landmarks/]
];

function parseSections(w) {
  const path = [];
  let cur = { path: [], heading: '', prose: [], items: [] };
  const sections = [cur];
  for (const line of w.split('\n')) {
    const h = line.match(/^(={2,6})\s*(.+?)\s*\1\s*$/);
    if (h) {
      const level = h[1].length;
      path.length = Math.max(0, level - 2);
      path[level - 2] = plain(h[2]);
      cur = { path: path.slice(), heading: plain(h[2]), prose: [], items: [] };
      sections.push(cur);
      continue;
    }
    const li = line.match(/^\*+\s*(.+)$/);
    if (li) { cur.items.push(li[1]); continue; }
    cur.prose.push(line);
  }
  return sections;
}

// Names given in prose: "Famous City Pop artists include, Mariya Takeuchi, Anri, ... etc."
function proseNames(text) {
  const out = [];
  for (const m of text.matchAll(/\b(artists|musicians|singers|bands|painters|designers|figures|architects|photographers|illustrators)\b[^.]{0,40}?\b(include|including|such as|like)\b[,:]?\s+([^.]+)/gi)) {
    for (let n of m[3].split(/,|\band\b/)) {
      n = plain(n).replace(/\betc\b.*$/i, '').replace(/\(.*?\)/g, '').trim();
      if (/^[A-Z][\w'’.\-]*(\s+(&\s+)?[A-Z][\w'’.\-]*){0,3}$/.test(n) && n.length > 2) out.push({ name: n, kind: m[1].toLowerCase() });
    }
  }
  return out;
}

// Paragraphs -> text blocks of a readable length.
function blocksFrom(prose, heading, source) {
  const out = [];
  const paras = prose.join('\n').split(/\n\s*\n/).map(plain).map(p => p.replace(/\s+/g, ' ').trim())
    .filter(p => p.length > 90 && !/:\s*$/.test(p));
  for (const p of paras) {
    let body = p;
    if (body.length > 640) {
      const cut = body.slice(0, 640).replace(/\s+\S*$/, '');
      const end = cut.lastIndexOf('. ');
      body = end > 300 ? cut.slice(0, end + 1) : cut + '…';
    }
    out.push({ kind: 'text', heading: out.length ? '' : heading, body, source });
  }
  return out;
}

// Every picture the article uses: infobox images first, then inline [[File:]] and <gallery> lines.
function wikiFileNames(w, ib = parseInfobox(w)) {
  const out = [];
  const add = (name, caption = '') => {
    name = String(name || '').replace(/^(file|image)\s*:/i, '').trim();
    if (/\.(jpe?g|png|gif|webp)$/i.test(name)) out.push({ file: name, caption: plain(caption).slice(0, 140) });
  };
  for (const [k, v] of Object.entries(ib)) { const m = k.match(/^image(\d*)$/); if (m) add(v, ib['caption' + m[1]]); }
  for (const m of w.matchAll(/\[\[\s*(?:file|image)\s*:([^|\]]+)((?:\|[^\]]*)?)\]\]/gi)) {
    const parts = m[2].split('|').map(x => x.trim()).filter(x => x && !/^(thumb|thumbnail|frame|frameless|left|right|center|none|upright|\d+px|alt=.*|link=.*)$/i.test(x));
    add(m[1], parts.pop() || '');
  }
  for (const g of w.matchAll(/<gallery[^>]*>([\s\S]*?)<\/gallery>/gi)) {
    for (const line of g[1].split('\n')) { const [f, ...cap] = line.split('|'); if (f.trim()) add(f, cap.join('|')); }
  }
  return uniq(out, x => x.file.toLowerCase());
}

// Resolve wiki file names to picture addresses (up to 50 per request).
async function wikiImages(files, about) {
  if (!files.length) return [];
  return remember('wikifiles:' + files.map(f => f.file).join('|'), 24 * 60 * 60 * 1000, async () => {
    const d = await api(FANDOM, { action: 'query', prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: '720', titles: files.map(f => 'File:' + f.file).join('|') });
    const byName = new Map((d.query?.pages || []).map(pg => [pg.title.replace(/^File:/, '').toLowerCase(), pg]));
    const normalized = new Map((d.query?.normalized || []).map(n => [n.from.replace(/^File:/, '').toLowerCase(), n.to.replace(/^File:/, '').toLowerCase()]));
    const out = [];
    for (const f of files) {
      const key = f.file.toLowerCase();
      const pg = byName.get(normalized.get(key) || key) || byName.get(key.replace(/_/g, ' '));
      const i = pg?.imageinfo?.[0];
      if (!i || (i.width || 0) < 260 || !/^https:\/\/static\.wikia\.nocookie\.net\//.test(i.thumburl || i.url || '')) continue;
      out.push({
        kind: 'image', url: i.thumburl || i.url, w: i.thumbwidth || i.width, h: i.thumbheight || i.height, hi: i.width >= 1000, wiki: true,
        title: f.caption || f.file.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' '), artist: '',
        license: 'Rights unclear', source: i.descriptionurl, via: 'Aesthetics Wiki', about
      });
    }
    return out;
  });
}

// Pull everything useful out of an Aesthetics Wiki article.
function profileFromWiki(title, w) {
  const url = FANDOM_PAGE + encodeURIComponent(title.replace(/ /g, '_'));
  const ib = parseInfobox(w);
  const p = {
    source: 'aesthetics-wiki', title, url, credit: 'Aesthetics Wiki, CC BY-SA 3.0',
    text: [], motifs: [], colours: [], values: [], otherNames: [], related: [], people: [], artists: [], songs: [],
    films: [], tv: [], anime: [], books: [], games: [], fashion: [], activities: [], places: [], media: [],
    decade: plain(ib.decade_of_origin || ''), location: plain(ib.location_of_origin || ''), playlist: null
  };
  p.motifs = listValue(ib.key_motifs);
  p.colours = listValue(ib.key_colours || ib.key_colors);
  p.values = listValue(ib.key_values);
  p.otherNames = listValue(ib.other_names);
  p.related = uniq([...linkTargets(ib.related_aesthetics), ...linkTargets(ib.subgenres), ...linkTargets(ib.overlaps_with), ...linkTargets(ib.preceded_by), ...linkTargets(ib.succeeded_by)]);
  p.people = uniq([...listValue(ib['creator/s'] || ib.creators), ...listValue(ib.iconic_figures)].map(cleanName)).filter(n => n && n.split(' ').length <= 5);
  p.media = listValue(ib.related_media).map(m => m.replace(/^["“]|["”]$/g, ''));
  const pl = w.match(/open\.spotify\.com\/(?:embed\/)?playlist\/([A-Za-z0-9]{10,30})/);
  if (pl) p.playlist = pl[1];
  p.files = wikiFileNames(w, ib);

  const bold = [];
  for (const s of parseSections(w)) {
    const key = s.path.join(' > ').toLowerCase();
    const top = (s.path[0] || '').toLowerCase();
    if (s.path.some(h => SKIP_SECTIONS.test(h))) continue;

    // Prose -> text cards. The lead section has no heading.
    p.text.push(...blocksFrom(s.prose, s.heading, url));
    for (const n of proseNames(s.prose.join(' '))) {
      if (/artists|musicians|singers|bands/.test(n.kind) && (/music/.test(key) || /music/i.test(w.slice(0, 3000)))) p.artists.push(n.name);
      else p.people.push(n.name);
    }
    // Bold phrases in visual sections are the page's own image vocabulary.
    if (/visual|architecture|\bart\b|design|motif/.test(key)) {
      for (const m of s.prose.join('\n').matchAll(/'''([^']{3,40})'''/g)) bold.push(...plain(m[1]).split(/,\s*|\s+and\s+/));
    }
    // Lists, sorted by the heading they sit under.
    const cat = (CATEGORY.find(([, re]) => re.test(s.heading.toLowerCase())) || CATEGORY.find(([, re]) => re.test(key)) || [])[0];
    for (const raw of s.items) {
      const it = parseItem(raw);
      if (!it.title || it.title.length > 90) continue;
      if (cat === 'songs' || (/music/.test(top) && /^\s*["“]/.test(raw))) { if (it.by) p.songs.push({ title: it.title, artist: cleanName(it.by) }); }
      else if (cat === 'artists' && /\bmusic\b/.test(key + ' ' + top)) p.artists.push(cleanName(it.title));
      else if (cat === 'artists') p.people.push(cleanName(it.title));
      else if (['films', 'tv', 'anime', 'books', 'games'].includes(cat)) p[cat].push(it);
      else if (['fashion', 'activities', 'places'].includes(cat)) p[cat].push(it.title);
    }
  }
  p.motifs = uniq([...p.motifs, ...bold.map(b => b.trim()).filter(b => b.length > 2)]);
  p.artists = uniq(p.artists.filter(a => a && a.length < 60));
  p.people = uniq(p.people);
  p.songs = uniq(p.songs, s => (s.title + '|' + s.artist).toLowerCase());
  for (const k of ['films', 'tv', 'anime', 'books', 'games']) p[k] = uniq(p[k], x => x.title.toLowerCase());
  for (const k of ['fashion', 'activities', 'places']) p[k] = uniq(p[k]);

  // The intro card shows the first two sentences in large type; the rest follows as a normal card.
  if (p.text[0] && p.text[0].body.length > 300) {
    const b = p.text[0].body, m = b.match(/^(.{80,300}?[.!?])\s+(?=[A-Z"“(])/);
    if (m && b.length - m[1].length > 90) p.text.splice(0, 1, { ...p.text[0], body: m[1] }, { ...p.text[0], body: b.slice(m[1].length).trim() });
  }
  const lead = p.text[0]?.body || '';
  p.description = (lead.match(/^.{40,260}?[.!?](?=\s|$)/) || [lead.slice(0, 200)])[0];
  return p;
}

// Topics with no Aesthetics Wiki page (people, songs, places): use Wikipedia.
async function profileFromWikipedia(input) {
  const seed = seedFor(input);
  const d = await api(WIKI, { action: 'query', titles: seed?.wiki || input, redirects: '1', prop: 'info' });
  let title = d.query?.pages?.[0];
  title = title && !title.missing && !title.invalid ? title.title : null;
  if (!title) {
    const s = await api(WIKI, { action: 'query', list: 'search', srsearch: input, srlimit: '1', srnamespace: '0' });
    title = s.query?.search?.[0]?.title;
    if (!title) throw Object.assign(Error('No article found for "' + input + '"'), { status: 404 });
  }
  const a = await api(WIKI, { action: 'query', prop: 'extracts|description', explaintext: '1', exsectionformat: 'wiki', redirects: '1', titles: title });
  const page = a.query.pages[0];
  const url = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_'));
  const text = [];
  let heading = '', skip = false, buf = [];
  const flush = () => { if (buf.length) text.push(...blocksFrom([buf.join(' ')], heading, url)); buf = []; };
  for (const line of String(page.extract || '').split('\n')) {
    const h = line.match(/^=+\s*(.+?)\s*=+$/);
    if (h) { flush(); skip = SKIP_SECTIONS.test(h[1]); heading = skip ? '' : h[1]; continue; }
    if (!skip && line.trim()) buf.push(line.trim());
  }
  flush();
  const desc = page.description || '';
  const musician = /singer|musician|band|composer|rapper|songwriter|\bgroup\b|\bdj\b|producer|duo|pianist|guitarist/i.test(desc) && !/\b(song|single|album|EP)\b/i.test(desc);
  // "1978 single by the B-52's" / "1979 song by Siouxsie and the Banshees" / "album by The Cure"
  const work = desc.match(/\b(song|single|album|EP)\b.*?\bby (.+?)(?:\s*\(.*)?$/i);
  // "by the Cure" -> "The Cure" (the article's own name for the band)
  const byArtist = work ? work[2].trim().replace(/^the /, 'The ') : '';
  const songs = work && /song|single/i.test(work[1]) ? [{ title: page.title.replace(/\s*\(.*?\)\s*$/, ''), artist: byArtist }] : [];
  const links = await soft('links', () => wikiLinks(page.title, page.extract || ''), [], []);
  return {
    source: 'wikipedia', title: page.title, url, credit: 'Wikipedia, CC BY-SA 4.0', description: desc,
    text, motifs: [], colours: [], values: [], otherNames: [], related: [], people: [], artists: musician ? [page.title] : byArtist ? [byArtist] : [], songs,
    films: [], tv: [], anime: [], books: [], games: [], fashion: [], activities: [], places: [], media: [], links,
    decade: '', location: '', playlist: null
  };
}

// Music-industry words every song and band article links to; they lead nowhere interesting.
const GENERIC_LINK = /^(Single \(music\)|Song|Album|Studio album|Live album|Compilation album|Record label|Record producer|Record chart|Music genre|Extended play|Music video|Cover version|Lead vocalist|Singing|Songwriter|Guitar|Bass guitar|Electric guitar|Drum kit|Riff|Lyrics|Refrain|Verse|B-side|Phonograph record|Billboard \(magazine\)|Billboard Hot 100|UK Singles Chart|Gramophone record|Rolling Stone)$/i;

// Links inside a Wikipedia article, ranked by how often the article mentions them.
async function wikiLinks(title, extract) {
  const found = [];
  let cont = {};
  for (let i = 0; i < 2; i++) {
    const d = await api(WIKI, { action: 'query', prop: 'links', titles: title, redirects: '1', pllimit: '500', plnamespace: '0', ...cont });
    found.push(...(d.query.pages[0].links || []).map(l => l.title));
    if (!d.continue) break;
    cont = d.continue;
  }
  // Score: how often the article mentions it, much more if the opening paragraph does, and
  // less if it's only ever written in lower case (a common word such as "guitar", not a name).
  const lower = extract.toLowerCase(), intro = extract.slice(0, 900).toLowerCase();
  return [...new Set(found)]
    .filter(t => !/^\d{1,4}$/.test(t) && !/^(List of|Index of|Outline of)/i.test(t) && !/disambiguation/i.test(t) && t !== title)
    .filter(t => !GENERIC_LINK.test(t))
    .map(t => {
      const name = t.replace(/\s*\(.*?\)\s*$/, ''), k = name.toLowerCase();
      const n = lower.split(k).length - 1;
      // A name is written with its capitals mid-sentence ("by the B-52's", "in Athens"), a common word isn't.
      const at = extract.indexOf(name), named = at > 0 && /[a-z,;:'"] $/.test(extract.slice(Math.max(0, at - 2), at)) || /[A-Z0-9]/.test(name.slice(1)) && at >= 0;
      const common = !named && !/[\s-]/.test(name);              // one plain word: "Single", "Guitar"
      return { t, n, score: n + (intro.includes(k) ? 6 : 0) + (named ? 2 : 0) - (named ? 0 : 3) - (common ? 8 : 0) };
    })
    .filter(x => x.n > 0)
    .sort((a, b) => b.score - a.score || a.t.localeCompare(b.t))
    .slice(0, 48).map(x => x.t);
}

async function getProfile(input) {
  return remember('profile:' + input.toLowerCase(), 60 * 60 * 1000, async () => {
    const seed = seedFor(input);
    const candidates = uniq([seed?.fandom, seed?.display, input, input.replace(/\b\w/g, c => c.toUpperCase())].filter(Boolean));
    let wikiError = null;
    for (const name of candidates) {
      try {
        const d = await api(FANDOM, { action: 'parse', page: name, prop: 'wikitext', redirects: '1' });
        const w = d.parse?.wikitext || '';
        if (/^#redirect/i.test(w) || w.length < 300) continue;
        return withSeed(profileFromWiki(d.parse.title, w), seed);
      } catch (e) {
        if (e.code !== 'missingtitle' && e.code !== 'invalidtitle') { wikiError = e; break; }
      }
    }
    try { return withSeed(await profileFromWikipedia(input), seed); }
    catch (e) { throw wikiError && e.status !== 404 ? wikiError : e; }
  });
}

// Hand-written curation in data/aesthetics.json adds to (never replaces) the wiki.
function withSeed(p, seed) {
  if (!seed) return p;
  p.display = seed.display;
  p.imageQueries = seed.imageQueries || [];
  p.museumQueries = seed.museumQueries || [];
  p.songs = uniq([...(seed.songs || []), ...p.songs], s => (s.title + '|' + s.artist).toLowerCase());
  p.artists = uniq([...(seed.artists || []), ...p.artists]);
  if (seed.playlist) p.playlist = seed.playlist;
  p.videoQueries = seed.videoQueries || [];
  return p;
}

// ---------------------------------------------------------------- what to search for

const yearOf = s => { const m = String(s || '').match(/(\d{3,4})/); return m ? +m[1] : null; };

function plan(p) {
  if (p._plan) return p._plan;
  const topic = p.display || p.title;
  // Short, searchable phrases: "Sweaters, sweater vests, cardigans" -> "Sweaters".
  const short = q => q.replace(/\(.*?\)/g, ' ').split(/,|;|:/)[0].replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
  // Pickier pictures: a search for something generic ("polka dots", "cardigans") always names the
  // aesthetic, and a result is kept only if its title, tags or description mention the aesthetic.
  // Searches for a person or place must mention that person or place. Hand-curated searches
  // (data/aesthetics.json) are trusted as they are.
  const names = uniq([topic, p.title, ...(p.otherNames || [])].map(n => plain(n).replace(/\s*\(.*?\)\s*/g, ' ').trim()).filter(n => n.length >= 3 && n.length <= 40));
  const need = new Map();
  const add = (q, terms) => { if (q && !need.has(q)) need.set(q, terms); return q; };
  const withTopic = m => add(topic + ' ' + short(m.replace(/\//g, ' ')), names);
  const groups = [
    (p.imageQueries || []).map(q => add(q, [])),
    p.motifs.map(withTopic),
    p.fashion.slice(0, 16).map(withTopic),
    p.people.slice(0, 10).map(n => add(n, [n])),
    p.activities.slice(0, 8).map(withTopic),
    p.places.slice(0, 8).map(n => add(short(n), [short(n)]))
  ];
  const images = [];
  for (let i = 0; groups.some(g => i < g.length); i++) for (const g of groups) if (g[i]) images.push(g[i]);
  images.unshift(add(topic, names));

  const y = yearOf(p.decade);
  const historic = y && y < 1950;
  const museum = uniq([...(p.museumQueries || []), ...(historic ? [...p.people.slice(0, 6), topic] : [])]);

  const songs = p.songs.map(s => ({ type: 'song', term: s.title + ' ' + s.artist, title: s.title, artist: s.artist }));
  const artists = p.artists.slice(0, 30).map(a => ({ type: 'artist', term: a, artist: a }));
  // The wiki's own songs, then Gemini's suggestions (buildPage), then its artists, taken in turn so
  // it isn't ten songs by one artist in a row. Searching Apple Music for the aesthetic's name is
  // only the last resort, when there are no suggestions (see music()).
  const mix = ideas => {
    const lists = [[...songs], (ideas || []).map(s => ({ type: 'song', term: s.title + ' ' + s.artist, title: s.title, artist: s.artist })), [...artists]];
    if (!ideas?.length && p.source === 'aesthetics-wiki') lists.push([{ type: 'topic', term: topic }]);
    const out = [];
    while (lists.some(l => l.length)) for (const l of lists) if (l.length) out.push(l.shift());
    return out;
  };
  const music = mix(null);

  const screen = [...p.films.map(f => ({ ...f, type: 'film' })), ...p.tv.map(f => ({ ...f, type: 'tv' })), ...p.anime.map(f => ({ ...f, type: 'anime' }))];
  // Never offer the page's own subject as a way further in (a band's page listed only the band).
  const self = new Set([norm(topic), norm(p.title)]);
  const people = uniq([...p.people, ...p.artists]).filter(n => !self.has(norm(n)));
  const video = [...(p.videoQueries || []), ...p.songs.map(s => s.title + ' ' + s.artist), ...p.artists.slice(0, 10).map(a => a + ' live')];
  for (const q of museum) if (!need.has(q)) need.set(q, (p.museumQueries || []).includes(q) ? [] : [q]);
  // Commons categories are sorted by hand, so everything in them is on topic.
  // Only the aesthetic's own name: the wiki's other names can be other subjects on Commons.
  const categories = uniq([...(p.commonsCategories || []), topic, p.title]).map(n => 'incategory:"' + n.replace(/"/g, '') + '"');
  for (const q of categories) need.set(q, []);
  // Gemini's searches for what the aesthetic looks like (buildPage) come first. They're trusted like
  // hand-picked ones: a photo of a protein tub won't mention "Protein Packaging".
  const withIdeas = searches => { for (const q of searches) if (!need.has(q)) need.set(q, []); return uniq([...searches, ...images]); };
  return (p._plan = { images: uniq(images), withIdeas, museum, music, mix, screen, people, video, need, names, categories });
}

// ---------------------------------------------------------------- Wikipedia, for documented history

// The Wikipedia article about the same aesthetic, if there is one. Accepted only when Wikipedia
// itself describes it as a style, movement, genre or subculture, so "Bombardier" (a fashion on
// the wiki) never pulls in the aircraft company.
const STYLEISH = /\b(aesthetic|style|movement|subculture|genre|fashion|art|architect\w*|design|music|trend|culture|period|era|school of|scene|youth|tradition|craft|decor\w*|interior|photograph\w*|literary|literature)\b/i;
// Pages about one thing, not a style: a band, a film, a company, a person.
const STRICT_STYLE = /\b(aesthetic|style|movement|subculture|genre|fashion|trend|art movement)\b/i;
const NOT_STYLE = /\b(molecul\w*|protein|chemical|chemistry|biolog\w*|gene|genetic\w*|enzyme|cell|disease|medical|medicine|mathematic\w*|physics|band|group|duo|album|song|single|film|novel|book|video game|company|brand|manufacturer|team|club|rapper|singer|musician|actor|actress|artist|designer|politician|footballer|born|television|tv series|episode|magazine|newspaper|website|software|city|town|village|river|mountain|species|genus)\b/i;
// `choice` is Gemini's answer (api/_vision.js pictureIdeas): an article title, '' for none, or
// undefined when there's no answer, and then the rules below decide.
async function wikipediaTwin(p, choice) {
  if (p.source !== 'aesthetics-wiki') return null;
  const base = p.display || p.title;
  if (choice === '') return null;
  if (choice) return remember('twinai:' + choice.toLowerCase(), 24 * 60 * 60 * 1000, async () => {
    const d = await api(WIKI, { action: 'query', titles: choice, redirects: '1', prop: 'description|pageprops', ppprop: 'disambiguation' });
    const pg = d.query?.pages?.[0];
    if (!pg || pg.missing || pg.invalid || pg.pageprops?.disambiguation !== undefined) return null;
    return { title: pg.title, description: pg.description || '', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(pg.title.replace(/ /g, '_')) };
  });
  return remember('twin:' + base.toLowerCase(), 24 * 60 * 60 * 1000, async () => {
    const others = (p.otherNames || []).slice(0, 3);
    const cands = uniq([base, ...others, ...['aesthetic', 'art movement', 'style', 'subculture', 'fashion', 'music genre', 'architecture'].map(q => base + ' (' + q + ')')]).slice(0, 12);
    const d = await api(WIKI, { action: 'query', titles: cands.join('|'), redirects: '1', prop: 'description|pageprops', ppprop: 'disambiguation' });
    const byTitle = new Map((d.query?.pages || []).map(pg => [pg.title, pg]));
    const follow = t => { for (const r of [...(d.query?.normalized || []), ...(d.query?.redirects || [])]) if (r.from === t) t = r.to; return t; };
    for (const c of cands) {
      const pg = byTitle.get(follow(c));
      if (!pg || pg.missing || pg.invalid || pg.pageprops?.disambiguation !== undefined) continue;
      const desc = pg.description || '';
      if (!/\(.+\)$/.test(c) && (!STYLEISH.test(desc) || NOT_STYLE.test(desc))) continue;
      // Another name from the wiki has to be described as a style outright ("Protein Design", the
      // wiki's other name for Protein Packaging, is a Wikipedia article about molecules).
      if (others.includes(c) && c !== base && !STRICT_STYLE.test(desc)) continue;
      // Wikipedia sends some names on to a different subject ("Protein packaging" goes to "Protein
      // design", about molecules). Keep it only if one name contains all the words of the other.
      if (!sameSubject(c, pg.title)) continue;
      return { title: pg.title, description: pg.description || '', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(pg.title.replace(/ /g, '_')) };
    }
    return null;
  });
}
function sameSubject(asked, found) {
  const words = t => new Set(norm(String(t).replace(/\s*\(.*?\)\s*/g, ' ')).split(' ').filter(w => w && !['the', 'a', 'an', 'of', 'and', 'aesthetic', 'style'].includes(w)));
  const a = words(asked), f = words(found);
  if (!a.size || !f.size) return false;
  return [...a].every(w => f.has(w)) || [...f].every(w => a.has(w));
}
// A few paragraphs of documented history from that article.
async function wikipediaText(twin) {
  return remember('wptext:' + twin.title, 24 * 60 * 60 * 1000, async () => {
    const a = await api(WIKI, { action: 'query', prop: 'extracts', explaintext: '1', exsectionformat: 'wiki', redirects: '1', titles: twin.title });
    const out = []; let heading = '', skip = false, buf = [];
    const flush = () => { if (buf.length) out.push(...blocksFrom([buf.join(' ')], heading, twin.url)); buf = []; };
    for (const line of String(a.query?.pages?.[0]?.extract || '').split('\n')) {
      const h = line.match(/^=+\s*(.+?)\s*=+$/);
      if (h) { flush(); skip = SKIP_SECTIONS.test(h[1]); heading = skip ? '' : h[1]; continue; }
      if (!skip && line.trim()) buf.push(line.trim());
    }
    flush();
    return out.slice(0, 24).map(b => ({ ...b, heading: b.heading ? 'From Wikipedia: ' + b.heading : 'From Wikipedia', credit: 'Wikipedia, CC BY-SA 4.0', documented: true }));
  });
}
// The pictures Wikipedia's editors chose for that article.
async function wikipediaImages(twin, topic) {
  return remember('wpimg:' + twin.title, 24 * 60 * 60 * 1000, async () => {
    const d = await api(WIKI, { action: 'query', generator: 'images', titles: twin.title, gimlimit: '50', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'LicenseShortName|Artist|ObjectName|ImageDescription' });
    const out = [];
    for (const pg of d.query?.pages || []) {
      const i = pg.imageinfo?.[0];
      if (!i || !/^image\/(jpeg|png|webp)$/.test(i.mime) || i.width < 400 || i.height < 300 || BAD_IMAGE_TITLE.test(pg.title)) continue;
      if (!/^https:\/\/upload\.wikimedia\.org\//.test(i.thumburl || '')) continue;
      const meta = i.extmetadata || {};
      const license = stripHtml(meta.LicenseShortName?.value) || 'Rights unclear';
      const free = GOOD_LICENSE.test(license) && !BAD_LICENSE.test(license);
      const desc = stripHtml(meta.ImageDescription?.value);
      out.push({
        kind: 'image', url: i.thumburl, w: i.thumbwidth, h: i.thumbheight, hi: i.width >= 1600,
        title: (stripHtml(meta.ObjectName?.value) || desc || pg.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' ')).slice(0, 140),
        artist: stripHtml(meta.Artist?.value).slice(0, 120), license: free ? license : 'Rights unclear', source: i.descriptionurl,
        via: 'Wikipedia: ' + twin.title, about: topic, _text: pg.title + ' ' + desc
      });
    }
    return out;
  });
}

// ---------------------------------------------------------------- relevance

// Does this picture's text mention any of the terms (whole words, accents and case ignored)?
// People must be named in full: a shared surname isn't enough ("Mark Dery" is not "Juliane Déry").
const wordsOf = s => ' ' + norm(s) + ' ';
function mentions(text, terms) {
  if (!terms || !terms.length) return true;
  const t = wordsOf(text);
  return terms.some(term => {
    const n = norm(term); if (!n) return false;
    if (t.includes(' ' + n + ' ')) return true;
    // Names written together ("SunRa") or apart ("Cottage core").
    if (n.length >= 5 && t.replace(/ /g, '').includes(n.replace(/ /g, ''))) return true;
    // "Octavia Butler" also matches "Octavia E. Butler" (one middle name or initial).
    const w = n.split(' ');
    if (w.length === 2 && w[0].length >= 3 && new RegExp(' ' + w[0] + ' [a-z]{1,12} ' + w[1] + ' ').test(t)) return true;
    // "Afrofuturism" also matches "afrofuturist".
    if (n.length >= 7 && !n.includes(' ') && t.includes(' ' + n.slice(0, -3))) return true;
    return false;
  });
}
// Never let these through, whatever the aesthetic.
const NEVER = /\b(swastika|nazi|hitler|ku klux|kkk|white power|nsfw|porn\w*|nude|naked|topless)\b/i;
const keep = (it, terms) => !NEVER.test(it._text || it.title || '') && mentions(it._text || (it.title + ' ' + (it.artist || '')), terms);
const clean = it => { if (!it) return it; const { _text, ...rest } = it; return rest; };

// ---------------------------------------------------------------- sources

async function commonsImages(query, offset) {
  return remember('commons:' + query + ':' + offset, 6 * 60 * 60 * 1000, async () => {
    const d = await api(COMMONS, {
      action: 'query', generator: 'search', gsrsearch: query + ' filetype:bitmap', gsrnamespace: '6',
      gsrlimit: '20', gsroffset: String(offset * 20), prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '960', iiextmetadatafilter: 'LicenseShortName|Artist|ObjectName|ImageDescription|Categories'
    });
    const pages = (d.query?.pages || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
    const items = [];
    for (const pg of pages) {
      const i = pg.imageinfo?.[0];
      if (!i || !/^image\/(jpeg|png|webp)$/.test(i.mime) || i.width < 600 || i.height < 400) continue;
      if (BAD_IMAGE_TITLE.test(pg.title)) continue;
      const meta = i.extmetadata || {};
      const license = stripHtml(meta.LicenseShortName?.value);
      if (!GOOD_LICENSE.test(license) || BAD_LICENSE.test(license)) continue;
      if (!/^https:\/\/upload\.wikimedia\.org\//.test(i.thumburl || '')) continue;
      items.push({
        kind: 'image', url: i.thumburl, w: i.thumbwidth, h: i.thumbheight, hi: i.width >= 1600,
        title: stripHtml(meta.ObjectName?.value) || pg.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' '),
        artist: stripHtml(meta.Artist?.value).slice(0, 120), license, source: i.descriptionurl, via: 'Wikimedia Commons', about: query.replace(/^incategory:"(.*)"$/, '$1'),
        _text: [pg.title, stripHtml(meta.ObjectName?.value), stripHtml(meta.ImageDescription?.value).slice(0, 600), String(meta.Categories?.value || '').replace(/\|/g, ' ')].join(' ')
      });
    }
    return { items, next: d.continue?.gsroffset ?? null };
  });
}

const OV_LICENSE = { by: 'CC BY', 'by-sa': 'CC BY-SA', cc0: 'CC0', pdm: 'Public domain' };
async function openverseImages(query, page) {
  return remember('openverse:' + query + ':' + page, 6 * 60 * 60 * 1000, async () => {
    const d = await getJSON('https://api.openverse.org/v1/images/?' + new URLSearchParams({ q: query, license: 'by,by-sa,cc0,pdm', mature: 'false', page_size: '12', page: String(page + 1) }));
    const items = (d.results || []).filter(r => r.id && (r.width || 800) >= 500 && !BAD_IMAGE_TITLE.test(r.title || '') && r.source !== 'wikimedia').map(r => ({
      kind: 'image', url: 'https://api.openverse.org/v1/images/' + r.id + '/thumb/', w: r.width || 4, h: r.height || 3, hi: (r.width || 0) >= 1600,
      title: stripHtml(r.title || query).slice(0, 140), artist: stripHtml(r.creator || '').slice(0, 120),
      license: (OV_LICENSE[r.license] || 'CC ' + String(r.license).toUpperCase()) + (r.license_version && !/cc0|pdm/.test(r.license) ? ' ' + r.license_version : ''),
      source: 'https://openverse.org/image/' + r.id, via: 'Openverse' + (r.provider ? ' / ' + r.provider : ''), about: query,
      _text: [r.title, r.creator, ...(r.tags || []).map(t => t.name)].join(' ')
    }));
    return { items, next: d.page_count > page + 1 ? page + 1 : null };
  });
}

// The Metropolitan Museum of Art: search, then fetch a few objects (public domain only).
async function metImages(query, page) {
  const ids = await remember('met:' + query, 24 * 60 * 60 * 1000, async () =>
    (await getJSON('https://collectionapi.metmuseum.org/public/collection/v1/search?' + new URLSearchParams({ q: query, hasImages: 'true' }))).objectIDs || []);
  const pick = ids.slice(page * 5, page * 5 + 5);
  const objs = await Promise.all(pick.map(id => remember('metobj:' + id, 7 * 24 * 60 * 60 * 1000, () =>
    getJSON('https://collectionapi.metmuseum.org/public/collection/v1/objects/' + id)).catch(() => null)));
  return objs.filter(o => o && o.isPublicDomain && /^https:\/\/images\.metmuseum\.org\//.test(o.primaryImageSmall || '')).map(o => ({
    kind: 'image', art: true, url: o.primaryImageSmall, w: 4, h: 5, hi: true,
    title: stripHtml(o.title) + (o.objectDate ? ', ' + o.objectDate : ''), artist: stripHtml(o.artistDisplayName || o.culture || ''),
    license: 'Public domain (CC0)', source: o.objectURL, via: 'The Met', about: query,
    _text: [o.title, o.artistDisplayName, o.culture, o.period, o.dynasty, o.classification, o.objectName, o.medium, o.objectDate, ...(o.tags || []).map(t => t.term)].join(' ')
  }));
}

async function museumImages(query, page) {
  return remember('museum:' + query + ':' + page, 24 * 60 * 60 * 1000, async () => {
    const [aic, cma] = await Promise.all([
      getJSON('https://api.artic.edu/api/v1/artworks/search?' + new URLSearchParams({
        q: query, 'query[term][is_public_domain]': 'true', fields: 'id,title,artist_title,date_display,image_id,thumbnail,style_titles,term_titles,classification_titles,place_of_origin', limit: '8', page: String(page + 1)
      }), { 'AIC-User-Agent': UA }).catch(() => null),
      getJSON('https://openaccess-api.clevelandart.org/api/artworks/?' + new URLSearchParams({ q: query, cc0: '1', has_image: '1', limit: '8', skip: String(page * 8) })).catch(() => null)
    ]);
    if (!aic && !cma) throw Error('museums unavailable');
    const a = (aic?.data || []).filter(x => x.image_id).map(x => ({
      kind: 'image', art: true, url: `https://www.artic.edu/iiif/2/${x.image_id}/full/843,/0/default.jpg`,
      w: x.thumbnail?.width || 4, h: x.thumbnail?.height || 5, hi: true,
      title: stripHtml(x.title) + (x.date_display ? ', ' + x.date_display : ''), artist: stripHtml(x.artist_title || ''),
      license: 'Public domain (CC0)', source: 'https://www.artic.edu/artworks/' + x.id, via: 'Art Institute of Chicago', about: query,
      _text: [x.title, x.artist_title, x.date_display, x.place_of_origin, ...(x.style_titles || []), ...(x.term_titles || []), ...(x.classification_titles || [])].join(' ')
    }));
    const c = (cma?.data || []).filter(x => x.images?.web?.url).map(x => ({
      kind: 'image', art: true, url: x.images.web.url, w: +x.images.web.width || 4, h: +x.images.web.height || 5, hi: true,
      title: stripHtml(x.title) + (x.creation_date ? ', ' + x.creation_date : ''), artist: stripHtml((x.creators?.[0]?.description || '').replace(/\s*\(.*$/, '')),
      license: 'CC0', source: x.url, via: 'Cleveland Museum of Art', about: query,
      _text: [x.title, x.creators?.[0]?.description, x.creation_date, x.culture?.join?.(' '), x.type, x.technique, x.department, stripHtml(x.description || '').slice(0, 500)].join(' ')
    }));
    const m = await metImages(query, page).catch(() => []);
    const items = [];
    for (let i = 0; i < Math.max(a.length, c.length, m.length); i++) { if (a[i]) items.push(a[i]); if (c[i]) items.push(c[i]); if (m[i]) items.push(m[i]); }
    return { items, next: items.length >= 8 ? page + 1 : null };
  });
}

function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿]+/g, ' ').trim(); }
async function music(job) {
  return remember('music:' + job.type + ':' + job.term, 24 * 60 * 60 * 1000, async () => {
    const d = await getJSON('https://itunes.apple.com/search?' + new URLSearchParams({ term: job.term, media: 'music', entity: 'song', limit: job.type === 'topic' ? '25' : '10', country: 'US' }));
    let r = (d.results || []).filter(t => t.previewUrl && t.trackName);
    // Pop: the artist is the singer. Classical: iTunes names the performer, so the
    // composer's surname has to appear in the track or album title instead.
    if (job.artist) {
      // Spaces ignored, so "The B-52s" matches "The B-52's".
      const a = norm(job.artist).replace(/ /g, ''), last = norm(job.artist).split(' ').pop();
      const byArtist = r.filter(t => { const n = norm(t.artistName).replace(/ /g, ''); return n && (n.includes(a) || a.includes(n)); });
      r = byArtist.length ? byArtist : r.filter(t => last.length > 3 && norm(t.trackName + ' ' + t.collectionName).includes(last));
    }
    if (job.type === 'song') { const s = norm(job.title); r = r.filter(t => norm(t.trackName).includes(s)).slice(0, 1); }
    else if (job.type === 'artist') r = r.slice(0, 2);
    // The aesthetic's name: only songs Apple Music files under a genre of that name. (A song merely
    // called "16 Bit" isn't 16-bit music.)
    else { const k = norm(job.term); r = r.filter(t => norm(t.primaryGenreName) === k).slice(0, 4); }
    return r.map(t => ({
      kind: 'music', title: t.trackName, artist: t.artistName, album: t.collectionName || '', year: (t.releaseDate || '').slice(0, 4),
      art: String(t.artworkUrl100 || '').replace(/100x100bb/, '600x600bb'), preview: t.previewUrl, link: t.trackViewUrl, via: 'Apple Music'
    }));
  });
}

// Short descriptions and free-licensed thumbnails for people and topics.
async function describe(titles) {
  if (!titles.length) return [];
  const d = await api(WIKI, { action: 'query', prop: 'pageimages|description', piprop: 'thumbnail|name', pithumbsize: '400', pilicense: 'free', redirects: '1', titles: titles.join('|') });
  const byTitle = new Map((d.query.pages || []).map(p => [p.title, p]));
  const normalized = new Map((d.query.normalized || []).map(r => [r.from, r.to]));
  const redirects = new Map((d.query.redirects || []).map(r => [r.from, r.to]));
  return titles.map(t => {
    const n = normalized.get(t) || t;
    const p = byTitle.get(redirects.get(n) || n);
    const ok = p && !p.missing && !/same term|disambiguation/i.test(p.description || '');
    return {
      title: t, blurb: ok ? p.description || '' : '',
      thumb: ok ? p.thumbnail?.source || null : null,
      thumbSource: ok && p.pageimage ? 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(p.pageimage) : null
    };
  });
}

async function youtube(q) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return [];
  return remember('yt:' + q, 7 * 24 * 60 * 60 * 1000, async () => {
    const d = await getJSON('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', safeSearch: 'strict', maxResults: '2', q, key }));
    return (d.items || []).filter(v => v.id?.videoId).map(v => ({
      kind: 'video', provider: 'youtube', id: v.id.videoId, title: stripHtml(v.snippet.title), channel: stripHtml(v.snippet.channelTitle),
      thumb: v.snippet.thumbnails?.high?.url || v.snippet.thumbnails?.medium?.url, source: 'https://www.youtube.com/watch?v=' + v.id.videoId
    }));
  });
}

async function posters(list) {
  const key = process.env.TMDB_API_KEY;
  if (!key) return list.map(x => ({ ...x, poster: null }));
  return Promise.all(list.map(x => remember('tmdb:' + x.type + ':' + x.title + ':' + x.year, 7 * 24 * 60 * 60 * 1000, async () => {
    const kind = x.type === 'film' ? 'movie' : 'tv';
    const q = { query: x.title, api_key: key, include_adult: 'false' };
    if (x.year) q[kind === 'movie' ? 'year' : 'first_air_date_year'] = x.year;
    const d = await getJSON(`https://api.themoviedb.org/3/search/${kind}?` + new URLSearchParams(q)).catch(() => ({}));
    const hit = (d.results || [])[0];
    return { ...x, poster: hit?.poster_path ? 'https://image.tmdb.org/t/p/w342' + hit.poster_path : null, tmdb: hit ? `https://www.themoviedb.org/${kind}/${hit.id}` : null };
  })));
}

// ---------------------------------------------------------------- the page

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = s => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);

const CURSOR_KEYS = ['p', 't', 'wi', 'cv', 'ov', 'mv', 'mu', 'pe', 'li', 've', 'sc', 'wt', 'wp', 'cc'];
const encodeCursor = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function decodeCursor(c) {
  const out = Object.fromEntries(CURSOR_KEYS.map(k => [k, 0]));
  if (!c) return out;
  try {
    const o = JSON.parse(Buffer.from(c, 'base64url').toString());
    for (const k of CURSOR_KEYS) out[k] = Number.isInteger(o[k]) && o[k] >= 0 && o[k] < 100000 ? o[k] : 0;
  } catch {}
  return out;
}

// Visit the queries in turn (motif, fashion piece, person, motif, ...) so the
// subject keeps changing as you scroll. Visit v uses query v % n, result page
// floor(v / n), and keeps a few pictures from it.
async function walk(queries, v, want, perVisit, fetchPage, seen, label, failed, maxCalls = 3, need = null) {
  const out = [];
  const n = queries.length;
  for (let calls = 0; out.length < want && calls < maxCalls && n; calls++, v++) {
    const res = await soft(label, () => fetchPage(queries[v % n], Math.floor(v / n)), null, failed);
    if (!res) { v++; break; } // the source refused: don't hammer it, try again on the next visit
    let took = 0;
    const q = queries[(v) % n];
    for (const it of res.items) {
      if (need && !keep(it, need.get(q))) continue;           // off topic
      const twin = (it.title + '|' + it.artist).toLowerCase(); // the same photo uploaded twice
      if (seen.has(it.url) || seen.has(twin) || out.length >= want || took >= perVisit) continue;
      seen.add(it.url); seen.add(twin); out.push(it); took++;
    }
  }
  return { items: out, v };
}

function chipsCard(p, n) {
  const options = [
    p.motifs.length && { kind: 'chips', heading: 'Key motifs', chips: p.motifs.slice(0, 14) },
    p.colours.length && { kind: 'chips', heading: 'Key colours', chips: p.colours.slice(0, 10), swatch: true },
    p.fashion.length && { kind: 'chips', heading: 'Wear it', chips: p.fashion.slice(0, 18) },
    p.activities.length && { kind: 'chips', heading: 'Things to do', chips: p.activities.slice(0, 14) },
    p.values.length && { kind: 'chips', heading: 'Key values', chips: p.values.slice(0, 10) },
    p.otherNames.length && { kind: 'chips', heading: 'Also called', chips: p.otherNames.slice(0, 8) },
    p.books.length && { kind: 'chips', heading: 'Read', chips: p.books.slice(0, 10).map(b => b.title + (b.by ? ' · ' + b.by : '')) },
    p.games.length && { kind: 'chips', heading: 'Play', chips: p.games.slice(0, 10).map(b => b.title) }
  ].filter(Boolean);
  return options.length ? { ...options[n % options.length], source: p.url, credit: p.credit } : null;
}

const cycle = (list, start, n) => (list.length ? Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(start + i) % list.length]) : []);

async function buildPage(input, cursorText) {
  const cur = decodeCursor(cursorText);
  const failed = [];
  if (safety.classify(input).level === 'blocked') throw notAvailable();
  const p = await getProfile(input);
  const check = await safety.verdict(p.display || p.title, p.text.slice(0, 2).map(t => t.body).join(' '));
  if (check.level === 'blocked') throw notAvailable();
  const flags = await safety.flagged();
  const P = plan(p);
  const topic = p.display || p.title;
  const seen = new Set();
  const r = rng(hash(p.title) + cur.p * 7919);

  // Songs Gemini suggested for this topic (api/_vision.js). The first visit waits for them a few
  // seconds at most; if they aren't ready, this page is cached only briefly so they arrive soon.
  // Picture ideas too: what to search for, and which Wikipedia article is the same subject.
  let waitingForSongs = false;
  const about = p.description || p.text[0]?.body || '';
  const wait = work => Promise.race([work, new Promise(ok => setTimeout(ok, 7000, { pending: true }).unref?.())]);
  const [ideas, looks] = await Promise.all([
    soft('song ideas', () => wait(vision.songIdeas(topic, about)), null, failed),
    soft('picture ideas', () => wait(vision.pictureIdeas(topic, about)), null, failed)
  ]);
  if (ideas?.pending || looks?.pending) waitingForSongs = true;
  const musicList = ideas?.songs?.length ? P.mix(ideas.songs) : P.music;
  const imageList = looks?.ideas?.searches?.length ? P.withIdeas(looks.ideas.searches) : P.images;

  // Fetch everything for this page at once.
  const musicJobs = cycle(musicList, cur.mu, 3); // iTunes allows about 20 searches a minute
  const peoplePick = cur.p % 2 === 0 ? cycle(P.people, cur.pe, 4) : [];
  const screenPick = cur.p % 3 === 1 ? cycle(P.screen, cur.sc, 5) : [];
  const wikiPick = WIKI_IMAGES && p.files ? p.files.slice(cur.wi, cur.wi + PER_PAGE.wiki + 2) : [];
  const twin = await soft('wikipedia', () => wikipediaTwin(p, looks?.ideas ? looks.ideas.wikipedia : undefined), null, failed);
  const [wiki, commons, openverse, museum, tracks, people, videos, screen, wpText, wpImgs, category] = await Promise.all([
    wikiPick.length ? soft('wiki images', () => wikiImages(wikiPick, topic), [], failed).then(a => a.slice(0, PER_PAGE.wiki)) : [],
    walk(imageList, cur.cv, PER_PAGE.commons, 3, commonsImages, seen, 'commons', failed, 3, P.need),
    walk(imageList, cur.ov + 1, PER_PAGE.openverse, 2, openverseImages, seen, 'openverse', failed, 3, P.need), // one query ahead, so the sources differ
    P.museum.length ? walk(P.museum, cur.mv, PER_PAGE.museum, 2, museumImages, seen, 'museums', failed, 2, P.need) : { items: [], v: 0 },
    Promise.all(musicJobs.map(j => soft('music', () => music(j), [], failed))).then(a => uniq(a.flat(), t => t.preview).slice(0, PER_PAGE.music)),
    peoplePick.length ? soft('people', () => describe(peoplePick), peoplePick.map(t => ({ title: t })), failed) : null,
    P.video.length && process.env.YOUTUBE_API_KEY ? soft('youtube', () => youtube(P.video[cur.ve % P.video.length]), [], failed) : [],
    screenPick.length ? soft('posters', () => posters(screenPick), screenPick, failed) : null,
    twin ? soft('wikipedia text', () => wikipediaText(twin), [], failed).then(a => a.slice(cur.wt, cur.wt + PER_PAGE.wptext)) : [],
    twin ? soft('wikipedia images', () => wikipediaImages(twin, topic), [], failed).then(a => a.filter(i => !NEVER.test(i._text)).slice(cur.wp, cur.wp + PER_PAGE.wpimg)) : [],
    P.categories.length ? walk(P.categories, cur.cc, PER_PAGE.category, 3, commonsImages, seen, 'commons categories', failed, 2, P.need) : { items: [], v: 0 }
  ]);

  // Pictures chosen by people who know the subject come first: the wiki's own, Wikipedia's,
  // Commons categories and museums; then keyword searches that passed the relevance check.
  // `pick` says how a picture was found, so For You can show only the ones people chose for the
  // subject (an article's own pictures, a Commons category) and leave keyword searches out.
  const tag = (a, pick) => a.map(i => ({ ...i, pick }));
  const images = [...tag(wiki, 'wiki'), ...tag(wpImgs, 'article'), ...tag(category.items, 'category'), ...tag(museum.items, 'museum'),
    ...tag(commons.items, 'search'), ...tag(openverse.items, 'search')].map(clean);
  const other = [];

  // Text from the wiki, in order. The very first paragraph is the big intro card.
  const text = [...p.text.slice(cur.t, cur.t + PER_PAGE.text).map((b, i) => ({ ...b, credit: p.credit, lead: cur.p === 0 && i === 0 })), ...wpText];

  // First page: when and where it began, and how it sounds.
  if (cur.p === 0) {
    if (p.decade) {
      // "2010s (inspired by the 19th century)" -> big "2010s", the rest underneath.
      const big = p.decade.replace(/\s*[(,;].*$/, '').trim(), more = p.decade.slice(big.length).replace(/^[\s(,;]+|\)\s*$/g, '');
      other.push({ kind: 'fact', big, label: ['Decade of origin' + (more ? ' (' + more + ')' : ''), p.location].filter(Boolean).join(' · '), source: p.url, credit: p.credit });
    }
    if (p.playlist) other.push({ kind: 'embed', provider: 'spotify', id: p.playlist, heading: 'Official Aesthetics Wiki playlist', source: 'https://open.spotify.com/playlist/' + p.playlist });
    if (!process.env.YOUTUBE_API_KEY && p.songs.length) {
      other.push({ kind: 'media', heading: 'Watch', links: p.songs.slice(0, 4).map(s => ({ label: s.title + ', ' + s.artist, url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(s.title + ' ' + s.artist) })) });
    }
  }
  const chips = chipsCard(p, cur.p);
  if (chips) other.push(chips);

  // Related aesthetics open new themed worlds; people and wiki links open plain topics.
  if (p.related.length && cur.p % 2 === 0) {
    const related = p.related.filter(t => safety.levelOf(flags, t) !== 'blocked');
    if (related.length) other.push({ kind: 'links', style: 'aesthetics', heading: 'Related aesthetics', links: cycle(related, cur.li * 6, 6).map(t => ({ title: t })) });
  }
  if (people && p.source === 'wikipedia' && p.links?.length && people.length < 6) {
    // A song's page: its artist first, then what the article links to (album, genre, city...).
    const key = t => norm(String(t).replace(/\s*\(.*?\)\s*$/, '')).replace(/^the /, '');
    const have = new Set([...people.map(x => key(x.title)), key(topic)]);
    const pick = cycle(p.links, cur.li * 6, 8).filter(t => !have.has(key(t)) && have.add(key(t))).slice(0, 6 - people.length);
    const more = await soft('describe', () => describe(pick), pick.map(t => ({ title: t })), failed);
    other.push({ kind: 'links', heading: 'Fall further', links: [...people, ...more] });
  } else if (people) other.push({ kind: 'links', style: 'people', heading: p.source === 'wikipedia' ? 'Fall further' : 'People of ' + topic, links: people });
  else if (p.links?.length) {
    const pick = cycle(p.links, cur.li * 6, 6);
    other.push({ kind: 'links', heading: 'Fall further', links: await soft('describe', () => describe(pick), pick.map(t => ({ title: t })), failed) });
  }
  if (screen?.length) other.push({ kind: 'screen', heading: 'On screen', items: screen.map(s => ({ title: s.title, year: s.year, type: s.type, poster: s.poster || null, link: s.tmdb || null })) });
  other.push(...tracks, ...videos);

  // Mix: images are about half; the first page opens with a big picture and the intro.
  const rest = [...text, ...other];
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const leadAt = rest.findIndex(x => x.lead);
  const items = [];
  const imgs = images.slice();
  if (cur.p === 0 && imgs.length) {
    // The wiki's own lead picture opens the page; otherwise the best large landscape picture.
    const lead = imgs.findIndex(i => i.wiki);
    const best = lead >= 0 && cur.wi === 0 ? lead : imgs.findIndex(i => i.hi && i.w >= i.h);
    items.push({ ...imgs.splice(Math.max(0, best), 1)[0], feature: true });
  }
  if (leadAt >= 0) items.push(...rest.splice(leadAt, 1));
  while (rest.length || imgs.length) {
    if (imgs.length && (!rest.length || r() < imgs.length / (imgs.length + rest.length) + 0.05)) items.push(imgs.shift());
    else items.push(rest.shift());
  }

  if (!images.length && !text.length && !tracks.length && failed.length) {
    throw Object.assign(Error('Sources are busy (' + [...new Set(failed)].join(', ') + '). Try again in a minute.'), { status: 503 });
  }

  const next = cur.p < 300 ? encodeCursor({
    p: cur.p + 1, t: cur.t + PER_PAGE.text,
    wi: cur.wi + wikiPick.length, cv: commons.v, ov: openverse.v - 1, mv: museum.v,
    mu: cur.mu + musicJobs.length, pe: cur.pe + peoplePick.length, li: cur.li + 1, ve: cur.ve + 1, sc: cur.sc + screenPick.length,
    wt: cur.wt + wpText.length, wp: cur.wp + wpImgs.length, cc: category.v
  }) : null;

  return {
    topic: {
      title: p.title, display: topic, description: p.description, url: p.url, source: p.source, credit: p.credit,
      decade: p.decade.replace(/\s*[(,;].*$/, '').trim(), colours: p.colours.slice(0, 6),
      ...(check.level === 'sensitive' ? { sensitive: check.reason } : {}),
      ...(twin ? { wikipedia: twin.url } : {})
    },
    // Savable cards carry a seal (api/_capture.js) so they can be stored exactly as shown.
    items: items.filter(Boolean).map((it, i) => ({ id: `${slug(p.title)}-${cur.p}-${i}`, ...capture.sign(it, slug(p.title)) })),
    next,
    partial: failed.length > 0 || waitingForSongs // some sources failed or song ideas are on the way: cache briefly so the full page arrives soon
  };
}

// ---------- For You's starter set (?start=1) ----------
// For You used to build about 14 random aesthetics from scratch on every visit, so the first
// pictures took 15 to 25 seconds. This gives it a ready set instead: the first page of 16
// aesthetics, trimmed to the cards For You can show. The set changes every hour, and the CDN keeps
// it, so visitors get it at once while a fresh one is made in the background. Pages come through
// the site's own CDN where possible, so aesthetics someone opened recently cost nothing.
const START = { size: 16, tries: 60, budget: 8000 };
const RIGHTS_UNCLEAR = /unclear|unknown/i;
// The same rules as js/foryou.js: pictures people chose for the subject, with clear rights; songs with a preview.
const forYouCard = it => (it.kind === 'image' && !it.wiki && (it.pick === 'article' || it.pick === 'museum') && it.url && it.source && it.license && !RIGHTS_UNCLEAR.test(it.license))
  || (it.kind === 'music' && it.preview && it.title && it.artist);
async function firstPage(title) {
  const host = process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (host) {
    // The same address the browser uses, so it shares the CDN's copy.
    const r = await fetch('https://' + host + '/api/feed?' + new URLSearchParams({ topic: title }), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(START.budget) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  return buildPage(title, '');
}
async function starter(hour) {
  const [names, flags] = await Promise.all([require('./directory.js').listNames(), safety.flagged()]);
  const ok = names.filter(t => safety.levelOf(flags, t) === 'ok');
  // Aesthetics someone has opened before come first: their pages are usually waiting in the CDN,
  // and their AI picture ideas are already saved. Building 30 new ones at once trips Wikimedia's limits.
  const db = vision.serverDb();
  const opened = new Set(db ? ((await db('/rest/v1/ai_pictures?select=slug&status=eq.done&limit=2000').catch(() => null))?.data || []).map(x => x.slug) : []);
  // A different handful every hour, the same for everyone within the hour.
  const r = rng(hash('start') + hour);
  const mix = list => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const known = t => opened.has(slug(t).slice(0, 120).replace(/-$/, ''));
  const order = [...mix(ok.filter(known)), ...mix(ok.filter(t => !known(t)))];
  const out = [], spare = [];
  const timeUp = new Promise(done => setTimeout(done, START.budget).unref?.());
  await Promise.race([timeUp, Promise.all(order.slice(0, START.tries).map(async title => {
    try {
      const page = await firstPage(title);
      if (page.topic?.sensitive || out.length >= START.size) return;
      const items = (page.items || []).filter(forYouCard);
      // Aesthetics with at least two pictures For You can use; ones with a single picture only if short.
      const n = items.filter(i => i.kind === 'image').length;
      if (n >= 2) out.push({ title, page: { topic: page.topic, items, next: page.next } });
      else if (n === 1) spare.push({ title, page: { topic: page.topic, items, next: page.next } });
    } catch {}
  }))]);
  return [...out, ...spare].slice(0, Math.max(out.length, 8)).slice(0, START.size);
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
  if (req.query.start) {
    try {
      const pages = await starter(Math.floor(Date.now() / 36e5));
      // A full set is kept an hour; a short one is remade after a minute. Either way visitors get the
      // last one at once while the next is made.
      res.setHeader('Cache-Control', pages.length >= 6 ? 's-maxage=3600, stale-while-revalidate=86400' : 's-maxage=60, stale-while-revalidate=3600');
      return res.status(200).json({ pages });
    } catch (e) {
      console.error('feed start:', e.message);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ error: e.message });
    }
  }
  const topic = req.query.topic;
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 120 || /[\x00-\x1f]/.test(topic)) {
    return res.status(400).json({ error: 'Invalid topic' });
  }
  const cursor = typeof req.query.cursor === 'string' && req.query.cursor.length < 600 ? req.query.cursor : '';
  try {
    const page = await buildPage(topic.trim(), cursor);
    res.setHeader('Cache-Control', page.partial ? 's-maxage=300' : 's-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(page);
  } catch (e) {
    console.error('feed:', e.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(e.status || 502).json({ error: e.message });
  }
};
module.exports.lib = { profileFromWiki, wikiFileNames, plain, api, remember, uniq, slug, FANDOM, WIKI_IMAGES };
module.exports._test = { starter, forYouCard, sameSubject, wikipediaTwin, wikipediaText, wikipediaImages, mentions, wikiImages, buildPage, getProfile, profileFromWiki, plan, parseInfobox, parseItem, plain, listValue, stripHtml, commonsImages, openverseImages, museumImages, music };
