/* Rabbit Hole: For You, version 2 (Living Culture brief v2.1, revised by docs/FORYOU-CREATIVE.md).
 *
 *   Everyone's For You since 2026-12-14 (the founder's decision).
 *   ?foryou=old shows the old feed in this browser (remembered); ?foryou=v2 switches back.
 *
 * The home page and #discover open this feed. Every other page is unchanged.
 *
 * Direction: docs/FORYOU-CREATIVE.md (the founder's creative-community revision). This feed is
 * for browsing people's taste, work and opinions, not fragments of an encyclopedia. Stage 1:
 *   - Entry rules: no standalone dates, definitions, paragraph fragments ("mini discoveries") or
 *     "listed as related" cards. No file-name titles, no pictures with unclear rights (Aesthetics
 *     Wiki uploads stay on aesthetic pages), nothing without a source and a destination.
 *   - Cards from real content only: pictures, songs, editor's picks, and the odd picture-led
 *     invitation to fall into a rabbit hole. Takes, Edits, Finds, Originals and Manifestos come
 *     in the next stages; nothing is padded out to fill their share.
 *   - Mixing: at most 2 items per aesthetic in any 10, never two in a row when there's an
 *     alternative, at most 3 songs in any 10.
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
    if (q === 'v2' || q === 'old') store('rh-foryou', q);
    // The new For You is everyone's For You (founder, 2026-12-14). "?foryou=old" still shows the old one.
    return store('rh-foryou') !== 'old';
  })();
  window.RH_FORYOU = { on: ON };
  if (!ON) return;

  // The ready-made starter set (api/feed.js, ?start=1): the first page of 16 aesthetics, kept by the
  // CDN, so the first cards appear at once instead of after 15 to 25 seconds. Asked for as soon as
  // this script runs on the home page, alongside everything else the page loads.
  const fetchStart = () => fetch('/api/feed?start=1', { headers: { Accept: 'application/json' } })
    .then(r => r.ok ? r.json() : null).then(j => Array.isArray(j?.pages) ? j.pages : []).catch(() => []);
  let startP = ['', '#', '#discover'].includes(location.hash) ? fetchStart() : null;

  const $ = s => document.querySelector(s);
  const APP = () => window.RH_APP, ACC = () => window.RH_ACCOUNT, DISC = () => window.RH_DISCOVER;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => APP().slug(s);
  const clean = s => String(s || '').replace(/\[\d+\]|\[citation needed\]/gi, '').replace(/\s+/g, ' ').trim();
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

  // ---------- what this browser has learned (engagement list, item 2) ----------
  // Opening an aesthetic, playing a song, saving, lingering on a card and More/Less like this each
  // nudge a score per aesthetic, so the next cards lean towards what this visitor likes, and towards
  // aesthetics near those, from the first minute and without an account. Kept in this browser only,
  // fading by half every week. Signed-in members who turned off "Personalize" don't get it.
  const HALF = 7 * 864e5;
  const taste = (() => { try { const o = JSON.parse(store('rh-taste') || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } })();
  const tasteOn = () => !(ACC()?.session && DISC()?.marks?.().personalize === false);
  const tScore = s => { const e = taste[s]; return Array.isArray(e) ? (Number(e[0]) || 0) * Math.pow(0.5, (Date.now() - (Number(e[1]) || 0)) / HALF) : 0; };
  let tasteT = 0;
  const saveTaste = () => { clearTimeout(tasteT); tasteT = setTimeout(() => {
    const ks = Object.keys(taste).sort((a, b) => Math.abs(tScore(b)) - Math.abs(tScore(a)));
    for (const k of ks.slice(150)) delete taste[k];
    store('rh-taste', Object.keys(taste).length ? JSON.stringify(taste) : null);
  }, 400); };
  function learn(title, w) {
    if (!title || !tasteOn()) return;
    const s = slug(title), v = Math.max(-6, Math.min(12, tScore(s) + w));
    taste[s] = [Math.round(v * 100) / 100, Date.now(), String(title).slice(0, 120)];
    saveTaste();
    // A clear "I like this": fetch a few aesthetics like it now, so the next cards show it.
    if (w >= 2 && F && !F.tasteFetch) F.tasteFetch = new Promise(r => setTimeout(r, 300)).then(() => fetchMore(true)).catch(() => 0).finally(() => { F.tasteFetch = null; });
  }
  // Aesthetics this browser clearly likes, strongest first.
  const liked = () => tasteOn() ? Object.keys(taste).map(s => ({ s, t: taste[s][2], v: tScore(s) })).filter(x => x.t && x.v >= 2).sort((a, b) => b.v - a.v) : [];
  const tBoost = c => tasteOn() && c.aesthetic ? Math.max(-0.8, Math.min(1, 0.2 * tScore(slug(c.aesthetic)))) : 0;
  const forgetTaste = () => { for (const k in taste) delete taste[k]; store('rh-taste', null); if (F) { F.nearKey = null; F.nearList = null; } };
  window.RH_TASTE = { learn, liked, clear: forgetTaste, score: t => tScore(slug(t)) };

  // ---------- state for this visit (kept while you look at other pages, for the back button) ----------
  let F = null;
  const fresh = () => ({
    seed: seedOf(), r: null, pool: [], shown: [], known: new Set(), cursors: new Map(), invited: new Set(), boost: new Set(), less: new Set(),
    fetched: 0, picksTried: 0, ended: false, scrollY: 0, filter: '', chapter: 0
  });

  // ---------- entry rules ----------
  const RIGHTS_UNCLEAR = /unclear|unknown/i;
  // Only pictures people chose for the subject: a Wikipedia article's own pictures and museum
  // collections. Keyword searches (Openverse, Commons search) and guessed Commons categories
  // matched words, not looks (a football shirt for Neo-Y2K, a railway window for Glassmorphism),
  // so they stay on aesthetic pages but not here. Stage 6 replaces this with a reviewed pool.
  const CHOSEN = new Set(['article', 'museum']);
  const chosen = it => it.pick ? CHOSEN.has(it.pick) : /^(Wikipedia:|The Met|Art Institute|Cleveland Museum)/.test(it.via || '');
  const okImage = it => it.kind === 'image' && !it.wiki && chosen(it) && it.url && it.source && it.license && !RIGHTS_UNCLEAR.test(it.license) && APP().safeUrl(it.url, APP().IMG_HOSTS);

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
    // An invitation to fall into a rabbit hole: led by one of its pictures, never by a definition.
    // At most one per aesthetic per visit, and only when there's a fitting landscape picture.
    const cover = pics.find(p => (p.w || 4) >= (p.h || 3) * 1.15);
    if (cover && !F.invited.has(slug(name))) out.push({ ...base, fmt: 'invite', key: 'inv:' + slug(name), cover });
    const r = F.r;
    for (const c of out) c.rank = r() + (F.boost.has(slug(name)) ? 0.6 : 0) + (c.lane === 'interests' ? 0.15 : c.lane === 'taste' ? 0.5 : 0) + (window.RH_VISION?.good(c.it || c.cover) ? 0.4 : 0);
    return out;
  }

  // ---------- choosing which aesthetics to fetch (Discover's lanes and Studio weights) ----------
  const hiddenTitle = t => localHidden.has(slug(t)) || [...(DISC().marks().marks.values())].some(m => m.kind === 'hide' && m.aesthetic === slug(t));
  async function nextPicks(n, onlyTaste = false) {
    const L = await DISC().lanes('foryou'), w = await DISC().weights();
    const used = new Set(F.shown.map(c => slug(c.aesthetic)).concat(F.pool.map(c => slug(c.aesthetic))));
    const live = Object.entries(L).filter(([k, v]) => v && v.list.length && k !== 'editorial');
    if (!live.length) return [];
    const total = live.reduce((s, [k]) => s + (Number(w[k]) || 0), 0) || 1;
    const picks = [], r = F.r;
    // What this browser liked: more of those aesthetics, and their neighbours on the wiki.
    const fav = liked().slice(0, 5), near = fav.length ? await nearLiked(fav) : [];
    const pTaste = !fav.length ? 0 : onlyTaste ? 1 : Math.min(0.6, 0.2 + 0.08 * fav.length);
    if (onlyTaste && !fav.length) return [];
    for (let i = 0; i < n * 6 && picks.length < n; i++) {
      // Things you asked for more of this visit come first.
      const boosted = [...F.boost].find(s => !picks.some(p => slug(p.title) === s) && F.cursors.get(s) !== false);
      let t, lane;
      if (boosted && r() < 0.5) { t = F.shown.concat(F.pool).find(c => slug(c.aesthetic) === boosted)?.aesthetic; lane = ['more', { why: () => 'you asked for more like this' }]; }
      if (!t && fav.length && r() < pTaste) {
        if (r() < 0.4 || !near.length) { const f = fav[Math.floor(r() * fav.length)]; t = f.t; lane = ['taste', { why: () => 'you liked ' + f.t }]; }
        else { const x = near[Math.floor(r() * Math.min(near.length, 30))]; t = x.title; lane = ['taste', { why: () => 'near ' + x.via + ', which you liked' }]; }
      }
      if (!t) {
        let x = r() * total; lane = live[0];
        for (const y of live) { x -= Number(w[y[0]]) || 0; if (x <= 0) { lane = y; break; } }
        t = lane[1].list[Math.floor(r() * lane[1].list.length)];
      }
      if (!t || F.less.has(slug(t)) || hiddenTitle(t) || picks.some(p => p.title === t) || F.cursors.get(slug(t)) === false) continue;
      if (used.has(slug(t)) && lane[0] !== 'more' && lane[0] !== 'taste' && r() < 0.7) continue;   // mostly new aesthetics, sometimes more of one
      picks.push({ title: t, why: lane[1].why(t), lane: lane[0] });
    }
    return picks;
  }
  // Aesthetics near the ones this browser liked (/api/directory?near=, kept by the CDN). Asked again
  // only when the top five change.
  async function nearLiked(fav) {
    const key = fav.map(x => x.s).join('|');
    if (F.nearKey === key) return F.nearList || [];
    F.nearKey = key; F.nearList = [];
    F.nearList = await fetch('/api/directory?near=' + encodeURIComponent(fav.map(x => x.t).join('|')))
      .then(r => r.ok ? r.json() : { near: [] }).then(j => (j.near || []).filter(x => x && x.title && APP().flagOf(x.title) === 'ok')).catch(() => []);
    return F.nearList;
  }
  async function fetchMore(onlyTaste = false) {
    const picks = await nextPicks(onlyTaste ? 4 : F.fetched ? 8 : 14, onlyTaste);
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
        APP().liveFeed(p.title, F.cursors.get(slug(p.title)) || null).then(async page => {
          F.cursors.set(slug(p.title), page.next || false);
          if (page.topic?.sensitive) return;        // sensitive aesthetics open only on their own page, with their note
          // Picture recognition (js/vision.js): leave out pictures found off-topic or unsafe for this
          // aesthetic, and ask about a few new ones in the background for the next visitor.
          const V = window.RH_VISION;
          if (V) {
            const pics = (page.items || []).filter(it => it.kind === 'image');
            await Promise.race([V.known(pics), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
            page = { ...page, items: (page.items || []).filter(it => !V.hidden(it)) };
            V.ask(pics.filter(it => !V.get(it)));
          }
          // F.known holds every card ever put in the pool, including ones being placed right now,
          // so a late answer can't bring back a card that's already on its way to the screen.
          for (const c of adapt(page, p)) if (!F.known.has(c.key)) { F.known.add(c.key); F.pool.push(c); added++; }
        }).catch(() => F.cursors.set(slug(p.title), false)).finally(finish);
      }
    });
  }
  // The starter set joins the pool first; the visitor's own picks (fetchMore) keep arriving behind it.
  async function addStarter() {
    if (F.starterUsed) return; F.starterUsed = true;
    const pages = await Promise.race([startP || fetchStart(), new Promise(r => setTimeout(r, 5000, []))]);
    startP = null;   // a fresh mix asks again (the CDN answers at once)
    const V = window.RH_VISION;
    const pics = pages.flatMap(p => (p.page?.items || []).filter(it => it.kind === 'image'));
    if (V && pics.length) await Promise.race([V.known(pics), new Promise(r => setTimeout(r, 1000))]).catch(() => {});
    for (const { title, page } of pages) {
      const s = slug(title);
      if (!page || page.topic?.sensitive || F.less.has(s) || hiddenTitle(title) || F.cursors.has(s) || APP().flagOf(title) === 'blocked') continue;
      F.cursors.set(s, page.next || false);
      const items = V ? (page.items || []).filter(it => !V.hidden(it)) : (page.items || []);
      if (V) V.ask(items.filter(it => it.kind === 'image' && !V.get(it)));
      for (const c of adapt({ ...page, items }, { title, why: 'something new to you', lane: 'new' })) if (!F.known.has(c.key)) { F.known.add(c.key); F.pool.push(c); }
    }
    F.picksTried += pages.length;
  }
  // Members' and Rabbit Hole Editorial's publications (js/publications.js, migration 0021).
  async function addPubs() {
    if (F.pubsLoaded || !window.RH_PUBLICATIONS) return; F.pubsLoaded = true;
    // People this member follows (private to them), so their posts rank higher.
    try { const sb = ACC()?.session && await ACC().client(); if (sb) F.people = new Set(((await sb.from('member_follows').select('followee').limit(1000)).data || []).map(x => x.followee)); } catch {}
    const { list, stage } = await window.RH_PUBLICATIONS.forFeed().catch(() => ({ list: [], stage: 1 }));
    for (const p of list) {
      const key = 'p:' + p.id;
      if (F.known.has(key)) continue; F.known.add(key);
      const a = (p.aesthetic_titles || [])[0] || '';
      if (a && hiddenTitle(a)) continue;
      // As the community grows (Studio → Switches, foryou_stage), seed content steps back.
      const seed = p.is_seed || p.origin !== 'member';
      const shift = stage >= 4 ? (seed ? -2 : 0.4) : stage === 3 ? (seed ? -0.4 : 0.4) : 0;
      const why = p.origin === 'member' ? 'a member’s ' + window.RH_PUBLICATIONS.FORMAT[p.format].label + (a ? ' about ' + a : '') : 'from Rabbit Hole Editorial' + (a ? ', about ' + a : '');
      // Rank: upvotes and newness (RH_PUBLICATIONS.hot), people you follow, aesthetics you follow, and some chance.
      const followed = (F.people?.has(p.author) ? 0.5 : 0) + ((p.aesthetics || []).some(x => DISC().marks?.().marks.get(x)?.kind === 'follow') ? 0.3 : 0);
      F.pool.push({ fmt: p.format, key, pub: p, aesthetic: a, group: a ? slug(a) : 'by:' + p.author + ':' + p.format, why: why + (F.people?.has(p.author) ? ' (you follow them)' : ''), lane: 'publications',
        rank: 1.0 + shift + 0.5 * window.RH_PUBLICATIONS.hot(p) + followed + F.r() * 0.6 });
    }
  }
  let editorialLoaded = false;
  async function addEditorial() {
    if (editorialLoaded) return; editorialLoaded = true;
    const list = await DISC().editorial().catch(() => []);
    for (const d of list) {
      const it = window.RH_LIBRARY?.asCard?.(d);
      // A person picked it, so it counts as chosen; it still needs clear rights and a source.
      if (!it || (it.kind === 'image' && !okImage({ ...it, wiki: false, pick: 'article' })) ) continue;
      if (F.known.has('e:' + d.id)) continue; F.known.add('e:' + d.id);
      F.pool.push({ fmt: 'editorial', key: 'e:' + d.id, it, aesthetic: d.aesthetic_title || d.aesthetic || 'Rabbit Hole', why: 'picked by Rabbit Hole’s editors', rank: 2 + F.r() });
    }
  }

  // ---------- the order of one page of 20 ----------
  // Soft targets per 20 (docs/FORYOU-CREATIVE.md §6): about 40% pictures and Originals, 20% Edits
  // and editor's picks, 20% Takes, 10% Finds, 5% Manifestos, 5% invitations, plus a little music.
  // A missing format's share goes to pictures: nothing is padded out to fill a quota, and a
  // written card only ever fills its own kind of slot.
  const PLAN = ['V', 'T', 'V', 'E', 'V', 'M', 'F', 'V', 'T', 'E', 'V', 'X', 'V', 'T', 'M', 'V', 'E', 'F', 'T', 'I'];
  const WANT = { V: ['original', 'visual'], T: ['take'], E: ['edit', 'editorial'], F: ['find'], X: ['manifesto'], M: ['music'], I: ['invite'] };
  const FALLBACK = ['visual', 'original', 'editorial', 'edit', 'music', 'invite', 'take', 'find', 'manifesto'];
  const TEXTY = new Set(['take', 'manifesto', 'find']);
  const PUBS = new Set(['take', 'edit', 'find', 'original', 'manifesto']);
  const grp = c => c.group || slug(c.aesthetic);
  function choose(slot, recent, total, strict) {
    const last = recent[recent.length - 1];
    const window10 = recent.slice(-9).map(grp);
    const count = a => window10.filter(x => x === a).length;
    const firstFour = total < 4 ? recent.filter(c => TEXTY.has(c.fmt)).length : 0;
    const fits = (c, level) => {
      const a = grp(c);
      if (F.less.has(slug(c.aesthetic)) || hiddenTitle(c.aesthetic)) return false;
      if (c.fmt === 'invite' && F.invited.has(slug(c.aesthetic))) return false;
      if (total < 4 && firstFour >= 1 && TEXTY.has(c.fmt)) return false;
      // The 2-in-10 cap and "never twice in a row" always hold: when good cards run short the
      // page is shorter. Only "seen in the last 7 days" is relaxed, when nothing else fits.
      if (level < 1 && seen[c.key]) return false;
      if (count(a) >= 2) return false;
      // Songs never crowd out pictures: when pictures run short, the page is shorter, not all songs.
      if (c.fmt === 'music' && recent.slice(-9).filter(x => x.fmt === 'music').length >= 3) return false;
      if (last && grp(last) === a) return false;
      return true;
    };
    // Strict: only the slot's own formats, with every cap. Otherwise fall back and relax, in order.
    const order = strict ? WANT[slot] : [...WANT[slot], ...FALLBACK.filter(f => !WANT[slot].includes(f))];
    for (let level = 0; level < (strict ? 1 : 2); level++) {
      for (const fmt of order) {
        let best = -1;
        let top = -Infinity;
        F.pool.forEach((c, i) => { if (c.fmt === fmt && fits(c, level)) { const sc = c.rank + tBoost(c); if (best < 0 || sc > top) { best = i; top = sc; } } });
        // A text format only fills its own slot; a picture slot never becomes a text card.
        if (best >= 0 && (WANT[slot].includes(fmt) || !TEXTY.has(fmt))) return F.pool.splice(best, 1)[0];
      }
    }
    return null;
  }
  async function composePage(want = 20) {
    const out = [];
    let tries = 0;
    await Promise.all([addEditorial(), addPubs(), addStarter()]);
    while (out.length < want && tries < 9) {
      // Keep enough variety in the pool for the caps to work.
      const aesthetics = new Set(F.pool.map(c => slug(c.aesthetic)));
      if (aesthetics.size < (F.shown.length ? 6 : 4) && F.picksTried < 400) { await fetchMore(); tries++; continue; }
      const slot = PLAN[(F.shown.length + out.length) % 20];
      // Fetch more before settling for a different format or a relaxed cap.
      // With plenty in the pool, don't wait: use what's here and fetch more in the background.
      const plenty = F.pool.length >= 12;
      if (plenty && !F.bgFetch && F.picksTried < 400) F.bgFetch = fetchMore().catch(() => 0).finally(() => { F.bgFetch = null; });
      const c = choose(slot, F.shown.concat(out), F.shown.length + out.length, !plenty && tries < 4 && F.picksTried < 400)
        || (plenty || tries >= 4 || F.picksTried >= 400 ? choose(slot, F.shown.concat(out), F.shown.length + out.length, false) : null);
      if (!c) { if (F.picksTried >= 400 || tries >= 8) break; await fetchMore(); tries++; continue; }
      if (c.fmt === 'invite') F.invited.add(slug(c.aesthetic));
      out.push(c);
    }
    return out;
  }

  // ---------- cards ----------
  const label = { invite: 'Rabbit hole', editorial: 'Editor’s pick', music: 'Listen' };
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
    const reportPub = c.pub && c.pub.origin === 'member' && c.pub.author !== ACC()?.session?.user?.id ? '<button type="button" data-act="report">Report</button>' : '';
    if (!a) return `<details class="fy-more"><summary aria-label="More about this card: why it’s here${reportPub ? ', report' : ''}"><span aria-hidden="true">•••</span></summary>
      <div class="fy-menu"><p><b>Why this?</b> ${esc(c.why ? c.why[0].toUpperCase() + c.why.slice(1) : 'Part of today’s mix')}.</p>${reportPub}</div></details>`;
    const canReport = !!(c.it && (c.it.sig || c.it._discId)) || !!reportPub;
    return `<details class="fy-more"><summary aria-label="More about this card: why it’s here, more or less like it, hide, report"><span aria-hidden="true">•••</span></summary>
      <div class="fy-menu"><p><b>Why this?</b> ${esc(c.why ? c.why[0].toUpperCase() + c.why.slice(1) : 'Part of today’s mix')}.</p>
      <button type="button" data-act="more">More like this</button><button type="button" data-act="less">Less like this</button>
      <button type="button" data-act="hide">Hide ${esc(a)}</button>${canReport ? '<button type="button" data-act="report">Report</button>' : ''}${c.lane === 'taste' ? '<button type="button" data-act="forget">Forget what this browser learned</button>' : ''}</div></details>`;
  }
  function render(c) {
    const el = document.createElement('article');
    el.className = 'card fy-card fy-' + c.fmt;
    el.dataset.key = c.key; el.dataset.fmt = c.fmt; el.dataset.a = slug(c.aesthetic || '');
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
        html = `${hole(a, imgTag(c.cover, 'Fall into ' + a + ': ' + (APP().cleanTitle(c.cover.title) || 'a picture from it')), 'fy-media')}<div class="fy-cap"><p class="fy-label">${label.invite}</p>
          <p class="fy-t fy-inv">${hole(a, 'Fall into ' + esc(a) + ' <span aria-hidden="true">→</span>')}</p>
          <p class="fy-meta">Picture: ${esc(c.cover.license)}, <a href="${esc(APP().safeUrl(c.cover.source, [...APP().IMG_HOSTS, ...APP().LINK_HOSTS]) || '#')}" target="_blank" rel="noopener noreferrer">source</a></p></div>`;
        break;
    }
    if (PUBS.has(c.fmt)) { const d = window.RH_PUBLICATIONS.card(c.pub); el.classList.add(d.tone); html = d.html; }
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
    if (cols === 2 && innerWidth < 520) return ['invite', 'music', 'editorial', 'take', 'find', 'manifesto', 'edit'].includes(c.fmt) ? 2 : 1;
    if (c.fmt === 'edit' && cols >= 3) return 2;
    if (c.fmt === 'invite' && cols >= 3) return 2;
    if (c.fmt === 'visual' && cols >= 3) { const r = (c.it.w || 4) / (c.it.h || 3); return r >= 1.4 && c.featured ? 2 : 1; }
    return 1;
  }
  function layout() {
    const grid = $('#fygrid'); if (!grid) return;
    const W = grid.clientWidth, cols = columns(W), gap = W < 520 ? 12 : 20, cw = (W - gap * (cols - 1)) / cols;
    const h = new Array(cols).fill(0);
    for (const el of grid.children) {
      if (el.hidden) continue;
      const place = s => { let best = 0, top = Infinity; for (let i = 0; i + s <= cols; i++) { const t = Math.max(...h.slice(i, i + s)); if (t < top - 1) { top = t; best = i; } } return [best, top]; };
      // A wide card that would sit far below the shortest column leaves a hole that later cards fill,
      // so the reading order jumps back up the page. Such a card stays one column wide (and keeps
      // that for this column count, so the layout settles).
      let s = Math.min(cols, spanOf(el, cols));
      if (el._narrowAt === cols) s = 1;
      let [best, top] = place(s);
      if (s > 1 && top - Math.min(...h) > 160) { el._narrowAt = cols; s = 1; [best, top] = place(1); }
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

  // Lingering: a card mostly on screen for 2.5 seconds counts a little, once.
  const lingerWatch = new IntersectionObserver(es => {
    for (const e of es) {
      const el = e.target;
      if (e.isIntersecting) { if (!el._lingered && !el._lt) el._lt = setTimeout(() => { el._lingered = true; el._lt = 0; if (el.isConnected) learn(el._fy?.aesthetic, 0.5); }, 2500); }
      else if (el._lt) { clearTimeout(el._lt); el._lt = 0; }
    }
  }, { threshold: 0.6 });
  // Clicks that say "I like this": opening its rabbit hole or a post, and saving.
  function onSignal(e) {
    const el = e.target.closest('.fy-card'); const c = el?._fy; if (!c || !c.aesthetic) return;
    if (e.target.closest('a[href^="#t-"], a.pub-link')) learn(c.aesthetic, 3);
    else if (e.target.closest('button.save')) { learn(c.aesthetic, 2); noted(c.aesthetic); }
  }
  // Said once a visit, so people know their taps count.
  function noted(a) {
    if (!a || !tasteOn() || F.noted) return; F.noted = true;
    window.RH_LIBRARY?.toast?.('Noted: you’ll see more like ' + a + '.');
  }
  function mount(cards) {
    const grid = $('#fygrid'); if (!grid) return;
    for (const c of cards) {
      // Every 7th wide picture is shown large, as a feature.
      if (c.fmt === 'visual') { F.vis = (F.vis || 0) + 1; c.featured = F.vis % 7 === 3; }
      const el = render(c);
      applyFilter(el);
      grid.appendChild(el);
      sizeWatch.observe(el);
      lingerWatch.observe(el);
      // A picture that won't load: drop the card (and forget it, so the back button doesn't bring it back).
      el.querySelectorAll('img').forEach(i => i.addEventListener('error', () => {
        const fig = i.closest('.fy-media');
        // A written post keeps its words without the picture; an Original is its picture, so it goes.
        if (c.pub && c.fmt !== 'original') {
          const col = i.closest('.pub-collage'); (fig || i).remove();
          if (col) { const n = col.querySelectorAll('img').length; n ? (col.className = 'pub-collage n' + n) : col.remove(); }
        }
        else if (fig) { el.remove(); F.shown = F.shown.filter(x => x !== c); }
        else if (c.fmt === 'music') i.remove();
        relayout();
      }, { once: true }));
    }
    relayout();
  }
  const FILTERS = { '': () => true, visuals: f => ['visual', 'editorial', 'invite', 'original'].includes(f), reads: f => ['take', 'find', 'manifesto'].includes(f),
    collections: f => f === 'edit', music: f => f === 'music' };
  const filterTabs = kinds => [['', 'Everything'], ['visuals', 'Visuals'],
    ...(['take', 'find', 'manifesto'].some(k => kinds.has(k)) ? [['reads', 'Reads']] : []), ...(kinds.has('edit') ? [['collections', 'Collections']] : []), ['music', 'Music']];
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
    // Reads and Collections appear once there's something in them, so no filter is ever empty.
    const pubKinds = new Set(((await window.RH_PUBLICATIONS?.forFeed().catch(() => null))?.list || []).map(p => p.format));
    if (my !== run) return;
    if (!FILTERS[F.filter]) F.filter = '';
    const tabs = [['#discover', 'For you'], ['#discover/following', 'Following']];
    if (cfg?.enabled) tabs.push(['#discover/new', 'Newly saved'], ['#editorial', 'Editorial']);
    $('#app').innerHTML = `<section class="fy wrap" aria-labelledby="fyh">
      <div class="fy-top"><h1 id="fyh" class="sr-only" tabindex="-1">For you</h1>
        <nav class="fy-tabs" aria-label="Discover">${tabs.map(([h, l]) => `<a href="${h}"${h === '#discover' ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
        <form class="fy-search" role="search"><label for="fyq" class="sr-only">Search aesthetics or any topic</label><input id="fyq" type="search" placeholder="Search aesthetics or any topic" autocomplete="off"><button class="btn" type="submit">Search</button></form></div>
      <div class="fy-filter" role="group" aria-label="Show">${filterTabs(pubKinds).map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${F.filter === k}">${l}</button>`).join('')}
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
    grid.addEventListener('click', onSignal);
    grid.addEventListener('play', e => { const el = e.target.closest?.('.fy-card'); if (el?._fy) { learn(el._fy.aesthetic, 2); noted(el._fy.aesthetic); } }, true);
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
      // One group at a time, even if you leave and come back mid-way (F outlives the page).
      while (F.composing) await F.composing;
      if (my !== run) return;
      if (!asked && F.shown.length - F.chapter >= 40) { loading = false; stopPoint(); return; }
      F.composing = composePage(F.shown.length ? 8 : 3).catch(() => []);
      const cards = await F.composing; F.composing = null;
      if (my !== run) { F.pool.unshift(...cards); return; }    // not shown: back in the pool, not lost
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
    if (b.dataset.act === 'report') return c.pub ? window.RH_REPORTS?.open({ _subject: 'publication', _id: c.pub.id, title: c.pub.title || c.pub.concept || 'this post' }, b) : window.RH_REPORTS?.open(c.it, b);
    if (b.dataset.act === 'forget') { forgetTaste(); return toast('Forgotten. For you no longer leans on what this browser learned.'); }
    if (b.dataset.act === 'more') { learn(c.aesthetic, 4); F.boost.add(a); F.less.delete(a); return toast('You’ll see more like ' + c.aesthetic + '.'); }
    if (b.dataset.act === 'less') {
      learn(c.aesthetic, -(Math.max(0, tScore(a)) + 4)); F.less.add(a); F.boost.delete(a); F.pool = F.pool.filter(x => slug(x.aesthetic) !== a);
      return toast('Less from ' + c.aesthetic + ' during this visit.');
    }
    if (b.dataset.act === 'hide') {
      learn(c.aesthetic, -(Math.max(0, tScore(a)) + 6));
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
  window.RH_FORYOU.state = () => F && { shown: F.shown.map(c => c.fmt + ':' + slug(c.aesthetic)), keys: F.shown.map(c => c.key), composed: F.log || [], pool: F.pool.reduce((o, c) => (o[c.fmt] = (o[c.fmt] || 0) + 1, o), {}), aestheticsInPool: new Set(F.pool.map(c => c.aesthetic)).size, picksTried: F.picksTried, lanes: F.pool.reduce((o, c) => (o[c.lane || '-'] = (o[c.lane || '-'] || 0) + 1, o), {}), fetched: F.fetched };

  // ---------- routes: the home page and #discover ----------
  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => h === '' || h === 'discover' || !!prev?.match(h),
    render: h => (h === '' || h === 'discover') ? page(h) : (run++, prev.render(h))
  };
  addEventListener('hashchange', () => { if (!['', '#', '#discover'].includes(location.hash)) run++; });
})();
