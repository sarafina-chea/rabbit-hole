/* Rabbit Hole: For You, version 2 (Living Culture brief v2.1, gate A1). Behind a switch.
 *
 *   Switch on:   add ?foryou=v2 to the address once (it's remembered in this browser).
 *   Switch off:  ?foryou=old
 *
 * While it's on, the home page and #discover open this feed instead of the old ones. Every other
 * page, and the old feed itself, is unchanged. No database changes.
 *
 * What it does differently from the old For You (js/discover.js):
 *   - Entry rules: only things that make sense to a newcomer. No standalone dates, no paragraph
 *     fragments, no file-name titles, no pictures with unclear rights (Aesthetics Wiki uploads stay
 *     on aesthetic pages but don't go into this feed), nothing without a source and a destination.
 *   - Card types built from real content only: pictures, rabbit hole invitations (name + first
 *     sentence of its description, credited), mini discoveries (one self-contained sourced passage
 *     of 25-60 words that names its subject), connections ("listed as related on the Aesthetics
 *     Wiki": never a claim of influence), songs, and editor's picks when there are any. Essays and
 *     questions don't exist yet, so their share goes to the others. Nothing is invented.
 *   - Mixing: at most 2 items per aesthetic in any 10, never two in a row when there's an
 *     alternative, at most one text card in the first four.
 *   - A stable order for the visit (seeded, never reshuffled), "already seen" remembered for 7 days
 *     in this browser only, exact scroll position when you come back, a stopping point every 40.
 *   - "Why this?", More like this, Less like this, Hide and Report in a small menu on each card.
 *     More/less only last for this visit; Hide is kept (on your account if signed in).
 *
 * It reuses Discover's lanes and weights (Studio → Switches), saves (js/library.js) and reports
 * (js/reports.js). The pictures and text come from /api/feed, as on aesthetic pages. */
(() => {
  'use strict';
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} return null; };
  const ON = (() => {
    // Works before or after the # ("/?foryou=v2#discover" or "/#discover?foryou=v2").
    let q = new URLSearchParams(location.search).get('foryou');
    const h = location.hash.match(/[?&]foryou=(v2|old)\b/);
    if (h) { q = h[1]; history.replaceState(null, '', location.pathname + location.search + location.hash.replace(/[?&]foryou=(v2|old)\b/, '')); }
    if (q === 'v2') store('rh-foryou', 'v2');
    if (q === 'old') store('rh-foryou', null);
    return store('rh-foryou') === 'v2';
  })();
  window.RH_FORYOU = { on: ON };
  if (!ON) return;

  const $ = s => document.querySelector(s);
  const APP = () => window.RH_APP, ACC = () => window.RH_ACCOUNT, DISC = () => window.RH_DISCOVER;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => APP().slug(s);
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const hole = (title, inner, cls = '') => `<a class="${cls}" href="#t-${slug(title)}" data-title="${esc(title)}">${inner}</a>`;

  // ---------- a stable random order for this visit ----------
  const seedOf = () => { let s = Number(sessionStorage.getItem('rh-fy-seed')); if (!s) { s = (Math.random() * 2 ** 31) | 0 || 1; sessionStorage.setItem('rh-fy-seed', s); } return s; };
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // ---------- "already seen", 7 days, this browser only ----------
  const WEEK = 7 * 864e5;
  const seen = (() => { try { const o = JSON.parse(store('rh-fy-seen') || '{}'), now = Date.now(); for (const k in o) if (now - o[k] > WEEK) delete o[k]; return o; } catch { return {}; } })();
  let seenDirty = 0;
  const markSeen = k => { seen[k] = Date.now(); if (!seenDirty++) setTimeout(() => { seenDirty = 0; const keys = Object.keys(seen); if (keys.length > 3000) keys.sort((a, b) => seen[a] - seen[b]).slice(0, keys.length - 3000).forEach(x => delete seen[x]); store('rh-fy-seen', JSON.stringify(seen)); }, 1000); };
  // Hides by visitors who aren't signed in stay in this browser.
  const localHidden = new Set((() => { try { return JSON.parse(store('rh-fy-hidden') || '[]'); } catch { return []; } })());

  // ---------- state for this visit (kept while you look at other pages, for the back button) ----------
  let F = null;
  const fresh = () => ({
    seed: seedOf(), r: null, pool: [], shown: [], cursors: new Map(), invited: new Set(), boost: new Set(), less: new Set(),
    fetched: 0, picksTried: 0, ended: false, scrollY: 0, filter: '', chapter: 0
  });

  // ---------- entry rules ----------
  const RIGHTS_UNCLEAR = /unclear|unknown/i;
  const okImage = it => it.kind === 'image' && !it.wiki && it.url && it.source && it.license && !RIGHTS_UNCLEAR.test(it.license) && APP().safeUrl(it.url, APP().IMG_HOSTS);
  const clean = s => String(s || '').replace(/\[\d+\]|\[citation needed\]/gi, '').replace(/\s+/g, ' ').trim();
  // Abbreviations ("c. 1900", "e.g.", "St.") aren't the end of a sentence.
  const ABBR = /\b(c|ca|cf|e\.g|i\.e|etc|vs|st|mr|mrs|ms|dr|jr|sr|no|vol|approx|fig|incl|esp|u\.s|u\.k)\.(?=\s|$)/gi;
  const sentences = s => clean(s).replace(ABBR, m => m.replace(/\./g, '\u2024')).match(/[^.!?]+(?:[.!?]+["'’”)]*|$)/g)
    ?.map(x => x.trim().replace(/\u2024/g, '.')).filter(x => x && (x.match(/\(/g) || []).length === (x.match(/\)/g) || []).length) || [];
  const words = s => (s.match(/\S+/g) || []).length;
  // A passage that starts mid-thought can't stand alone.
  const DANGLING = /^(it|its|this|that|these|those|they|their|them|he|she|his|her|also|however|but|and|or|so|thus|then|here|there|such|another|other|both|which|as a result|in addition|additionally|furthermore|moreover|meanwhile|instead|still|yet)\b/i;
  function firstSentence(text) {
    const s = sentences(text)[0] || '';
    return words(s) >= 6 && words(s) <= 45 && !DANGLING.test(s) ? s : '';
  }
  // One to three whole sentences, 25-60 words, naming the aesthetic, not starting mid-thought.
  function miniFrom(text, name) {
    const ss = sentences(text), key = norm(name).replace(/\s*core$/, '');
    for (let i = 0; i < ss.length; i++) {
      if (DANGLING.test(ss[i])) continue;
      let out = '';
      for (let j = i; j < Math.min(ss.length, i + 3); j++) {
        out = out ? out + ' ' + ss[j] : ss[j];
        const n = words(out);
        if (n > 60) break;
        if (n >= 25 && key.length >= 3 && norm(out).includes(key) && /[.!?]["'’”)]*$/.test(out)) return out;
      }
    }
    return '';
  }

  // ---------- the feed item adapter: one aesthetic's feed page -> eligible cards ----------
  function adapt(page, pick) {
    const t = page.topic || {}, name = t.display || t.title || pick.title, items = page.items || [];
    const base = { aesthetic: name, why: pick.why, lane: pick.lane };
    const fromWiki = t.source === 'aesthetics-wiki';
    const textCredit = { source: t.url, credit: fromWiki ? 'Aesthetics Wiki, CC BY-SA 3.0' : 'Wikipedia, CC BY-SA 4.0' };
    const out = [];
    const pics = items.filter(okImage);
    for (const it of pics) out.push({ ...base, fmt: 'visual', key: 'i:' + (it.url || it.id), it });
    for (const it of items) if (it.kind === 'music' && it.preview && it.title && it.artist) out.push({ ...base, fmt: 'music', key: 'm:' + it.preview, it });
    // One invitation per aesthetic per visit. Its first sentence is its own description, credited.
    const lead = items.find(i => i.kind === 'text' && i.lead);
    const desc = firstSentence(t.description && words(t.description) >= 6 ? t.description : lead?.body);
    if (desc && !F.invited.has(slug(name))) out.push({ ...base, fmt: 'invite', key: 'inv:' + slug(name), desc, decade: t.decade || '', cover: pics.find(p => (p.w || 4) >= (p.h || 3)) || pics[0] || null, ...textCredit });
    for (const it of items) {
      if (it.kind !== 'text' || it.lead) continue;
      const m = miniFrom(it.body, name);
      if (m) out.push({ ...base, fmt: 'mini', key: 'mi:' + slug(name) + ':' + norm(m).slice(0, 40), text: m, heading: it.heading || '', source: it.source || t.url, credit: it.credit || textCredit.credit });
    }
    const rel = items.find(i => i.kind === 'links' && i.style === 'aesthetics');
    for (const l of (rel?.links || []).slice(0, 2)) {
      if (!l.title || APP().flagOf(l.title) !== 'ok' || hiddenTitle(l.title)) continue;
      out.push({ ...base, fmt: 'connect', key: 'c:' + [slug(name), slug(l.title)].sort().join('|'), other: l.title, ...textCredit, fromWiki });
    }
    const r = F.r;
    for (const c of out) c.rank = r() + (F.boost.has(slug(name)) ? 0.6 : 0) + (c.lane === 'interests' ? 0.15 : 0);
    return out;
  }

  // ---------- choosing which aesthetics to fetch (Discover's lanes and Studio weights) ----------
  const hiddenTitle = t => localHidden.has(slug(t)) || [...(DISC().marks().marks.values())].some(m => m.kind === 'hide' && m.aesthetic === slug(t));
  async function nextPicks(n) {
    const L = await DISC().lanes('foryou'), w = await DISC().weights();
    const used = new Set(F.shown.map(c => slug(c.aesthetic)).concat(F.pool.map(c => slug(c.aesthetic))));
    const live = Object.entries(L).filter(([k, v]) => v && v.list.length && k !== 'editorial');
    if (!live.length) return [];
    const total = live.reduce((s, [k]) => s + (Number(w[k]) || 0), 0) || 1;
    const picks = [], r = F.r;
    for (let i = 0; i < n * 6 && picks.length < n; i++) {
      // Things you asked for more of this visit come first.
      const boosted = [...F.boost].find(s => !picks.some(p => slug(p.title) === s) && F.cursors.get(s) !== false);
      let t, lane;
      if (boosted && r() < 0.5) { t = F.shown.concat(F.pool).find(c => slug(c.aesthetic) === boosted)?.aesthetic; lane = ['more', { why: () => 'you asked for more like this' }]; }
      if (!t) {
        let x = r() * total; lane = live[0];
        for (const y of live) { x -= Number(w[y[0]]) || 0; if (x <= 0) { lane = y; break; } }
        t = lane[1].list[Math.floor(r() * lane[1].list.length)];
      }
      if (!t || F.less.has(slug(t)) || hiddenTitle(t) || picks.some(p => p.title === t) || F.cursors.get(slug(t)) === false) continue;
      if (used.has(slug(t)) && lane[0] !== 'more' && r() < 0.7) continue;   // mostly new aesthetics, sometimes more of one
      picks.push({ title: t, why: lane[1].why(t), lane: lane[0] });
    }
    return picks;
  }
  async function fetchMore() {
    const picks = await nextPicks(F.fetched ? 7 : 10);
    F.picksTried += picks.length;
    // Each aesthetic's cards join the pool as soon as they arrive. This returns once the first few
    // are in (or all, if fewer), so a slow one doesn't hold up the screen; the rest keep arriving.
    F.fetched++;
    let done = 0, added = 0;
    const enough = Math.min(4, picks.length);
    return new Promise(resolve => {
      if (!picks.length) return resolve(0);
      const finish = () => { if (++done === enough) resolve(added); else if (done === picks.length) resolve(added); };
      for (const p of picks) {
        APP().liveFeed(p.title, F.cursors.get(slug(p.title)) || null).then(page => {
          F.cursors.set(slug(p.title), page.next || false);
          if (page.topic?.sensitive) return;        // sensitive aesthetics open only on their own page, with their note
          const have = new Set(F.shown.map(c => c.key).concat(F.pool.map(c => c.key)));
          for (const c of adapt(page, p)) if (!have.has(c.key)) { have.add(c.key); F.pool.push(c); added++; }
        }).catch(() => F.cursors.set(slug(p.title), false)).finally(finish);
      }
    });
  }
  let editorialLoaded = false;
  async function addEditorial() {
    if (editorialLoaded) return; editorialLoaded = true;
    const list = await DISC().editorial().catch(() => []);
    for (const d of list) {
      const it = window.RH_LIBRARY?.asCard?.(d);
      if (!it || (it.kind === 'image' && !okImage({ ...it, wiki: false })) ) continue;
      F.pool.push({ fmt: 'editorial', key: 'e:' + d.id, it, aesthetic: d.aesthetic_title || d.aesthetic || 'Rabbit Hole', why: 'picked by Rabbit Hole’s editors', rank: 2 + F.r() });
    }
  }

  // ---------- the order of one page of 20 ----------
  // Soft targets per 20 (brief §11.2, with essays' share given to others until real essays exist):
  // 12 pictures or songs, 4 invitations or connections, 3 mini discoveries, 1 editor's pick.
  const PLAN = ['V', 'V', 'I', 'V', 'V', 'M', 'V', 'C', 'V', 'V', 'I', 'V', 'M', 'V', 'V', 'E', 'V', 'C', 'V', 'M'];
  const WANT = { V: ['visual', 'music'], I: ['invite', 'connect'], C: ['connect', 'invite'], M: ['mini'], E: ['editorial'] };
  const FALLBACK = ['visual', 'invite', 'connect', 'music', 'mini', 'editorial'];
  const TEXTY = new Set(['mini', 'connect']);
  function choose(slot, recent, total, strict) {
    const last = recent[recent.length - 1];
    const window10 = recent.slice(-9).map(c => slug(c.aesthetic));
    const count = a => window10.filter(x => x === a).length;
    const firstFour = total < 4 ? recent.filter(c => TEXTY.has(c.fmt) || (c.fmt === 'invite' && !c.cover)).length : 0;
    const fits = (c, level) => {
      const a = slug(c.aesthetic);
      if (F.less.has(a) || hiddenTitle(c.aesthetic)) return false;
      if (c.fmt === 'invite' && F.invited.has(a)) return false;
      if (total < 4 && firstFour >= 1 && (TEXTY.has(c.fmt) || (c.fmt === 'invite' && !c.cover))) return false;
      // Relaxed one at a time, and only when nothing else fits: first the 2-in-10 cap, then
      // "seen in the last 7 days", and last of all "never twice in a row".
      if (level < 2 && seen[c.key]) return false;
      if (level < 1 && count(a) >= 2) return false;
      if (level < 1 && c.fmt === 'music' && recent.slice(-9).filter(x => x.fmt === 'music').length >= 3) return false;   // songs don't crowd out pictures
      if (level < 3 && last && slug(last.aesthetic) === a) return false;
      return true;
    };
    // Strict: only the slot's own formats, with every cap. Otherwise fall back and relax, in order.
    const order = strict ? WANT[slot] : [...WANT[slot], ...FALLBACK.filter(f => !WANT[slot].includes(f))];
    for (let level = 0; level < (strict ? 1 : 4); level++) {
      for (const fmt of order) {
        let best = -1;
        F.pool.forEach((c, i) => { if (c.fmt === fmt && fits(c, level) && (best < 0 || c.rank > F.pool[best].rank)) best = i; });
        // A text format only fills its own slot; a picture slot never becomes a text card.
        if (best >= 0 && (WANT[slot].includes(fmt) || !TEXTY.has(fmt))) return F.pool.splice(best, 1)[0];
      }
    }
    return null;
  }
  async function composePage(want = 20) {
    const out = [];
    let tries = 0;
    await addEditorial();
    while (out.length < want && tries < 9) {
      // Keep enough variety in the pool for the caps to work.
      const aesthetics = new Set(F.pool.map(c => slug(c.aesthetic)));
      if (aesthetics.size < (F.shown.length ? 6 : 4) && F.picksTried < 400) { await fetchMore(); tries++; continue; }
      const slot = PLAN[(F.shown.length + out.length) % 20];
      // Fetch more before settling for a different format or a relaxed cap.
      const c = choose(slot, F.shown.concat(out), F.shown.length + out.length, tries < 4 && F.picksTried < 400)
        || (tries >= 4 || F.picksTried >= 400 ? choose(slot, F.shown.concat(out), F.shown.length + out.length, false) : null);
      if (!c) { if (F.picksTried >= 400 || tries >= 8) break; await fetchMore(); tries++; continue; }
      if (c.fmt === 'invite') F.invited.add(slug(c.aesthetic));
      out.push(c);
    }
    return out;
  }

  // ---------- cards ----------
  const label = { invite: 'Rabbit hole', mini: 'Mini discovery', connect: 'Connection', editorial: 'Editor’s pick', music: 'Listen' };
  function credit(c) {
    const u = APP().safeUrl(c.source, [...APP().IMG_HOSTS, ...APP().LINK_HOSTS]);
    return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(c.credit || 'Source')}</a>` : esc(c.credit || '');
  }
  function imgTag(it, alt) {
    const u = APP().safeUrl(it.url, APP().IMG_HOSTS);
    const ratio = Math.max(0.5, Math.min(2.2, (it.w || 4) / (it.h || 3)));
    return `<img src="${esc(u)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="aspect-ratio:${ratio.toFixed(3)}">`;
  }
  function menu(c) {
    const a = c.aesthetic;
    const canReport = !!(c.it && (c.it.sig || c.it._discId));
    return `<details class="fy-more"><summary aria-label="More about this card: why it’s here, more or less like it, hide, report"><span aria-hidden="true">•••</span></summary>
      <div class="fy-menu"><p><b>Why this?</b> ${esc(c.why ? c.why[0].toUpperCase() + c.why.slice(1) : 'Part of today’s mix')}.</p>
      <button type="button" data-act="more">More like this</button><button type="button" data-act="less">Less like this</button>
      <button type="button" data-act="hide">Hide ${esc(a)}</button>${canReport ? '<button type="button" data-act="report">Report</button>' : ''}</div></details>`;
  }
  function render(c) {
    const el = document.createElement('article');
    el.className = 'card fy-card fy-' + c.fmt;
    el.dataset.key = c.key; el.dataset.fmt = c.fmt; el.dataset.a = slug(c.aesthetic);
    el._fy = c;
    const a = c.aesthetic, it = c.it;
    let html = '';
    switch (c.fmt) {
      case 'visual': case 'editorial': {
        if (it.kind !== 'image') { html = `<div class="fy-pad"><p class="fy-label">${label.editorial}</p><h3>${esc(it.title || it.heading || a)}</h3>${it.body ? `<p>${esc(clean(it.body).slice(0, 280))}</p>` : ''}</div>`; break; }
        const t = APP().cleanTitle(it.title).replace(/^[\s\-–—:·•,.]+/, '');
        html = `${hole(a, imgTag(it, t || 'A picture from the ' + a + ' rabbit hole'), 'fy-media')}
          <div class="fy-cap">${c.fmt === 'editorial' ? `<p class="fy-label">${label.editorial}</p>` : ''}${t ? `<p class="fy-t">${esc(t)}</p>` : ''}
          <p class="fy-meta">${hole(a, esc(a), 'fy-a')}${it.artist ? ' · ' + esc(it.artist.slice(0, 60)) : ''} · ${esc(it.license)} · <a href="${esc(APP().safeUrl(it.source, [...APP().IMG_HOSTS, ...APP().LINK_HOSTS]) || '#')}" target="_blank" rel="noopener noreferrer">Source</a></p></div>`;
        break;
      }
      case 'music': {
        const art = APP().safeUrl(it.art, APP().IMG_HOSTS);
        html = `<div class="fy-pad"><p class="fy-label">${label.music}</p><div class="fy-song">${art ? `<img src="${esc(art)}" alt="" loading="lazy">` : ''}<div><p class="fy-t">${esc(it.title)}</p><p class="fy-meta">${hole(it.artist, esc(it.artist))}${it.year ? ' · ' + esc(it.year) : ''}</p></div></div>
          <audio controls preload="none" src="${esc(it.preview)}" aria-label="30-second preview of ${esc(it.title)} by ${esc(it.artist)}"></audio>
          <p class="fy-meta">Heard in ${hole(a, esc(a), 'fy-a')} · Preview <a href="${esc(APP().safeUrl(it.link, APP().LINK_HOSTS) || '#')}" target="_blank" rel="noopener noreferrer">on Apple Music</a></p></div>`;
        break;
      }
      case 'invite':
        html = `${c.cover ? hole(a, imgTag(c.cover, 'Explore ' + a + ': ' + (APP().cleanTitle(c.cover.title) || 'a picture from it')), 'fy-media') : ''}<div class="fy-pad"><p class="fy-label">${label.invite}${c.decade ? ' · ' + esc(c.decade) : ''}</p>
          <h3>${esc(a)}</h3><p>${esc(c.desc)}</p><p class="fy-go">${hole(a, 'Explore ' + esc(a) + ' <span aria-hidden="true">→</span>', 'btn')}</p>
          <p class="fy-meta">Text: ${credit(c)}${c.cover ? ` · Picture: ${esc(c.cover.license)}, <a href="${esc(APP().safeUrl(c.cover.source, [...APP().IMG_HOSTS, ...APP().LINK_HOSTS]) || '#')}" target="_blank" rel="noopener noreferrer">source</a>` : ''}</p></div>`;
        break;
      case 'mini':
        html = `<div class="fy-pad"><p class="fy-label">${label.mini}${c.heading ? ' · ' + esc(c.heading) : ''}</p><p class="fy-text">${esc(c.text)}</p>
          <p class="fy-meta">From ${hole(a, esc(a), 'fy-a')} · ${credit(c)}</p></div>`;
        break;
      case 'connect':
        html = `<div class="fy-pad"><p class="fy-label">${label.connect}</p><h3>${hole(a, esc(a))} <span class="fy-and">and</span> ${hole(c.other, esc(c.other))}</h3>
          <p>${c.fromWiki ? 'The Aesthetics Wiki lists these two as related aesthetics.' : 'Listed as related.'} Fall into either one.</p>
          <p class="fy-meta">${credit(c)}</p></div>`;
        break;
    }
    el.innerHTML = html + menu(c);
    if (it) { el._item = it; window.RH_LIBRARY?.decorate(el, it); }
    return el;
  }

  // ---------- layout: masonry that keeps reading order ----------
  // Cards stay in the page in the order they're read; each is placed in the shortest column, so
  // keyboard focus moves top to bottom, never down one column and then up the next.
  function columns(w) { return w < 340 ? 1 : w < 520 ? 2 : Math.max(2, Math.min(4, Math.floor((w + 20) / 300))); }
  function spanOf(el, cols) {
    const c = el._fy;
    if (cols === 1) return 1;
    if (cols === 2 && innerWidth < 520) return ['invite', 'mini', 'connect', 'music', 'editorial'].includes(c.fmt) ? 2 : 1;
    if (c.fmt === 'invite' && c.cover && cols >= 3) return 2;
    if (c.fmt === 'visual' && cols >= 3) { const r = (c.it.w || 4) / (c.it.h || 3); return r >= 1.4 && c.featured ? 2 : 1; }
    return 1;
  }
  function layout() {
    const grid = $('#fygrid'); if (!grid) return;
    const W = grid.clientWidth, cols = columns(W), gap = W < 520 ? 12 : 20, cw = (W - gap * (cols - 1)) / cols;
    const h = new Array(cols).fill(0);
    for (const el of grid.children) {
      if (el.hidden) continue;
      const s = Math.min(cols, spanOf(el, cols));
      let best = 0, top = Infinity;
      for (let i = 0; i + s <= cols; i++) { const t = Math.max(...h.slice(i, i + s)); if (t < top - 1) { top = t; best = i; } }
      el.style.width = (cw * s + gap * (s - 1)) + 'px';
      el.style.transform = `translate(${best * (cw + gap)}px, ${top}px)`;
      const bottom = top + el.offsetHeight + gap;
      for (let i = best; i < best + s; i++) h[i] = bottom;
    }
    grid.style.height = Math.max(0, ...h) + 'px';
  }
  let rafL = 0;
  const relayout = () => { cancelAnimationFrame(rafL); rafL = requestAnimationFrame(layout); };
  const sizeWatch = new ResizeObserver(relayout);

  function mount(cards) {
    const grid = $('#fygrid'); if (!grid) return;
    for (const c of cards) {
      // Every 7th wide picture is shown large, as a feature.
      if (c.fmt === 'visual') { F.vis = (F.vis || 0) + 1; c.featured = F.vis % 7 === 3; }
      const el = render(c);
      applyFilter(el);
      grid.appendChild(el);
      sizeWatch.observe(el);
      // A picture that won't load: drop the card (and forget it, so the back button doesn't bring it back).
      el.querySelectorAll('img').forEach(i => i.addEventListener('error', () => {
        const fig = i.closest('.fy-media');
        if (fig && (c.fmt === 'visual' || c.fmt === 'editorial')) { el.remove(); F.shown = F.shown.filter(x => x !== c); }
        else if (fig) { fig.remove(); c.cover = null; }
        else if (c.fmt === 'music') i.remove();
        relayout();
      }, { once: true }));
    }
    relayout();
  }
  const FILTERS = { '': () => true, pictures: f => f === 'visual' || f === 'editorial', holes: f => f === 'invite' || f === 'connect', words: f => f === 'mini', music: f => f === 'music' };
  const applyFilter = el => { el.hidden = !FILTERS[F.filter](el.dataset.fmt); };

  // ---------- the page ----------
  let run = 0;
  async function page(where) {
    const my = ++run;
    const acc = ACC(), cfg = await acc?.ready;
    await DISC().loadMarks(true);
    if (my !== run) return;
    const returning = !!(F && F.shown.length);
    if (!F) F = fresh();
    F.r ||= rng(F.seed);
    const tabs = [['#discover', 'For you'], ['#discover/following', 'Following']];
    if (cfg?.enabled) tabs.push(['#discover/new', 'Newly saved'], ['#editorial', 'Editorial']);
    tabs.push(['#all', 'All rabbit holes']);
    $('#app').innerHTML = `<section class="fy wrap" aria-labelledby="fyh">
      <div class="fy-top"><h1 id="fyh" tabindex="-1">For you</h1>
        <nav class="fy-tabs" aria-label="Discover">${tabs.map(([h, l]) => `<a href="${h}"${h === '#discover' ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
        <form class="fy-search" role="search"><label for="fyq" class="sr-only">Search aesthetics or any topic</label><input id="fyq" type="search" placeholder="Search aesthetics or any topic" autocomplete="off"><button class="btn" type="submit">Search</button></form></div>
      <div class="fy-filter" role="group" aria-label="Show">${[['', 'Everything'], ['pictures', 'Pictures'], ['holes', 'Rabbit holes'], ['words', 'Mini discoveries'], ['music', 'Music']].map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${F.filter === k}">${l}</button>`).join('')}
        <button type="button" class="fy-refresh" id="fyrefresh">Start a fresh mix</button></div>
      <div id="fygrid" class="fy-grid"></div>
      <div class="fy-end" id="fyend" role="status" aria-live="polite"></div></section>`;
    const grid = $('#fygrid');
    $('.fy-search').onsubmit = e => { e.preventDefault(); const v = $('#fyq').value.trim(); if (v) location.hash = '#all/1/q/' + encodeURIComponent(v); };
    document.querySelectorAll('.fy-filter [data-f]').forEach(b => b.onclick = () => {
      F.filter = b.dataset.f;
      document.querySelectorAll('.fy-filter [data-f]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      grid.querySelectorAll('.fy-card').forEach(applyFilter); relayout();
    });
    $('#fyrefresh').onclick = () => { sessionStorage.removeItem('rh-fy-seed'); F = null; page(where); };
    grid.addEventListener('click', onAction);
    grid.addEventListener('toggle', relayout, true);
    if (returning) {
      // Back from somewhere else: the same cards, in the same order, at the same place.
      mount(F.shown); layout();
      // Put the card that was at the top of the screen back at the same spot.
      const restore = () => {
        const el = F.anchor && grid.querySelector(`.fy-card[data-key="${CSS.escape(F.anchor.key)}"]`);
        scrollTo(0, el ? el.getBoundingClientRect().top + scrollY - F.anchor.offset : F.scrollY);
      };
      restore(); requestAnimationFrame(restore); setTimeout(restore, 300); setTimeout(restore, 900);
    } else { $('#fyh').focus({ preventScroll: true }); scrollTo(0, 0); }
    const end = $('#fyend');
    let loading = false;
    const more = async (asked) => {
      if (loading || my !== run || F.ended) return;
      // A natural stopping point every 40 cards: keep going only if you ask.
      if (!asked && F.shown.length - F.chapter >= 40) { stopPoint(); return; }
      loading = true; end.textContent = 'Finding more…';
      // Small groups, shown as soon as they're ready, so the first cards appear in seconds.
      const cards = await composePage(8).catch(() => []);
      if (my !== run) return;
      loading = false;
      if (!cards.length) { F.ended = true; end.innerHTML = 'That’s everything for now. <a href="#all">Browse all rabbit holes</a> or <button type="button" class="btn quiet" id="fyagain">start a fresh mix</button>'; $('#fyagain').onclick = () => $('#fyrefresh').click(); return; }
      F.shown.push(...cards); (F.log ||= []).push(...cards.map(c => c.fmt + ':' + slug(c.aesthetic))); cards.forEach(c => markSeen(c.key));
      mount(cards);
      end.innerHTML = `<button type="button" class="btn quiet" id="fymore">Show more</button>`;
      $('#fymore').onclick = () => more(true);
      // Still near the bottom of the screen? Keep filling (the observer only fires on changes).
      requestAnimationFrame(() => { const r = end.getBoundingClientRect(); if (my === run && r.top < innerHeight + 900) more(); });
    };
    const stopPoint = () => {
      end.innerHTML = `<p>You’ve looked at ${F.shown.length} things. A good place to stop, or:</p><button type="button" class="btn" id="fymore">Keep exploring</button>`;
      $('#fymore').onclick = () => { F.chapter = F.shown.length; more(true); };
    };
    const io = new IntersectionObserver(es => { if (my !== run) return io.disconnect(); if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '900px 0px' });
    io.observe(end);
    if (!returning) more(); else if (F.shown.length - F.chapter >= 40) stopPoint(); else end.innerHTML = '<button type="button" class="btn quiet" id="fymore">Show more</button>', $('#fymore').onclick = () => more(true);
  }
  // Remember where you were.
  let scrollT = 0;
  addEventListener('scroll', () => {
    if (!F || !$('#fygrid')) return;
    F.scrollY = scrollY;
    clearTimeout(scrollT);
    scrollT = setTimeout(() => {
      const grid = $('#fygrid'); if (!grid) return;
      let best = null;
      for (const el of grid.children) { if (el.hidden) continue; const t = el.getBoundingClientRect().top; if (t >= 0 && (!best || t < best.t)) best = { t, key: el.dataset.key }; }
      F.anchor = best && { key: best.key, offset: best.t };
    }, 120);
  }, { passive: true });

  async function onAction(e) {
    const b = e.target.closest('.fy-menu button'); if (!b) return;
    const el = b.closest('.fy-card'), c = el._fy, a = slug(c.aesthetic), toast = m => window.RH_LIBRARY?.toast?.(m);
    b.closest('details').open = false;
    if (b.dataset.act === 'report') return window.RH_REPORTS?.open(c.it, b);
    if (b.dataset.act === 'more') { F.boost.add(a); F.less.delete(a); return toast('You’ll see more from ' + c.aesthetic + ' during this visit.'); }
    if (b.dataset.act === 'less') {
      F.less.add(a); F.boost.delete(a); F.pool = F.pool.filter(x => slug(x.aesthetic) !== a);
      return toast('Less from ' + c.aesthetic + ' during this visit.');
    }
    if (b.dataset.act === 'hide') {
      if (ACC()?.session) { const ok = await DISC().setMark(c.aesthetic, 'hide'); if (!ok) return; }
      else { localHidden.add(a); store('rh-fy-hidden', JSON.stringify([...localHidden])); }
      F.pool = F.pool.filter(x => slug(x.aesthetic) !== a && slug(x.other || '') !== a);
      F.shown = F.shown.filter(x => slug(x.aesthetic) !== a);
      document.querySelectorAll(`.fy-card[data-a="${CSS.escape(a)}"]`).forEach(x => x.remove());
      relayout();
      toast(c.aesthetic + ' is hidden from For you.' + (ACC()?.session ? ' Undo it in Settings.' : ''));
    }
  }

  // For checking: what's waiting and what's been shown (no personal data).
  window.RH_FORYOU.state = () => F && { shown: F.shown.map(c => c.fmt + ':' + slug(c.aesthetic)), keys: F.shown.map(c => c.key), composed: F.log || [], pool: F.pool.reduce((o, c) => (o[c.fmt] = (o[c.fmt] || 0) + 1, o), {}), aestheticsInPool: new Set(F.pool.map(c => c.aesthetic)).size, picksTried: F.picksTried };

  // ---------- routes: the home page and #discover ----------
  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => h === '' || h === 'discover' || !!prev?.match(h),
    render: h => (h === '' || h === 'discover') ? page(h) : (run++, prev.render(h))
  };
  addEventListener('hashchange', () => { if (!['', '#', '#discover'].includes(location.hash)) run++; });
})();
