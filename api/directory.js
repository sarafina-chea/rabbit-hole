// Interests offered in the welcome step, each made of real Aesthetics Wiki categories.
// (The wiki has no photography category, so that interest isn't offered.)
const GROUPS = {
  art_history: ['Art Movements', 'Art Styles', 'Historical'],
  fashion: ['Fashion'],
  architecture: ['Architectural Styles', 'Architecture'],
  music: ['Music Genres'],
  graphic_design: ['Design Aesthetics'],
  internet_culture: ['Internet Aesthetics'],
  interior_design: ['Interior design'],
  subcultures: ['Subcultures'],
  nature: ['Nature']
};
// Categories too broad or not about the aesthetic itself (colours, suffixes, upkeep).
const BROAD = /^(Red|Orange|Yellow|Green|Blue|Purple|Pink|Brown|Black|White|Gr[ae]y|Cream|Beige|Gold|Silver|Pastels|Neon|Needs work|Stubs?|.* Suffix|\d{4}s|\d+(st|nd|rd|th) Century|Fashion|Internet Aesthetics|Design Aesthetics|Subcultures)$/;
const safety = require('./_safety.js');

const UA = { 'User-Agent': 'RabbitHole/1.0 (editorial directory)' };
async function wiki(params) {
  const r = await fetch('https://aesthetics.fandom.com/api.php?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params }),
    { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Wiki HTTP ' + r.status);
  return r.json();
}
async function members(category, max = 1000) {
  const out = []; let cont;
  do {
    const d = await wiki({ action: 'query', list: 'categorymembers', cmtitle: 'Category:' + category, cmnamespace: '0', cmlimit: '500', ...(cont ? { cmcontinue: cont } : {}) });
    out.push(...(d.query?.categorymembers || []).map(m => m.title));
    cont = d.continue?.cmcontinue;
  } while (cont && out.length < max);
  return out;
}

// ?groups=1 -> { groups: { fashion: [titles], ... } }
async function groups() {
  const out = {};
  await Promise.all(Object.entries(GROUPS).map(async ([k, cats]) => {
    const lists = await Promise.all(cats.map(c => members(c).catch(() => [])));
    out[k] = [...new Set(lists.flat())].sort((a, b) => a.localeCompare(b));
  }));
  return { groups: out };
}

// ?near=A|B|C -> aesthetics sharing the most specific wiki categories with A, B or C.
async function near(titles) {
  const d = await wiki({ action: 'query', prop: 'categories', titles: titles.join('|'), clshow: '!hidden', cllimit: 'max', redirects: '1' });
  const byCat = new Map();
  for (const p of d.query?.pages || []) for (const c of p.categories || []) {
    const name = c.title.replace(/^Category:/, '');
    if (BROAD.test(name)) continue;
    if (!byCat.has(name)) byCat.set(name, []);
    byCat.get(name).push(p.title);
  }
  if (!byCat.size) return { near: [] };
  const info = await wiki({ action: 'query', prop: 'categoryinfo', titles: [...byCat.keys()].slice(0, 50).map(c => 'Category:' + c).join('|') });
  const sizes = new Map((info.query?.pages || []).map(p => [p.title.replace(/^Category:/, ''), p.categoryinfo?.pages || 0]));
  const picked = [...byCat.keys()].filter(c => (sizes.get(c) || 0) >= 2 && sizes.get(c) <= 250).sort((a, b) => sizes.get(a) - sizes.get(b)).slice(0, 12);
  const own = new Set((d.query?.pages || []).map(p => p.title));
  const score = new Map();
  await Promise.all(picked.map(async c => {
    for (const t of await members(c, 300).catch(() => [])) {
      if (own.has(t)) continue;
      const s = score.get(t) || { title: t, score: 0, via: byCat.get(c)[0] };
      s.score += 1 + 0.5 / Math.log2(2 + sizes.get(c));   // each shared category counts; small ones a little more
      score.set(t, s);
    }
  }));
  // Take turns between the starting aesthetics, so one with many small categories can't crowd out the rest.
  const lanes = new Map();
  for (const s of [...score.values()].sort((a, b) => b.score - a.score)) { if (!lanes.has(s.via)) lanes.set(s.via, []); lanes.get(s.via).push(s); }
  const out = [];
  while (out.length < 60 && [...lanes.values()].some(l => l.length)) for (const l of lanes.values()) if (l.length && out.length < 60) out.push(l.shift());
  return { near: out.map(({ title, via }) => ({ title, via })) };
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'GET required' });
  }

  // ?flags=1 -> the automatic safety list (for Studio). Names and reasons only.
  if (req.query?.flags) {
    res.setHeader('Cache-Control', 's-maxage=600');
    return res.json({ generated: safety.generated(), flags: safety.automatic() });
  }

  if (req.query?.groups || req.query?.near) {
    try {
      let out;
      const flags = await safety.flagged();
      const fine = t => safety.levelOf(flags, t) === 'ok';   // suggestions skip blocked and sensitive ones
      if (req.query.groups) {
        out = await groups();
        for (const k of Object.keys(out.groups)) out.groups[k] = out.groups[k].filter(fine);
      } else {
        const titles = String(req.query.near).split('|').map(t => t.trim()).filter(t => t && t.length <= 200 && !/[\u0000-\u001f]/.test(t)).slice(0, 20);
        if (!titles.length) return res.status(400).json({ error: 'No titles' });
        out = await near(titles);
        out.near = out.near.filter(n => fine(n.title));
      }
      res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
      return res.json(out);
    } catch (error) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ error: error.message });
    }
  }

  try {
    const params = new URLSearchParams({
      action: 'parse',
      page: 'List of Aesthetics',
      prop: 'links',
      format: 'json',
      formatversion: '2',
      redirects: '1'
    });

    const response = await fetch(
      'https://aesthetics.fandom.com/api.php?' + params,
      {
        headers: {
          'User-Agent': 'RabbitHole/1.0 (editorial directory)'
        },
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!response.ok) {
      throw new Error('Wiki HTTP ' + response.status);
    }

    const data = await response.json();

    if (!Array.isArray(data.parse?.links)) {
      throw new Error('Directory unavailable');
    }

    const excluded = new Set([
      'List of Aesthetics',
      'Main Page',
      'Aesthetics Wiki',
      'Master Archive'
    ]);

    const names = [...new Set(
      data.parse.links
        .filter(x =>
          x.ns === 0 &&
          x.exists !== false &&
          !excluded.has(x.title)
        )
        .map(x => x.title)
    )].sort((a, b) => a.localeCompare(b));

    // Blocked aesthetics are left out; sensitive ones are listed so pages can add a content note.
    const flags = await safety.flagged();
    const shown = names.filter(t => safety.levelOf(flags, t) !== 'blocked');
    const sensitive = shown.filter(t => safety.levelOf(flags, t) === 'sensitive');
    const blocked = [...flags].filter(([, v]) => v.level === 'blocked').map(([k]) => k);

    res.setHeader(
      'Cache-Control',
      's-maxage=600, stale-while-revalidate=86400'
    );

    return res.json({
      total: shown.length,
      names: shown,
      sensitive,
      blocked
    });

  } catch (error) {
    return res.status(502).json({
      error: error.message
    });
  }
};
