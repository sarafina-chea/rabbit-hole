// /api/feed?topic=City%20pop&cursor=...
//
// Builds an endless, cursor-paginated feed for one topic from free, openly
// licensed sources. No database and no API keys are needed.
//
//   Text, quotes, dates  -> English Wikipedia (CC BY-SA 4.0)
//   Images               -> Wikimedia Commons (only CC BY, CC BY-SA, CC0, public domain)
//   Related topics       -> links inside the Wikipedia article, ranked by how often
//                           the article mentions them. Each one is a new rabbit hole.
//
// Vercel caches every response at the edge, so a page that has been visited once
// costs nothing to serve again.

const seeds = require('./data/aesthetics.json');

const WIKI = 'https://en.wikipedia.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
// Wikimedia asks for a contact in the User-Agent. Set CONTACT_EMAIL in Vercel's settings.
const UA = 'RabbitHole/2.0 (editorial discovery prototype' + (process.env.CONTACT_EMAIL ? '; ' + process.env.CONTACT_EMAIL : '') + ')';

const SKIP_SECTIONS = /^(see also|references|external links|further reading|notes|sources|bibliography|citations|footnotes|gallery|footnotes and references)$/i;
const BAD_IMAGE_TITLE = /logo|flag|\bmap\b|icon|diagram|coat of arms|signature|screenshot|\bscan\b|\bpage \d|cover|stamp|chart|graph|\.svg|\.gif|\.tif/i;
const GOOD_LICENSE = /^(cc[ -]?by|cc0|cc[ -]?zero|public domain|pd[ -]|attribution)/i;
const BAD_LICENSE = /(\bnc\b|non-?commercial|\bnd\b|no.?deriv)/i;
const PAGE_TEXT = 4;
const PAGE_IMAGES = 10;
const PAGE_LINKS = 4;

const cache = new Map(); // small in-memory cache per serverless instance
function remember(key, ttl, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = make();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return value;
}

async function api(base, params) {
  const url = base + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Error('Upstream HTTP ' + r.status);
  const d = await r.json();
  if (d.error) throw Error('Upstream ' + d.error.code);
  return d;
}

const stripHtml = s =>
  String(s || '')
    // Commons hides machine-readable Wikidata codes in invisible spans; drop them.
    .replace(/<(span|div)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/(label|title|desc) QS:[^,\s]+(,"[^"]*")?/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();

const seedFor = topic => seeds[String(topic).trim().toLowerCase()];

// Turn what the visitor typed into a real Wikipedia page title.
async function resolveTitle(input) {
  const seed = seedFor(input);
  const guess = seed?.wiki || input;
  const d = await api(WIKI, { action: 'query', titles: guess, redirects: '1', prop: 'info' });
  const page = d.query?.pages?.[0];
  if (page && !page.missing && !page.invalid) return page.title;
  const s = await api(WIKI, { action: 'query', list: 'search', srsearch: input, srlimit: '1', srnamespace: '0' });
  const hit = s.query?.search?.[0];
  if (!hit) throw Object.assign(Error('No article found for "' + input + '"'), { status: 404 });
  return hit.title;
}

// Full article text, cut into blocks: text, quote and fact.
async function getArticle(title) {
  return remember('article:' + title, 10 * 60 * 1000, async () => {
    const d = await api(WIKI, {
      action: 'query', prop: 'extracts|description', explaintext: '1', exsectionformat: 'wiki',
      redirects: '1', titles: title
    });
    const page = d.query.pages[0];
    const raw = page.extract || '';
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    const url = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_'));

    const blocks = [];
    let heading = '';
    let skip = false;
    let buffer = '';
    const flush = () => {
      if (buffer.trim().length > 60) blocks.push({ kind: 'text', heading, body: buffer.trim() });
      buffer = '';
      heading = '';
    };
    for (const line of lines) {
      const h = line.match(/^=+\s*(.+?)\s*=+$/);
      if (h) {
        flush();
        skip = SKIP_SECTIONS.test(h[1]);
        heading = skip ? '' : h[1];
        continue;
      }
      if (skip) continue;
      buffer += (buffer ? ' ' : '') + line;
      if (buffer.length > 520) { flush(); }
    }
    flush();
    // The first block belongs to the lead section and has no heading. Keep as is.

    const quotes = [];
    const facts = [];
    for (const b of blocks) {
      for (const m of b.body.matchAll(/[“"]([^”"]{50,240})[”"]/g)) {
        quotes.push({ kind: 'quote', text: m[1].trim(), context: b.heading || page.title });
      }
      for (const s of b.body.split(/(?<=[.!?])\s+/)) {
        const y = s.match(/^(?:(?:In|By|On|Since|During)\s+)?(?:[A-Z][a-z]+ (?:\d{1,2}, )?)?(1[0-9]{3}|20[0-2][0-9])\b/);
        if (y && s.length > 50 && s.length < 230) facts.push({ kind: 'fact', big: y[1], label: s });
      }
    }
    const textBlocks = blocks.map(b => ({ ...b, source: url }));
    return {
      title: page.title, description: page.description || '', url,
      text: textBlocks,
      quotes: quotes.slice(0, 12).map(q => ({ ...q, source: url })),
      facts: facts.slice(0, 16).map(f => ({ ...f, source: url })),
      plain: raw
    };
  });
}

// Links inside the article, ranked by how often the article text mentions them.
async function getLinks(title, plain) {
  return remember('links:' + title, 10 * 60 * 1000, async () => {
    const found = [];
    let cont = {};
    for (let i = 0; i < 3; i++) {
      const d = await api(WIKI, { action: 'query', prop: 'links', titles: title, redirects: '1', pllimit: '500', plnamespace: '0', ...cont });
      found.push(...(d.query.pages[0].links || []).map(l => l.title));
      if (!d.continue) break;
      cont = d.continue;
    }
    const lower = plain.toLowerCase();
    const scored = [...new Set(found)]
      .filter(t => !/^\d{1,4}$/.test(t) && !/^(List of|Index of|Outline of)/i.test(t) && !/disambiguation/i.test(t) && t !== title)
      .map(t => ({ t, n: lower.split(t.toLowerCase()).length - 1 }))
      .filter(x => x.n > 0)
      .sort((a, b) => b.n - a.n || a.t.localeCompare(b.t))
      .slice(0, 48)
      .map(x => x.t);
    return scored;
  });
}

// Short descriptions and thumbnails for the link cards.
async function describe(titles) {
  if (!titles.length) return [];
  const d = await api(WIKI, {
    action: 'query', prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: '480',
    redirects: '1', titles: titles.join('|')
  });
  const byTitle = new Map((d.query.pages || []).map(p => [p.title, p]));
  const redirects = new Map((d.query.redirects || []).map(r => [r.from, r.to]));
  return titles.map(t => {
    const p = byTitle.get(redirects.get(t) || t);
    return { title: t, blurb: p?.description || '', thumb: p?.thumbnail?.source || null };
  });
}

// One page of Commons search results, license-filtered.
async function getImages(query, offset) {
  return remember('img:' + query + ':' + offset, 30 * 60 * 1000, async () => {
    const d = await api(COMMONS, {
      action: 'query', generator: 'search', gsrsearch: query + ' filetype:bitmap', gsrnamespace: '6',
      gsrlimit: '20', gsroffset: String(offset), prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '720', iiextmetadatafilter: 'LicenseShortName|Artist|Credit|ObjectName'
    });
    const pages = (d.query?.pages || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
    const items = [];
    for (const p of pages) {
      const i = p.imageinfo?.[0];
      if (!i || !/^image\/(jpeg|png|webp)$/.test(i.mime) || i.width < 600 || i.height < 400) continue;
      if (BAD_IMAGE_TITLE.test(p.title)) continue;
      const meta = i.extmetadata || {};
      const license = stripHtml(meta.LicenseShortName?.value);
      if (!GOOD_LICENSE.test(license) || BAD_LICENSE.test(license)) continue;
      if (!/^https:\/\/upload\.wikimedia\.org\//.test(i.thumburl || '')) continue;
      items.push({
        kind: 'image',
        url: i.thumburl, w: i.thumbwidth, h: i.thumbheight,
        title: stripHtml(meta.ObjectName?.value) || p.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''),
        artist: stripHtml(meta.Artist?.value).slice(0, 120),
        license, source: i.descriptionurl
      });
    }
    return { items, next: d.continue?.gsroffset ?? null };
  });
}

// Deterministic shuffle so the same page always has the same order (cache friendly).
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = s => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
function weave(textish, images, extras, seed) {
  const r = rng(seed);
  const out = [];
  let ti = 0, ii = 0;
  while (ti < textish.length || ii < images.length) {
    const takeText = ti < textish.length && (ii >= images.length || r() < textish.length / (textish.length + images.length) + 0.1);
    if (takeText) out.push(textish[ti++]);
    else out.push(images[ii++]);
  }
  for (const e of extras) out.splice(Math.min(out.length, 2 + Math.floor(r() * 6)), 0, e);
  return out;
}

const encodeCursor = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function decodeCursor(c) {
  try {
    const o = JSON.parse(Buffer.from(c, 'base64url').toString());
    const n = v => (Number.isInteger(v) && v >= 0 && v < 100000 ? v : 0);
    return { p: n(o.p), t: n(o.t), q: n(o.q), o: n(o.o), l: n(o.l) };
  } catch { return { p: 0, t: 0, q: 0, o: 0, l: 0 }; }
}

// Every source is optional: if one is down or refuses us (Wikimedia answers
// "429 too many requests" to busy cloud servers), the page is built from the
// others instead of failing as a whole. Failures are logged and counted.
async function soft(label, work, fallback, failed) {
  try { return await work(); } catch (e) {
    console.warn('feed: ' + label + ' failed: ' + e.message);
    failed.push(label);
    return fallback;
  }
}

async function buildPage(input, cursorText) {
  const cur = cursorText ? decodeCursor(cursorText) : { p: 0, t: 0, q: 0, o: 0, l: 0 };
  const failed = [];
  const seed0 = seedFor(input);
  const title = await soft('title', () => remember('title:' + input.toLowerCase(), 60 * 60 * 1000, () => resolveTitle(input)), seed0?.wiki || input, failed);
  const seed = seed0 || seedFor(title);
  const article = await soft('article', () => getArticle(title),
    { title, description: '', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')), text: [], quotes: [], facts: [], plain: '' }, failed);

  // Text: quotes and facts are woven in between paragraphs.
  const textish = [];
  const pool = article.text;
  const slice = pool.slice(cur.t, cur.t + PAGE_TEXT);
  const quote = article.quotes[cur.p % Math.max(1, article.quotes.length)];
  const fact = article.facts[cur.p % Math.max(1, article.facts.length)];
  textish.push(...slice);
  if (quote && cur.p < article.quotes.length) textish.splice(1, 0, quote);
  if (fact && cur.p < article.facts.length) textish.splice(3, 0, fact);

  // Images: walk through the aesthetic's image queries, then the title itself.
  const queries = seed?.imageQueries?.length ? seed.imageQueries : [title, title + ' art', title + ' photograph'];
  let { q, o } = cur;
  const images = [];
  let guard = 0;
  while (images.length < PAGE_IMAGES && guard++ < queries.length * 2) {
    const res = await soft('images', () => getImages(queries[q % queries.length], o), { items: [], next: null }, failed);
    if (failed.includes('images')) break; // Commons refused: don't hammer it, try again on the next visit
    const seen = new Set(images.map(i => i.url));
    images.push(...res.items.filter(i => !seen.has(i.url)).slice(0, PAGE_IMAGES - images.length));
    if (res.next == null || !res.items.length) { q++; o = 0; } else { o = res.next; }
    if (q >= queries.length * 3) break;
  }

  // Related topics: four new rabbit holes per page.
  const links = article.plain ? await soft('links', () => getLinks(title, article.plain), [], failed) : [];
  const extras = [];
  if (links.length) {
    const start = (cur.l * PAGE_LINKS) % links.length;
    const picks = [];
    for (let i = 0; i < Math.min(PAGE_LINKS, links.length); i++) picks.push(links[(start + i) % links.length]);
    extras.push({ kind: 'links', heading: 'Fall further', links: await soft('describe', () => describe(picks), picks.map(t => ({ title: t, blurb: '', thumb: null })), failed) });
  }
  if (cur.p === 0 && seed?.media?.length) {
    extras.push({ kind: 'media', heading: 'Listen and watch', links: seed.media.map(m => ({ label: m.label, url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(m.q) })) });
  }

  const items = weave(textish, images, extras, hash(title) + cur.p * 101).map((it, i) => ({ id: `${slug(title)}-${cur.p}-${i}`, ...it }));
  const more = images.length > 0 || cur.t + PAGE_TEXT < pool.length || links.length > 0;
  const next = more && cur.p < 400 ? encodeCursor({ p: cur.p + 1, t: cur.t + PAGE_TEXT, q, o, l: cur.l + 1 }) : null;

  if (failed.length && !images.length && !textish.length) { // only hand-set cards left: say so instead of ending the feed
    throw Object.assign(Error('Sources are busy (' + [...new Set(failed)].join(', ') + '). Try again in a minute.'), { status: 503 });
  }
  return {
    topic: { title, display: seed?.display || title, description: article.description, url: article.url },
    items, next,
    partial: failed.length > 0 // some sources failed: cache briefly so the full page arrives soon
  };
}

const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
  const topic = req.query.topic;
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 120 || /[\x00-\x1f]/.test(topic)) {
    return res.status(400).json({ error: 'Invalid topic' });
  }
  const cursor = typeof req.query.cursor === 'string' && req.query.cursor.length < 400 ? req.query.cursor : '';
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
module.exports._test = { buildPage, getArticle, getImages, getLinks, stripHtml };
