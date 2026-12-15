/* Rabbit Hole Discover: following aesthetics, the welcome step and the Discover feed.
 *
 * Pages: #discover (For you)   #discover/following   #discover/new   #welcome
 *
 * Discover mixes several aesthetics' live feeds. Each pick comes from one "lane", in the
 * proportions the founder sets in Studio (site_settings.feed_weights):
 *   interests  - aesthetics you follow, or from interests you chose
 *   adjacent   - aesthetics sharing Aesthetics Wiki categories with ones you follow or love
 *   new        - an aesthetic you haven't seen this session
 *   editorial  - stored discoveries marked editorial (none yet, so its share goes to the rest)
 *   unexpected - something from outside your interests
 * Visitors, and members who switch personalization off, get only the last three.
 * Every card says why it's there. Nothing here is invented: when a lane has nothing real to
 * offer, its share goes to the others.
 *
 * Follows, "not for me" marks and interests are private (Row Level Security, migration 0004). */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT;
  const APP = () => window.RH_APP;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => APP().slug(s);
  const INTERESTS = {
    art_history: 'Art history', fashion: 'Fashion', architecture: 'Architecture', music: 'Music', graphic_design: 'Graphic design',
    internet_culture: 'Internet culture', interior_design: 'Interior design', subcultures: 'Subcultures', nature: 'Nature'
  };
  const DEFAULT_WEIGHTS = { interests: 45, adjacent: 25, new: 15, editorial: 10, unexpected: 5 };
  const KINDS = ['image', 'music', 'video', 'text', 'fact', 'quote'];

  // ---------- this person's marks ----------
  const M = { loaded: false, marks: new Map(), interests: [], personalize: true, onboarded: false };
  async function loadMarks(force) {
    const acc = ACC();
    if (M.loaded && !force) return M;
    M.marks.clear(); M.interests = []; M.personalize = true; M.onboarded = false;
    const sb = await acc?.client().catch(() => null);
    if (sb && acc.session) {
      const [{ data }] = await Promise.all([sb.from('aesthetic_marks').select('aesthetic, title, kind, created_at').order('created_at', { ascending: false }), acc.refreshMe()]);
      for (const r of data || []) M.marks.set(r.aesthetic, r);
      M.interests = acc.me?.interests || []; M.personalize = acc.me?.personalize !== false; M.onboarded = !!acc.me?.onboarded_at;
    }
    M.loaded = true;
    return M;
  }
  const following = () => [...M.marks.values()].filter(m => m.kind === 'follow');
  const hidden = () => [...M.marks.values()].filter(m => m.kind === 'hide');

  async function setMark(title, kind) {
    const acc = ACC(), sb = await acc.client();
    if (!acc.session) { sessionStorage.setItem('rh-back', location.hash || '#'); location.hash = '#signin'; return false; }
    const a = slug(title);
    const r = kind
      ? await sb.from('aesthetic_marks').upsert({ user_id: acc.session.user.id, aesthetic: a, title, kind }, { onConflict: 'user_id,aesthetic' })
      : await sb.from('aesthetic_marks').delete().eq('user_id', acc.session.user.id).eq('aesthetic', a);
    if (r.error) { window.RH_LIBRARY?.toast?.(r.error.message); return false; }
    if (kind) M.marks.set(a, { aesthetic: a, title, kind, created_at: new Date().toISOString() }); else M.marks.delete(a);
    plan.near = null;   // neighbours depend on what you follow
    return true;
  }

  // ---------- Follow button on every aesthetic page ----------
  async function topicHeader(hero, title) {
    if (!hero) return;
    const cfg = await ACC()?.ready; if (!cfg?.enabled) return;
    await loadMarks();
    if (!hero.isConnected) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'follow';
    const draw = () => { const on = M.marks.get(slug(title))?.kind === 'follow'; b.textContent = on ? 'Following ✓' : 'Follow'; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', (on ? 'Following ' : 'Follow ') + title); };
    draw();
    b.onclick = async () => {
      const on = M.marks.get(slug(title))?.kind === 'follow';
      b.disabled = true;
      if (await setMark(title, on ? null : 'follow')) window.RH_LIBRARY?.toast?.(on ? `Stopped following ${title}.` : `Following ${title}. It will show up more in Discover.`);
      b.disabled = false; draw();
    };
    (hero.querySelector('.frame') || hero).appendChild(b);
  }

  // ---------- shared data ----------
  let groupsP = null;
  const groups = () => (groupsP ||= fetch('/api/directory?groups=1').then(r => r.ok ? r.json() : { groups: {} }).then(j => j.groups || {}).catch(() => ({})));
  async function weights() {
    try {
      const sb = await ACC()?.client();
      if (sb) { const { data } = await sb.from('site_settings').select('value').eq('key', 'feed_weights').maybeSingle(); if (data?.value) return { ...DEFAULT_WEIGHTS, ...data.value }; }
    } catch {}
    return DEFAULT_WEIGHTS;
  }
  const seen = (() => { try { return new Set(JSON.parse(sessionStorage.getItem('rh-seen') || '[]')); } catch { return new Set(); } })();
  const remember = t => { seen.add(t); try { sessionStorage.setItem('rh-seen', JSON.stringify([...seen].slice(-400))); } catch {} };
  const pickFrom = (list, r = Math.random) => list.length ? list[Math.floor(r() * list.length)] : null;

  // ---------- planning a page of Discover ----------
  const plan = { near: null, cursors: new Map(), editorial: null };
  // Finds the founder featured on aesthetic pages (Studio, or ★ Feature on a page).
  let editorialP = null;
  const editorial = () => (editorialP ||= fetch('/api/rh?action=editorial').then(r => r.ok ? r.json() : { items: [] }).then(j => j.items || []).catch(() => []));
  async function lanes(mode) {
    const names = await APP().getDirectory();
    const hiddenSet = new Set(hidden().map(m => m.aesthetic));
    const ok = t => t && !hiddenSet.has(slug(t)) && APP().flagOf(t) === 'ok';   // no blocked or sensitive suggestions
    const fol = following().map(m => m.title);
    const personal = M.personalize && ACC()?.session;
    if (mode === 'following') return { interests: { list: fol.filter(t => APP().flagOf(t) !== 'blocked'), why: t => 'you follow it' } };
    const g = await groups();
    const mine = personal ? M.interests.flatMap(k => (g[k] || []).map(t => [t, k])) : [];
    if (personal && !plan.near) {
      const base = [...fol, ...(ACC().me?.favorite_aesthetics || []).map(f => names.find(n => slug(n) === f)).filter(Boolean)].slice(0, 20);
      plan.near = base.length ? await fetch('/api/directory?near=' + encodeURIComponent(base.join('|'))).then(r => r.ok ? r.json() : { near: [] }).then(j => j.near || []).catch(() => []) : [];
    }
    const interestTitles = new Map(mine);
    const elsewhere = names.filter(n => !interestTitles.has(n) && !fol.includes(n));
    return {
      interests: personal ? { list: [...fol, ...mine.map(x => x[0])].filter(ok), why: t => fol.includes(t) ? 'you follow it' : 'you like ' + INTERESTS[interestTitles.get(t)].toLowerCase() } : null,
      adjacent: personal ? { list: (plan.near || []).map(n => n.title).filter(ok), why: t => 'near ' + ((plan.near || []).find(n => n.title === t)?.via || 'what you follow') } : null,
      new: { list: names.filter(n => ok(n) && !seen.has(n) && !fol.includes(n)), why: () => 'something new to you' },
      // Featured finds, grouped by the aesthetic they were featured on. Empty until something is featured.
      editorial: mode === 'foryou' ? await (async () => {
        const left = (await editorial()).filter(d => !plan.usedEditorial?.has(d.id));
        const byTitle = new Map();
        for (const d of left) { const t = names.find(n => slug(n) === d.aesthetic) || d.aesthetic.replace(/-/g, ' '); if (ok(t) || fol.includes(t)) byTitle.set(t, d.aesthetic); }
        return byTitle.size ? { list: [...byTitle.keys()], why: () => 'featured by Rabbit Hole', slugOf: t => byTitle.get(t) } : null;
      })() : null,
      unexpected: { list: (personal && M.interests.length ? elsewhere : names).filter(ok), why: () => 'a surprise' }
    };
  }
  // Choose `n` aesthetics for the next page, in proportion to the weights of lanes that have content.
  async function nextPicks(mode, n) {
    const L = await lanes(mode), w = await weights();
    const live = Object.entries(L).filter(([, v]) => v && v.list.length);
    if (!live.length) return [];
    const total = live.reduce((s, [k]) => s + (mode === 'following' ? 1 : Number(w[k]) || 0), 0) || 1;
    const picks = [], used = new Set();
    for (let i = 0; i < n * 4 && picks.length < n; i++) {
      let r = Math.random() * total, lane = live[0];
      for (const x of live) { r -= mode === 'following' ? 1 : Number(w[x[0]]) || 0; if (r <= 0) { lane = x; break; } }
      const t = pickFrom(lane[1].list);
      if (!t || used.has(t)) continue;
      if (plan.cursors.get(t) === false) continue;   // this aesthetic's feed has run out
      used.add(t); picks.push({ title: t, why: lane[1].why(t), lane: lane[0] });
    }
    return picks;
  }
  // A few good items from one aesthetic: pictures first, then a song, video or fact.
  async function itemsFor(pick) {
    if (pick.lane === 'editorial') {
      plan.usedEditorial ||= new Set();
      const s = slug(pick.title);
      const take = (await editorial()).filter(d => d.aesthetic === s && !plan.usedEditorial.has(d.id)).slice(0, 2);
      take.forEach(d => plan.usedEditorial.add(d.id));
      return take.map(d => ({ ...window.RH_LIBRARY.asCard(d), id: 'de-' + d.id, _from: { title: pick.title, why: pick.why } }));
    }
    const cur = plan.cursors.get(pick.title) || null;
    const page = await APP().liveFeed(pick.title, cur);
    plan.cursors.set(pick.title, page.next || false);
    remember(pick.title);
    const usable = (page.items || []).filter(it => KINDS.includes(it.kind) && !it.lead);
    const pics = usable.filter(it => it.kind === 'image'), rest = usable.filter(it => it.kind !== 'image');
    const take = [...pics.slice(0, 2), ...rest.slice(0, 2)];
    for (const it of take) { it._from = { title: page.topic?.display || pick.title, why: pick.why }; it.id = 'dx-' + (it.id || Math.random().toString(36).slice(2)); }
    return take;
  }

  // ---------- #discover ----------
  let run = 0;
  async function discoverPage(mode = 'foryou') {
    const my = ++run;
    const acc = ACC(), cfg = await acc?.ready;
    await loadMarks(true);
    if (my !== run) return;
    const signed = !!acc?.session;
    const tabs = [['foryou', 'For you', '#discover'], ['following', 'Following', '#discover/following']];
    if (cfg?.enabled) tabs.push(['new', 'Newly saved', '#discover/new'], ['editorial', 'Editorial', '#editorial']);
    const prompt = signed && !M.onboarded && !following().length && !M.interests.length
      ? '<p class="say info dprompt">Tell Rabbit Hole what you like and this feed will lean that way. <a href="#welcome">Pick your interests</a> · it takes a minute and you can skip it.</p>'
      : !signed && cfg?.enabled ? '<p class="muted dprompt">A fresh mix of aesthetics. <a href="#signin">Sign in</a> to follow the ones you love.</p>' : '';
    $('#app').innerHTML = `<section class="acct wrap library discover"><h1 tabindex="-1">Discover</h1>
      <p class="lede">A mix from many aesthetics, refreshed every visit. Each card says why it’s here.</p>${prompt}
      <nav class="dtabs" aria-label="Discover feeds">${tabs.map(([k, label, href]) => `<a href="${href}" ${k === mode ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
      <div class="dfilter" role="group" aria-label="Show"><span>Show:</span>${[['', 'Everything'], ['image', 'Pictures'], ['music', 'Music'], ['video', 'Video'], ['words', 'Facts and words']].map(([k, l]) => `<button type="button" data-only="${k}" aria-pressed="${k === '' ? 'true' : 'false'}">${l}</button>`).join('')}</div>
      <div class="shelfwrap"><div id="dfeed" class="dfeed"></div></div>
      <p class="sentinel" id="dmore" role="status">Finding things for you…</p></section>`;
    $('#app h1').focus({ preventScroll: true }); scrollTo(0, 0);
    const box = $('#dfeed');
    document.querySelectorAll('.dfilter button').forEach(b => b.onclick = () => {
      document.querySelectorAll('.dfilter button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      box.dataset.only = b.dataset.only;
    });
    box.addEventListener('click', onFeedClick);
    // People you follow (js/people.js): their newest posts, above the aesthetics you follow.
    const people = mode === 'following' && signed ? await window.RH_PEOPLE?.followingStrip(box.closest('.shelfwrap')) || 0 : 0;
    // Open Archives requests that match this member (js/archives.js). Doesn't hold up the feed.
    if (mode === 'foryou' && signed) window.RH_ARCHIVES?.discoverStrip(box.closest('.shelfwrap'));
    if (my !== run) return;
    if (mode === 'following' && !following().length) {
      if (people) { $('#dmore').innerHTML = 'Follow aesthetics too (press <b>Follow</b> on any rabbit hole) and more will show up here.'; return; }
      $('#dmore').innerHTML = signed ? 'You don’t follow any aesthetics yet. Open any rabbit hole and press <b>Follow</b>, or <a href="#welcome">pick a few now</a>.' : '<a href="#signin">Sign in</a> to follow aesthetics.';
      return;
    }
    let loading = false, pageNo = 0, empty = 0, offset = 0;
    const fp = new Set();
    const more = async () => {
      if (loading || my !== run) return;
      loading = true; $('#dmore').textContent = 'Finding more…';
      let added = 0;
      if (mode === 'new') {
        const sb = await acc.client().catch(() => null);
        if (!sb) { $('#dmore').textContent = 'This feed needs accounts to be switched on.'; obs.disconnect(); loading = false; return; }
        const { data } = await sb.from('discoveries').select('*').eq('status', 'published').order('created_at', { ascending: false }).range(offset, offset + 23);
        offset += 24;
        const cards = (data || []).map(d => ({ ...window.RH_LIBRARY.asCard(d), _from: null }));
        if (my !== run) return;
        if (cards.length) { APP().mountCards(box, cards, { each: viaLine }); added = cards.length; }
        if ((data || []).length < 24) { $('#dmore').textContent = offset === 24 && !added ? 'Nothing has been saved yet. Press Save on anything in a rabbit hole and it shows up here.' : 'That’s everything saved so far.'; obs.disconnect(); loading = false; return; }
      } else {
        const picks = await nextPicks(mode, mode === 'following' ? 4 : 6);
        await Promise.all(picks.map(async p => {
          try {
            const items = (await itemsFor(p)).filter(it => !it.fp || !fp.has(it.fp));
            items.forEach(it => it.fp && fp.add(it.fp));
            if (my !== run || !items.length) return;
            APP().mountCards(box, shuffle(items), { each: viaLine });
            added += items.length;
          } catch {}
        }));
      }
      if (my !== run) return;
      pageNo++; empty = added ? 0 : empty + 1;
      loading = false;
      if (empty >= 3) { $('#dmore').innerHTML = 'Couldn’t find more right now. <button type="button" class="btn quiet" id="dretry">Try again</button>'; $('#dretry').onclick = () => { empty = 0; more(); }; return; }
      $('#dmore').textContent = 'Loading more…';
      // Keep going if the page isn't full yet (or a filter hides most cards).
      requestAnimationFrame(() => { const r = $('#dmore')?.getBoundingClientRect(); if (r && r.top < innerHeight + 1200 && pageNo < 40) more(); });
    };
    const obs = new IntersectionObserver(es => { if (my !== run) return obs.disconnect(); if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '1200px 0px' });
    obs.observe($('#dmore'));
    more();
  }
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // "Why you see this", under each card.
  function viaLine(el, it) {
    const f = it?._from; if (!f) return;
    const p = document.createElement('p'); p.className = 'via';
    p.innerHTML = `<a href="#t-${esc(slug(f.title))}" data-title="${esc(f.title)}">${esc(f.title)}</a> <span>· ${esc(f.why)}</span>${ACC()?.session ? ` <button type="button" class="nfm" data-title="${esc(f.title)}" aria-label="Show less of ${esc(f.title)}">Not for me</button>` : ''}`;
    el.appendChild(p);
  }
  async function onFeedClick(e) {
    const b = e.target.closest('.nfm'); if (!b) return;
    const title = b.dataset.title;
    if (!(await setMark(title, 'hide'))) return;
    document.querySelectorAll('#dfeed .card').forEach(c => { if (c._item?._from?.title === title) c.remove(); });
    toastUndo(`You won’t see ${title} in Discover. Change this any time in Settings.`, async () => { await setMark(title, null); });
  }
  function toastUndo(msg, undo) {
    let t = $('#rh-toast');
    if (!t) { t = document.createElement('p'); t.id = 'rh-toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); }
    t.innerHTML = `${esc(msg)} <button type="button">Undo</button>`;
    t.classList.add('on', 'act'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on', 'act'), 7000);
    t.querySelector('button').onclick = async () => { await undo(); t.classList.remove('on', 'act'); window.RH_LIBRARY?.toast?.('Undone.'); };
  }

  // ---------- #welcome: the optional first step ----------
  async function welcomePage() {
    const acc = ACC(), sb = await acc.needSignIn(); if (!sb) return;
    await loadMarks(true);
    const chosen = new Set(M.interests), follow = new Set(following().map(m => m.title));
    acc.page('What are you into?', `<p class="lede">Tap the pictures you like, and Discover will lean that way while still showing you new things. You don’t need to know what anything is called. Everything here is optional and private, and you can change it later in Settings.</p>
      <section class="panel" aria-labelledby="h-pics"><h2 id="h-pics">Tap the pictures you like</h2>
        <ul class="ptiles" id="ptiles" aria-busy="true"><li class="muted">Finding pictures…</li></ul>
        <details class="ptopics"${chosen.size ? ' open' : ''}><summary>Prefer words? Pick topics</summary>
        <ul class="pick" id="ints">${Object.entries(INTERESTS).map(([k, l]) => `<li><button type="button" data-k="${k}" aria-pressed="${chosen.has(k)}">${l}</button></li>`).join('')}</ul>
        <p class="muted"><small>Topics come from the Aesthetics Wiki’s own categories. Pictures you tap choose them too.</small></p></details></section>
      <section class="panel" aria-labelledby="h-fol"><h2 id="h-fol">Aesthetics to follow</h2>
        <p class="muted" id="sugnote">Choose interests above to see suggestions, or search for any aesthetic.</p>
        <ul class="pick" id="sugs"></ul>
        <div class="row"><button type="button" class="btn quiet" id="shuffle" hidden>Show others</button></div>
        <div class="row favs"><label class="field"><span>Search</span><input id="wq" list="wopts" autocomplete="off" placeholder="e.g. Vaporwave"></label><button type="button" class="btn quiet" id="wadd">Follow</button></div><datalist id="wopts"></datalist>
      </section>
      <p class="say" role="status" aria-live="polite"></p>
      <div class="row"><button type="button" class="btn" id="wdone">Done</button> <button type="button" class="btn quiet" id="wskip">Skip for now</button></div>`, true);
    // Buttons work at once; suggestions and search fill in as the lists arrive.
    let names = [], g = {}, sugs = [];
    APP().getDirectory().then(n => { names = n; if ($('#wopts')) $('#wopts').innerHTML = n.map(x => `<option value="${esc(x)}">`).join(''); });
    groups().then(x => { g = x; if ($('#sugs')) syncTopics(); });
    const drawSugs = () => {
      const pool = [...new Set([...chosen].flatMap(k => g[k] || []))].filter(t => !follow.has(t));
      sugs = shuffle(pool).slice(0, 18);
      const list = [...follow, ...sugs];
      $('#sugs').innerHTML = list.map(t => `<li><button type="button" data-t="${esc(t)}" aria-pressed="${follow.has(t)}">${esc(t)}</button></li>`).join('');
      $('#sugnote').hidden = list.length > 0; $('#shuffle').hidden = !pool.length;
    };
    drawSugs();
    // Picture tiles: one picture from each aesthetic in For You's starter set (api/feed.js ?start=1).
    // A tap teaches this browser's For You (js/foryou.js, RH_TASTE) and picks the topics that
    // aesthetic belongs to; its name shows once tapped.
    const manual = new Set(chosen), tapped = new Map();
    const syncTopics = () => {
      chosen.clear(); manual.forEach(k => chosen.add(k));
      for (const t of tapped.keys()) for (const [k, list] of Object.entries(g)) if (INTERESTS[k] && list.includes(t)) chosen.add(k);
      $('#ints')?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(chosen.has(b.dataset.k))));
      drawSugs();
    };
    fetch('/api/feed?start=1', { headers: { Accept: 'application/json' } }).then(r => r.ok ? r.json() : { pages: [] }).catch(() => ({ pages: [] })).then(j => {
      const box = $('#ptiles'); if (!box) return;
      const tiles = (j.pages || []).map(({ title, page }) => ({ title, it: (page?.items || []).find(i => i.kind === 'image' && APP().safeUrl(i.url, APP().IMG_HOSTS)) }))
        .filter(x => x.it && APP().flagOf(x.title) === 'ok').slice(0, 16);
      box.removeAttribute('aria-busy');
      if (!tiles.length) { box.innerHTML = '<li class="muted">No pictures right now. Pick topics below instead.</li>'; box.nextElementSibling.open = true; return; }
      box.innerHTML = tiles.map((x, i) => `<li><button type="button" class="ptile" data-i="${i}" aria-pressed="false"><img src="${esc(APP().safeUrl(x.it.url, APP().IMG_HOSTS))}" alt="${esc(APP().cleanTitle(x.it.title) || 'A picture')}" loading="lazy" referrerpolicy="no-referrer"><span class="ptn" hidden>${esc(x.title)}</span></button></li>`).join('');
      // A picture that won't load goes; if none do, the topic words take over.
      box.querySelectorAll('img').forEach(im => im.addEventListener('error', () => {
        im.closest('li')?.remove();
        if (!box.querySelector('.ptile')) { box.innerHTML = '<li class="muted">No pictures right now. Pick topics below instead.</li>'; box.nextElementSibling.open = true; }
      }, { once: true }));
      box.onclick = e => {
        const b = e.target.closest('.ptile'); if (!b) return;
        const x = tiles[b.dataset.i], on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(on)); b.querySelector('.ptn').hidden = !on;
        if (on) { tapped.set(x.title, true); window.RH_TASTE?.learn(x.title, 4); } else { tapped.delete(x.title); window.RH_TASTE?.learn(x.title, -4); }
        syncTopics();
      };
    });
    $('#ints').onclick = e => { const b = e.target.closest('button'); if (!b) return; const k = b.dataset.k; manual.has(k) ? manual.delete(k) : manual.add(k); syncTopics(); };
    $('#sugs').onclick = e => { const b = e.target.closest('button'); if (!b) return; const t = b.dataset.t; follow.has(t) ? follow.delete(t) : follow.add(t); b.setAttribute('aria-pressed', String(follow.has(t))); };
    $('#shuffle').onclick = drawSugs;
    const add = async () => {
      const v = $('#wq').value.trim(); if (!v) return;
      if (!names.length) names = await APP().getDirectory();
      const t = names.find(n => n.toLowerCase() === v.toLowerCase());
      if (!t) return acc.say($('#app .acct'), 'Pick a name from the list, so it matches an aesthetic page.');
      follow.add(t); $('#wq').value = ''; drawSugs();
    };
    $('#wadd').onclick = add; $('#wq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    const finish = async save => {
      const me = acc.session.user.id, box = $('#app .acct');
      box.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const v = { onboarded_at: new Date().toISOString(), ...(save ? { interests: [...chosen] } : {}) };
      const { error } = await sb.from('profiles').update(v).eq('id', me);
      if (!error && save) {
        const before = new Set(following().map(m => m.title));
        const add = [...follow].filter(t => !before.has(t)).map(t => ({ user_id: me, aesthetic: slug(t), title: t, kind: 'follow' }));
        const drop = [...before].filter(t => !follow.has(t)).map(slug);
        if (add.length) { const r = await sb.from('aesthetic_marks').upsert(add, { onConflict: 'user_id,aesthetic' }); if (r.error) { box.querySelectorAll('button').forEach(b => { b.disabled = false; }); return acc.say(box, r.error.message); } }
        if (drop.length) await sb.from('aesthetic_marks').delete().eq('user_id', me).in('aesthetic', drop);
      }
      if (error) { box.querySelectorAll('button').forEach(b => { b.disabled = false; }); return acc.say(box, error.message); }
      M.loaded = false; plan.near = null; await acc.refreshMe();
      location.hash = '#discover';
    };
    $('#wdone').onclick = () => finish(true);
    $('#wskip').onclick = () => finish(false);
  }

  // ---------- Settings: "Your Discover feed" ----------
  async function settingsPanel(box, sb) {
    await loadMarks(true);
    if (!box.isConnected) return;
    const acc = ACC();
    const draw = () => {
      const fol = following(), hid = hidden();
      box.innerHTML = `<h2 id="h-feed">Your Discover feed</h2>
        <label class="check"><input type="checkbox" id="pers" ${M.personalize ? 'checked' : ''}> <span>Personalize Discover using what I follow and my interests. Untick for the same mix everyone sees.</span></label>
        <h3>Interests</h3><ul class="pick" id="sints">${Object.entries(INTERESTS).map(([k, l]) => `<li><button type="button" data-k="${k}" aria-pressed="${M.interests.includes(k)}">${l}</button></li>`).join('')}</ul>
        <h3>Following</h3>${fol.length ? `<ul class="chips plain" id="sfol">${fol.map(m => `<li><a href="#t-${esc(m.aesthetic)}" data-title="${esc(m.title)}">${esc(m.title)}</a> <button type="button" class="x" data-t="${esc(m.title)}" aria-label="Stop following ${esc(m.title)}">×</button></li>`).join('')}</ul>` : '<p class="muted">Nothing yet. Press <b>Follow</b> on any aesthetic page, or <a href="#welcome">pick some here</a>.</p>'}
        <h3>Not for me</h3>${hid.length ? `<ul class="chips plain" id="shid">${hid.map(m => `<li><span>${esc(m.title)}</span> <button type="button" class="x" data-t="${esc(m.title)}" aria-label="Show ${esc(m.title)} again">×</button></li>`).join('')}</ul>` : '<p class="muted">Nothing hidden.</p>'}
        <p><button type="button" class="btn quiet" id="sreset">Reset recommendations</button> <small class="muted">Clears your interests, your “not for me” marks and what this browser learned from your taps. Aesthetics you follow stay.</small></p>
        <p class="say" role="status" aria-live="polite"></p>`;
      const me = acc.session.user.id;
      const saveProfile = async v => { const { error } = await sb.from('profiles').update(v).eq('id', me); if (error) acc.say(box, error.message); else { Object.assign(M, 'interests' in v ? { interests: v.interests } : {}, 'personalize' in v ? { personalize: v.personalize } : {}); plan.near = null; acc.say(box, 'Saved.', 'ok'); } };
      box.querySelector('#pers').onchange = e => saveProfile({ personalize: e.target.checked });
      box.querySelector('#sints').onclick = async e => {
        const b = e.target.closest('button'); if (!b) return;
        const set = new Set(M.interests); set.has(b.dataset.k) ? set.delete(b.dataset.k) : set.add(b.dataset.k);
        b.setAttribute('aria-pressed', String(set.has(b.dataset.k)));
        await saveProfile({ interests: [...set] });
      };
      box.querySelectorAll('#sfol .x, #shid .x').forEach(b => b.onclick = async () => { if (await setMark(b.dataset.t, null)) { draw(); acc.say(box, 'Saved.', 'ok'); } });
      box.querySelector('#sreset').onclick = async () => {
        if (!confirm('Clear your interests, “not for me” marks and what this browser learned?')) return;
        window.RH_TASTE?.clear();
        const r = await sb.from('aesthetic_marks').delete().eq('user_id', me).eq('kind', 'hide');
        if (r.error) return acc.say(box, r.error.message);
        hidden().forEach(m => M.marks.delete(m.aesthetic));
        await saveProfile({ interests: [] }); draw(); acc.say(box, 'Recommendations reset.', 'ok');
      };
    };
    draw();
  }

  // ---------- routing ----------
  const ROUTES = { discover: () => discoverPage('foryou'), 'discover/following': () => discoverPage('following'), 'discover/new': () => discoverPage('new'), welcome: welcomePage };
  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => !!ROUTES[h] || !!prev?.match(h),
    render: h => { if (!ROUTES[h]) { run++; return prev.render(h); } return ROUTES[h](); }
  };
  // Leaving Discover for any other page stops its loading.
  addEventListener('hashchange', () => { if (!/^#discover/.test(location.hash)) run++; });

  window.RH_DISCOVER = { topicHeader, settingsPanel, loadMarks, lanes, weights, editorial, setMark, marks: () => M, interests: INTERESTS, reset: () => { M.loaded = false; plan.near = null; plan.cursors.clear(); } };
})();
