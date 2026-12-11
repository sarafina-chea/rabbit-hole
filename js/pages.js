/* Rabbit Hole: richer aesthetic pages (#t-<aesthetic>).
 *
 * Adds to the live feed that app.js draws:
 *   - the founder's corrections from Studio: introduction, decade, facts marked
 *     "Documented" (with a source) or "Interpretation", hand-picked related aesthetics;
 *   - saved finds linked to this aesthetic: featured ones first, the rest mixed into
 *     later pages, each labelled with how it relates (historical origin, modern take...);
 *   - pictures the founder hid are left out;
 *   - filter buttons (pictures, music and video, words, saved finds, by relationship);
 *   - for admins: Feature and Hide buttons on each card.
 * Everything comes from /api/rh?action=page (migration 0006). Without accounts set up,
 * the page simply stays as the live feed. */
(() => {
  'use strict';
  const APP = () => window.RH_APP, ACC = () => window.RH_ACCOUNT, LIB = () => window.RH_LIBRARY;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const REL = {
    historical_origin: 'Historical origin', cultural_context: 'Cultural context', influence: 'Influence',
    modern_interpretation: 'Modern take', personal_expression: 'Personal expression', adjacent_reference: 'Nearby reference'
  };
  // A picture's address without its size, so the same picture matches at any size.
  const bare = u => String(u || '').replace(/\/\d+px-/, '/');

  let P = { token: -1, slug: '', title: '', hidden: new Set(), queue: [], page: null };

  function allow(it) {
    if (it.fp && P.goneFps?.has(it.fp)) return false;           // taken down after a report
    if (!P.hidden.size) return true;
    return !(it.kind === 'image' && P.hidden.has(bare(it.url)));
  }

  // A stored discovery drawn like a feed card, labelled as a saved find.
  function cardOf(d) {
    const c = LIB()?.asCard ? LIB().asCard(d) : { ...(d.data || {}), id: 'd-' + d.id, _discId: d.id };
    c.id = 'pd-' + d.id; c._discId = d.id; c._stored = true; c._rel = d.relationship; c._featured = d.featured;
    return c;
  }
  function label(el) {
    const it = el._item;
    if (!it || el._labelled) return;
    el._labelled = true;
    if (it._stored) {
      el.classList.add('stored');
      if (it._rel) el.dataset.rel = it._rel;
      const b = document.createElement('p'); b.className = 'pbadge';
      b.textContent = (it._featured ? '★ Featured' : 'Saved find') + (REL[it._rel] ? ' · ' + REL[it._rel] : '');
      el.prepend(b);
    }
    if (isAdmin() && ['image', 'music', 'video', 'text', 'quote', 'fact'].includes(it.kind) && !it.lead) {
      const t = document.createElement('div'); t.className = 'adm';
      const canFeature = it._stored || it.sig;
      t.innerHTML = `${canFeature ? `<button type="button" data-op="${it._featured ? 'unfeature' : 'feature'}">${it._featured ? 'Unfeature' : '★ Feature'}</button>` : ''}${it._stored || it.kind === 'image' ? '<button type="button" data-op="hide">Hide here</button>' : ''}`;
      if (t.children.length) el.appendChild(t);
    }
  }
  const labelAll = () => APP()?.feedNodes().forEach(label);
  const isAdmin = () => ACC()?.role?.role === 'admin' && !!ACC()?.session;

  async function curate(el, op) {
    const it = el._item, s = ACC()?.session;
    if (!s) return;
    let body;
    if (op === 'hide') body = it._stored ? { op: 'hide-saved', discovery_id: it._discId } : { op: 'hide-media', url: bare(it.url), title: P.title };
    else body = it._stored ? { op, discovery_id: it._discId } : { op, item: it };
    body.hole = P.slug;
    const btns = el.querySelectorAll('.adm button'); btns.forEach(b => b.disabled = true);
    try {
      const r = await fetch('/api/rh?action=curate', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not change it');
      if (op === 'hide') {
        if (!it._stored) P.hidden.add(bare(it.url));
        APP().removeFromFeed(el);
        LIB()?.toast?.('Hidden from this page. Undo in Studio → Pages.');
      } else {
        const featured = op === 'feature';
        // Show it as a saved find straight away (featured ones move to the top).
        const next = { ...it, ...(['video', 'embed'].includes(it.kind) ? { mediaId: it.mediaId || it.id } : {}), id: 'pd-' + j.id, _stored: true, _discId: j.id, _featured: featured };
        APP().removeFromFeed(el);
        // The same find may already be on the page as a saved find: replace it.
        for (const n of APP().feedNodes().filter(n => n._id === next.id)) APP().removeFromFeed(n);
        P.queue = P.queue.filter(c => c.id !== next.id);
        const [nel] = APP().addToFeed([next], { top: featured, token: P.token });
        if (nel) label(nel);
        LIB()?.toast?.(featured ? 'Featured: it now opens this page and appears in Discover.' : 'No longer featured.');
      }
    } catch (e) {
      LIB()?.toast?.(e.message);
      btns.forEach(b => b.disabled = false);
    }
  }

  function filters(world, items) {
    const rels = [...new Set(items.map(d => d.relationship).filter(r => REL[r]))];
    const bar = document.createElement('div');
    bar.className = 'dfilter pfilter wrap'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Show');
    const kinds = [['', 'Everything'], ['image', 'Pictures'], ['media', 'Music and video'], ['words', 'Words and history']];
    if (items.length) kinds.push(['stored', 'Saved finds']);
    bar.innerHTML = `<span>Show:</span>${kinds.map(([k, l]) => `<button type="button" data-only="${k}" aria-pressed="${k === '' ? 'true' : 'false'}">${l}</button>`).join('')}${rels.length > 1 ? `<label class="prel">How it relates <select><option value="">Any</option>${rels.map(r => `<option value="${r}">${REL[r]}</option>`).join('')}</select></label>` : ''}`;
    const feed = $('#feed');
    bar.querySelectorAll('button').forEach(b => b.onclick = () => {
      bar.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      feed.dataset.only = b.dataset.only;
    });
    const sel = bar.querySelector('select');
    if (sel) sel.onchange = () => { feed.dataset.rel = sel.value; };
    world.querySelector('header.hero')?.parentElement?.after(bar);
  }

  function hero(world, page, topic) {
    const h = world.querySelector('header.hero'); if (!h) return;
    const inner = h.querySelector('.frame') || h;
    if (page.intro) {
      const p = document.createElement('p'); p.className = 'pintro';
      const src = page.intro_source && APP().safeUrl(page.intro_source);
      p.innerHTML = `${esc(page.intro)} <span class="fk ${page.intro_kind === 'documented' ? 'doc' : 'int'}">${page.intro_kind === 'documented' ? 'Documented' : 'Interpretation'}</span>${src ? ` <a class="fsrc" href="${esc(src)}" target="_blank" rel="noopener noreferrer">source</a>` : ''}`;
      const old = inner.querySelector('h1 + p:not(.why)');
      if (old) old.replaceWith(p); else inner.querySelector('h1')?.after(p);
    }
    if (page.decade) {
      const k = inner.querySelector('.kicker');
      if (k) k.textContent = (topic.decade ? k.textContent.replace(' · ' + topic.decade, '') : k.textContent) + ' · ' + page.decade;
    }
  }

  async function open(world, topic, slug, token) {
    P = { token, slug, title: topic.display || topic.title, hidden: new Set(), goneFps: new Set(), queue: [], page: null };
    if (isAdmin()) {
      const a = document.createElement('a'); a.className = 'pedit'; a.href = '/studio.html#pages/' + slug; a.textContent = 'Edit this page in Studio';
      world.querySelector('header.hero')?.appendChild(a);
    }
    ACC()?.ready?.then(cfg => {
      if (!cfg?.enabled || token !== APP().token()) return;
      const c = document.createElement('a'); c.className = 'pcontrib'; c.href = '#contribute/' + slug; c.textContent = '+ Contribute to this aesthetic';
      const e = document.createElement('a'); e.className = 'psuggest'; e.href = '#suggest/' + slug; e.textContent = 'Suggest an edit';
      world.querySelector('header.hero')?.append(c, e);
      window.RH_PEOPLE?.featured(world.querySelector('header.hero'), slug);
      window.RH_ARCHIVES?.forAesthetic(world.querySelector('header.hero'), slug);
      window.RH_CONNECTIONS?.heroLinks(world.querySelector('header.hero'), slug);
    });
    let data = null;
    try { const r = await fetch('/api/rh?action=page&slug=' + encodeURIComponent(slug)); if (r.ok) data = await r.json(); } catch {}
    if (token !== APP().token()) return;
    const page = data?.page || null, items = data?.items || [];
    P.page = page;
    P.hidden = new Set([...(page?.hidden_media || []), ...(data?.removed?.media || [])].map(bare));
    P.goneFps = new Set(data?.removed?.fps || []);
    // Take out anything already drawn that the founder hid.
    for (const el of [...APP().feedNodes()]) if (!allow(el._item)) APP().removeFromFeed(el);
    if (page) hero(world, page, topic);
    filters(world, items);

    const top = [];
    if (page?.facts?.length) top.push({ id: 'pnotes-' + slug, kind: 'notes', facts: page.facts, credits: data?.credits || [] });
    // Aesthetic DNA and connections to other aesthetics (migration 0015).
    if (page?.dna?.length) top.push({ id: 'pdna-' + slug, kind: 'dna', dna: page.dna });
    const conn = window.RH_CONNECTIONS?.card(slug, data?.connections);
    if (conn) top.push(conn);
    if (page?.related?.length) top.push({ id: 'prel-' + slug, kind: 'links', heading: 'Related aesthetics', style: 'related', links: page.related.map(t => ({ title: t, blurb: 'chosen by Rabbit Hole' })) });
    const cards = items.map(cardOf);
    top.push(...cards.filter(c => c._featured));
    P.queue = cards.filter(c => !c._featured);
    // Featured finds go first; the founder's notes right after the opening card.
    APP().addToFeed(top, { top: true, token });
    onPage(token);
  }

  // After each page of the live feed: mix in two more saved finds, and label new cards.
  function onPage(token) {
    if (token !== P.token) return;
    if (P.queue.length) APP().addToFeed(P.queue.splice(0, 2), { token });
    labelAll();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('#feed .adm button'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    curate(b.closest('.card'), b.dataset.op);
  }, true);

  window.RH_PAGES = { open, onPage, allow };
})();
