/* Rabbit Hole: editorial sections (migration 0016).
 *
 *   #editorial   every section with something in it: Discovery of the Week, Through Their Eyes,
 *                Forgotten Worlds, Sounds from the Rabbit Hole, From the Archives, Hidden Gems.
 *
 * Also a "From the editors" block on the home page. Everything here is picked by the founder in
 * Studio → Editorial, with a short note. A section with nothing in it isn't shown, and there is
 * no filler: if nothing has been picked, the home page looks as it did before. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP, LIB = () => window.RH_LIBRARY;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SECTIONS = {
    discovery_week: ['Discovery of the Week', 'One find worth your time this week.'],
    through_their_eyes: ['Through Their Eyes', 'How members of Rabbit Hole see the aesthetics they love.'],
    forgotten_worlds: ['Forgotten Worlds', 'Aesthetics that deserve more attention.'],
    sounds: ['Sounds from the Rabbit Hole', 'Music and video to fall into.'],
    from_archives: ['From the Archives', 'History behind the looks.'],
    hidden_gems: ['Hidden Gems', 'Things few people have found yet.']
  };

  let cache = null, cacheAt = 0;
  async function load() {
    if (cache && Date.now() - cacheAt < 120000) return cache;
    const acc = ACC(); const cfg = await acc?.ready; if (!cfg?.enabled) return {};
    // Picks are public, so this is a plain request: visitors who aren't signed in never load the
    // sign-in library just to see the home page.
    const data = await fetch(cfg.url + '/rest/v1/rpc/editorial_now', { method: 'POST', body: '{}',
      headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' } })
      .then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (!Array.isArray(data)) return {};
    const groups = {};
    for (const r of data || []) if (r.item) (groups[r.section] ||= []).push(r);
    cache = groups; cacheAt = Date.now();
    return groups;
  }

  const note = r => r.note ? `<p class="enote">${esc(r.note)}</p>` : '';
  // Non-find picks: a tile that links to the aesthetic, collection or member.
  function tile(r) {
    const x = r.item;
    if (r.target === 'aesthetic') return `<li class="etile"><a href="#t-${esc(x.slug)}" data-title="${esc(x.title)}"><b>${esc(x.title)}</b></a>${note(r)}</li>`;
    if (r.target === 'collection') {
      const cover = x.cover && APP().safeUrl(x.cover, APP().IMG_HOSTS);
      return `<li class="etile">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<a href="#c-${esc(x.id)}"><b>${esc(x.title)}</b></a>
        <small>A collection by <a href="#u-${esc(x.owner)}">${esc(x.owner_name || '@' + x.owner)}</a> · ${x.items} ${x.items === 1 ? 'find' : 'finds'}</small>${note(r)}</li>`;
    }
    if (r.target === 'member') return `<li class="etile"><a href="#u-${esc(x.username)}"><b>${esc(x.display_name || '@' + x.username)}</b></a>${x.bio ? `<small>${esc(x.bio.slice(0, 160))}</small>` : ''}${note(r)}</li>`;
    return '';
  }
  // One section: finds are drawn as cards (with their own credits and buttons); the rest as tiles.
  function section(key, rows, headingTag = 'h2') {
    const [title, sub] = SECTIONS[key];
    const finds = rows.filter(r => r.target === 'discovery'), others = rows.filter(r => r.target !== 'discovery');
    const el = document.createElement('section'); el.className = 'esec e-' + key; el.setAttribute('aria-labelledby', 'h-e-' + key);
    el.innerHTML = `<${headingTag} id="h-e-${key}" class="subh">${title}</${headingTag}><p class="muted esub">${sub}</p>
      ${finds.length ? `<div class="enotes">${finds.filter(r => r.note).map(r => `<p class="enote"><b>${esc(r.item.title)}:</b> ${esc(r.note)}</p>`).join('')}</div><div class="shelfwrap"><div class="efeed"></div></div>` : ''}
      ${others.length ? `<ul class="etiles">${others.map(tile).join('')}</ul>` : ''}`;
    return { el, finds };
  }
  function mount({ el, finds }, opts) {
    if (finds.length && LIB()?.asCard) APP().mountCards(el.querySelector('.efeed'), finds.map(r => LIB().asCard(r.item)), opts);
  }

  async function page() {
    const acc = ACC();
    acc.page('From the editors', '<p class="lede">Picked by hand by Rabbit Hole, with a note on why.</p><div id="esecs"><p class="muted">Loading…</p></div>', true);
    $('#app .acct').classList.add('library');
    const groups = await load(), box = $('#esecs'); if (!box) return;
    const keys = Object.keys(SECTIONS).filter(k => groups[k]?.length);
    box.innerHTML = keys.length ? '' : '<p class="muted">Nothing has been picked yet. Have a look at <a href="#discover">Discover</a> instead.</p>';
    for (const k of keys) { const s = section(k, groups[k]); box.append(s.el); mount(s, k === 'discovery_week' ? { cols: 1 } : undefined); }
  }

  // The home page: Discovery of the Week and one or two other sections, only if picked.
  async function lobby(token) {
    const groups = await load();
    const head = document.querySelector('#app .lobby .shelf-head');
    if (!head || token !== APP().token()) return;
    const keys = Object.keys(SECTIONS).filter(k => groups[k]?.length);
    if (!keys.length) return;
    const wrap = document.createElement('section'); wrap.className = 'elobby'; wrap.setAttribute('aria-labelledby', 'h-elobby');
    wrap.innerHTML = `<div class="shelf-head"><h2 id="h-elobby">From the editors</h2><a class="more" href="#editorial">See all →</a></div>`;
    head.before(wrap);
    for (const k of keys.slice(0, 3)) {
      const s = section(k, groups[k].slice(0, k === 'discovery_week' ? 1 : 6), 'h3');
      wrap.append(s.el); mount(s, k === 'discovery_week' ? { cols: 1 } : undefined);
    }
  }

  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => h === 'editorial' || !!prev?.match(h),
    render: h => h === 'editorial' ? page() : prev.render(h)
  };
  window.RH_EDITORIAL = { lobby, SECTIONS, reset: () => { cache = null; } };
})();
