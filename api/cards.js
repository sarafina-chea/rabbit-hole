// /api/cards?page=1            -> 24 title cards, A to Z
// /api/cards?page=2&letter=G   -> only aesthetics starting with G ("#" = digits and symbols)
// /api/cards?q=core            -> only names containing "core"
// /api/cards?titles=City%20Pop|Rococo -> exactly these (for the lobby's featured row)
//
// Each card: title, picture (the wiki page's lead image), decade, a few key motifs
// and a one-line description. One request to the Aesthetics Wiki fetches up to
// 50 pages at once, and Vercel caches each answer for a day, so browsing all
// 1,100+ aesthetics stays fast and cheap.

const safety = require('./_safety.js');
const { profileFromWiki, api, remember, uniq, FANDOM, WIKI_IMAGES } = require('./feed.js').lib;

const PER = 24;
const SKIP = new Set(['List of Aesthetics', 'Main Page', 'Aesthetics Wiki', 'Master Archive']);
const fold = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Every aesthetic in the wiki's "List of Aesthetics", sorted A to Z.
function directory() {
  return remember('directory', 6 * 60 * 60 * 1000, async () => {
    const d = await api(FANDOM, { action: 'parse', page: 'List of Aesthetics', prop: 'links', redirects: '1' });
    const links = d.parse?.links;
    if (!Array.isArray(links)) throw Error('Directory unavailable');
    return uniq(links.filter(x => x.ns === 0 && x.exists !== false && !SKIP.has(x.title)).map(x => x.title))
      .sort((a, b) => fold(a).localeCompare(fold(b)));
  });
}

const firstLetter = t => { const c = fold(t).charAt(0); return c >= 'a' && c <= 'z' ? c.toUpperCase() : '#'; };

// Build cards for up to 50 titles with one wiki request.
async function cardsFor(titles) {
  return remember('cards:' + titles.join('|'), 24 * 60 * 60 * 1000, async () => {
    const d = await api(FANDOM, {
      action: 'query', prop: 'pageimages|revisions', rvprop: 'content', rvslots: 'main',
      piprop: 'thumbnail', pithumbsize: '600', redirects: '1', titles: titles.join('|')
    });
    const pages = new Map((d.query?.pages || []).map(p => [p.title, p]));
    const hop = new Map([...(d.query?.normalized || []), ...(d.query?.redirects || [])].map(r => [r.from, r.to]));
    return titles.map(title => {
      let t = title;
      for (let i = 0; i < 3 && hop.has(t); i++) t = hop.get(t);
      const pg = pages.get(t);
      const w = pg?.revisions?.[0]?.slots?.main?.content || '';
      if (!pg || pg.missing || !w) return { title, image: null, decade: '', motifs: [], blurb: '' };
      let prof = null;
      try { prof = profileFromWiki(pg.title, w); } catch {}
      const image = WIKI_IMAGES && /^https:\/\/static\.wikia\.nocookie\.net\//.test(pg.thumbnail?.source || '') ? pg.thumbnail.source : null;
      return {
        title,
        image, w: pg.thumbnail?.width || null, h: pg.thumbnail?.height || null,
        decade: (prof?.decade || '').replace(/\s*[(,;].*$/, '').slice(0, 40),
        motifs: (prof?.motifs || []).filter(m => m.length < 32).slice(0, 4),
        blurb: (prof?.description || '').slice(0, 180),
        source: 'https://aesthetics.fandom.com/wiki/' + encodeURIComponent(pg.title.replace(/ /g, '_'))
      };
    });
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
  try {
    // Blocked aesthetics never get a card; sensitive ones are marked so the page can add a content note.
    const flags = await safety.flagged();
    const all = (await directory()).filter(t => safety.levelOf(flags, t) !== 'blocked');
    const one = v => (typeof v === 'string' ? v.slice(0, 2000) : '');
    let list = all, filter = {};
    if (one(req.query.titles)) {
      list = uniq(one(req.query.titles).split('|').map(s => s.trim()).filter(s => s && s.length < 120 && !/[\x00-\x1f]/.test(s) && safety.levelOf(flags, s) !== 'blocked')).slice(0, 48);
      filter.titles = true;
    } else if (/^[A-Z#]$/.test(one(req.query.letter))) {
      filter.letter = req.query.letter;
      list = all.filter(t => firstLetter(t) === filter.letter);
    } else if (one(req.query.q).trim()) {
      filter.q = one(req.query.q).trim().slice(0, 60);
      const q = fold(filter.q);
      list = all.filter(t => fold(t).includes(q));
    }
    const pages = Math.max(1, Math.ceil(list.length / PER));
    const page = filter.titles ? 1 : Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
    const slice = filter.titles ? list : list.slice((page - 1) * PER, page * PER);
    const cards = [];
    for (let i = 0; i < slice.length; i += 50) cards.push(...await cardsFor(slice.slice(i, i + 50)));
    for (const c of cards) if (safety.levelOf(flags, c.title) === 'sensitive') { c.sensitive = flags.get(c.title.toLowerCase())?.reason || 'sensitive'; c.image = null; }

    // How many aesthetics start with each letter, for the A to Z bar.
    const letters = {};
    for (const t of all) { const l = firstLetter(t); letters[l] = (letters[l] || 0) + 1; }

    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
    return res.status(200).json({ total: list.length, all: all.length, page, pages, per: PER, filter, letters, cards });
  } catch (e) {
    console.error('cards:', e.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: e.message });
  }
};
module.exports._test = { directory, cardsFor, firstLetter };
