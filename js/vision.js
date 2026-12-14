/* Picture recognition in the browser (migration 0023; the server side is api/_vision.js).
 *
 * Only while Studio → Switches → picture recognition is on:
 *  - known(items): what's already known about feed pictures, read straight from the database
 *    (picture_insights: anyone can read it). For You uses it to leave out pictures Gemini found
 *    off-topic or unsafe for their aesthetic, and to favour ones that clearly show it.
 *  - ask(items): asks the server to look at pictures nobody has asked about yet (it looks at a
 *    few at a time, within the monthly cap). For You does this quietly in the background, so the
 *    next visitor gets the answer.
 *  - forViewer(item): the picture viewer waits for the answer and offers "Fall into" links to
 *    the things in the picture (e.g. Sonic the Hedgehog).
 * Pictures that aren't sealed feed cards are never sent. */
(() => {
  const ACC = () => window.RH_ACCOUNT;
  const mem = new Map();                         // "fp|hole" -> insight, or null for "asked, no answer"
  const keyOf = it => it.fp + '|' + it.hole;
  const usable = it => it && it.kind === 'image' && it.sig && it.fp && /^[a-z0-9-]{1,120}$/.test(it.hole || '');
  let onP = null, onAt = 0, asked = 0;
  const MAX_ASKS = 40;                            // per visit: the server also limits what it does

  async function cfg() { const c = await ACC()?.ready; return c?.enabled ? c : null; }
  async function on() {
    if (onP && Date.now() - onAt < 5 * 60e3) return onP;
    onAt = Date.now();
    return (onP = (async () => {
      const c = await cfg(); if (!c) return false;
      const r = await fetch(c.url + '/rest/v1/site_settings?select=value&key=eq.vision_enabled', { headers: { apikey: c.key, Authorization: 'Bearer ' + c.key } }).then(x => x.ok ? x.json() : []).catch(() => []);
      return r?.[0]?.value === true;
    })());
  }

  async function known(items) {
    const list = (items || []).filter(usable);
    if (!list.length || !(await on())) return mem;
    const need = [...new Set(list.filter(it => !mem.has(keyOf(it))).map(it => it.fp))];
    if (need.length) {
      const c = await cfg();
      for (let i = 0; i < need.length; i += 40) {
        const part = need.slice(i, i + 40);
        const q = '(' + part.map(f => '"' + String(f).replace(/["\\]/g, '') + '"').join(',') + ')';
        const rows = await fetch(c.url + '/rest/v1/picture_insights?select=fp,hole,subjects,fit,verdict&fp=in.' + encodeURIComponent(q), { headers: { apikey: c.key, Authorization: 'Bearer ' + c.key } })
          .then(x => x.ok ? x.json() : []).catch(() => []);
        for (const r of rows || []) mem.set(r.fp + '|' + r.hole, r);
      }
    }
    return mem;
  }

  async function ask(items, wait = false) {
    const list = (items || []).filter(usable).filter(it => !mem.has(keyOf(it))).slice(0, 3);
    if (!list.length || asked >= MAX_ASKS || !(await on())) return mem;
    asked += list.length;
    const s = ACC()?.session;
    const run = fetch('/api/rh?action=see', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}) }, body: JSON.stringify({ items: list }) })
      .then(r => r.ok ? r.json() : {}).then(j => {
        for (const r of j.insights || []) mem.set(r.fp + '|' + r.hole, r);
        // Only a real "nothing to say" is remembered; a paused or switched-off answer may change later.
        if (!j.off && !j.paused) for (const it of list) if (!mem.has(keyOf(it))) mem.set(keyOf(it), null);
        // Switched off, or this month's money is used up: stop asking for the rest of this visit.
        // New pictures are then shown the old way, without a check.
        if (j.off || j.paused === 'month') asked = MAX_ASKS;
        return mem;
      }).catch(() => mem);
    return wait ? run : mem;
  }

  const get = it => (usable(it) ? mem.get(keyOf(it)) : null) || null;
  // For You: leave a picture out when Gemini found it off-topic or unsafe for its aesthetic.
  const hidden = it => { const r = get(it); return !!r && (r.verdict === 'off' || r.verdict === 'unsafe'); };
  const good = it => { const r = get(it); return !!r && r.verdict === 'good' && r.fit >= 70; };

  async function forViewer(it) {
    if (!usable(it) || !(await on())) return null;
    await known([it]);
    if (!mem.has(keyOf(it))) await ask([it], true);
    return get(it);
  }

  window.RH_VISION = { on, known, ask, get, hidden, good, forViewer };
})();
