// Runs the safety rules (api/_safety.js) over every aesthetic in the directory and writes
// api/data/safety.json, so the result can be read and corrected before it goes live.
//   node scripts/safety-audit.js            (needs internet access to aesthetics.fandom.com)
const fs = require('fs'), path = require('path');
const { classify } = require('../api/_safety.js');
const { lib } = require('../api/feed.js');
const API = 'https://aesthetics.fandom.com/api.php';
const UA = { 'User-Agent': 'RabbitHole/1.0 (safety audit)' };
const get = async params => {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(API + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params }), { headers: UA });
    if (r.ok) return r.json();
    await new Promise(ok => setTimeout(ok, 2000 * (i + 1)));
  }
  throw Error('wiki unavailable');
};
(async () => {
  const d = await get({ action: 'parse', page: 'List of Aesthetics', prop: 'links', redirects: '1' });
  const names = [...new Set(d.parse.links.filter(x => x.ns === 0 && x.exists !== false).map(x => x.title))].sort();
  const entries = {}, counts = { ok: 0, sensitive: 0, blocked: 0 };
  for (let i = 0; i < names.length; i += 40) {
    const batch = names.slice(i, i + 40);
    const q = await get({ action: 'query', prop: 'revisions|categories', rvprop: 'content', rvslots: 'main', cllimit: 'max', clshow: '!hidden', redirects: '1', titles: batch.join('|') });
    const back = new Map(); for (const r of q.query.redirects || []) back.set(r.to, r.from);
    for (const pg of q.query.pages || []) {
      const w = pg.revisions?.[0]?.slots?.main?.content || '';
      let lead = '';
      try { const p = lib.profileFromWiki(pg.title, w); lead = p.text.slice(0, 2).map(t => t.body).join(' '); } catch {}
      const cats = (pg.categories || []).map(c => c.title.replace(/^Category:/, ''));
      const v = classify(pg.title, lead, cats);
      counts[v.level]++;
      if (v.level !== 'ok') {
        entries[pg.title] = { level: v.level, reason: v.reason, because: v.match };
        if (back.has(pg.title)) entries[back.get(pg.title)] = entries[pg.title];
      }
    }
    process.stdout.write('.');
  }
  const out = { generated: new Date().toISOString().slice(0, 10), checked: names.length, counts, entries };
  fs.writeFileSync(path.join(__dirname, '../api/data/safety.json'), JSON.stringify(out, null, 1) + '\n');
  console.log('\n', counts);
})();
