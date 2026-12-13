/* Rabbit Hole: publications (migration 0021; docs/FORYOU-CREATIVE.md §3, §12, §14).
 *
 *   #p-<id>   a publication's own page: a Take, Edit, Find, Original or Manifesto.
 *
 * Also gives For You its publication cards (RH_PUBLICATIONS.cards and .card). Only what the
 * database lets this person see is shown: published publications for everyone; labelled demos
 * only for admins, and only while For You is in its private-preview stage (foryou_stage = 1).
 * Nothing is invented: no counts, likes or comments are shown, because none exist yet.
 *
 * Body text is plain words with light formatting, written in Studio:
 *   a blank line starts a new paragraph · "## " starts a subheading · "> " a quotation
 *   **bold** · *italic* · [words](https://address)
 */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const FORMAT = {
    take:      { label: 'Take',      plain: 'an opinion' },
    edit:      { label: 'Edit',      plain: 'a curated selection' },
    find:      { label: 'Find',      plain: 'something worth seeing' },
    original:  { label: 'Original',  plain: 'something they made' },
    manifesto: { label: 'Manifesto', plain: 'a new idea for an aesthetic' }
  };
  const EDITORIAL = new Set(['editorial', 'external', 'archive', 'demo']);

  // ---------- links and pictures are checked like everywhere else ----------
  const linkUrl = u => APP()?.safeUrl(u) || '';                       // any https address
  const imgUrl = u => APP()?.safeUrl(u, APP().IMG_HOSTS) || '';       // only known picture hosts
  const ext = (u, label) => { const s = linkUrl(u); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener noreferrer nofollow">${label}<span class="sr-only"> (opens another site)</span></a>` : esc(label); };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

  // ---------- light formatting ----------
  function inline(s) {
    let h = esc(s);
    h = h.replace(/\[([^\]\n]{1,200})\]\((https:\/\/[^\s)]{1,1000})\)/g, (m, t, u) => { const s2 = linkUrl(u.replace(/&amp;/g, '&')); return s2 ? `<a href="${esc(s2)}" target="_blank" rel="noopener noreferrer nofollow">${t}</a>` : t; });
    h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return h;
  }
  function format(body) {
    return String(body || '').replace(/\r/g, '').split(/\n{2,}/).map(b => b.trim()).filter(Boolean).map(b => {
      if (/^## /.test(b)) return `<h2>${inline(b.slice(3))}</h2>`;
      if (/^> /.test(b)) return `<blockquote><p>${inline(b.replace(/^> ?/gm, ''))}</p></blockquote>`;
      return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
    }).join('');
  }
  const plainText = s => String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*#>]/g, '').replace(/\s+/g, ' ').trim();
  const excerpt = (s, n) => { const t = plainText(s); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; };

  // ---------- loading ----------
  let cache = null, cacheAt = 0;
  async function stage() {
    const cfg = await ACC()?.ready; if (!cfg?.enabled) return 1;
    const r = await fetch(cfg.url + '/rest/v1/site_settings?select=value&key=eq.foryou_stage', { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }).then(x => x.ok ? x.json() : []).catch(() => []);
    const n = parseInt(String(r?.[0]?.value ?? '1').replace(/"/g, ''), 10);
    return n >= 1 && n <= 4 ? n : 1;
  }
  const isAdmin = () => ACC()?.role?.role === 'admin';
  const SELECT = 'id,format,origin,author,title,dek,body,cover_url,cover_alt,links,source,attribution,license,aesthetics,aesthetic_titles,concept,status,feed_eligible,is_seed,preview_only,published_at,retired_at,publication_images(id,position,url,alt,caption,credit,license,source_url,width,height)';
  async function query(path) {
    const acc = ACC(), cfg = await acc?.ready; if (!cfg?.enabled) return null;
    // A saved sign-in may still be loading: wait for it, so admins see what they should.
    try { if (!acc.session && Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))) await acc.client(); } catch {}
    // Admins read with their own sign-in (so they also see demos); everyone else with a plain request.
    if (acc.session && isAdmin()) {
      const sb = await acc.client();
      const token = (await sb.auth.getSession()).data.session?.access_token;
      if (token) return fetch(cfg.url + path, { headers: { apikey: cfg.key, Authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null).catch(() => null);
    }
    return fetch(cfg.url + path, { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }).then(r => r.ok ? r.json() : null).catch(() => null);
  }
  async function authors(rows) {
    const ids = [...new Set(rows.filter(p => p.origin === 'member').map(p => p.author))].filter(id => UUID.test(id));
    if (!ids.length) return new Map();
    const list = await query('/rest/v1/profiles?select=id,username,display_name&id=in.(' + ids.join(',') + ')') || [];
    return new Map(list.map(p => [p.id, p]));
  }
  // Publications For You may show, newest first, with their authors. Cached for two minutes.
  async function forFeed() {
    if (cache && Date.now() - cacheAt < 120000) return cache;
    const [rows, st] = await Promise.all([
      query('/rest/v1/publications?select=' + SELECT + '&status=eq.published&feed_eligible=is.true&retired_at=is.null&order=published_at.desc&limit=300'),
      stage()
    ]);
    if (!Array.isArray(rows)) return (cache = { list: [], stage: st, ready: false });
    // Demos: only for admins, and only in the private preview. The database already hides them from everyone else.
    const list = rows.filter(p => p.origin !== 'demo' || (isAdmin() && st === 1));
    const who = await authors(list);
    for (const p of list) p._who = who.get(p.author) || null;
    cache = { list, stage: st, ready: true }; cacheAt = Date.now();
    return cache;
  }

  // ---------- who wrote it ----------
  function byline(p, linked = true) {
    if (p.origin === 'member') {
      const u = p._who;
      if (!u?.username) return 'A Rabbit Hole member';
      const name = esc(u.display_name || '@' + u.username);
      return linked ? `<a href="#u-${esc(u.username)}">${name}</a>` : name;
    }
    if (p.origin === 'external') {
      const s = p.source || {};
      const orig = [s.platform, s.author].filter(Boolean).map(esc).join(', ');
      return `Rabbit Hole Editorial${orig ? ` · from ${orig}` : ''}`;
    }
    if (p.origin === 'archive') return 'Rabbit Hole Editorial · from the archive';
    return 'Rabbit Hole Editorial';
  }
  const demoTag = p => p.origin === 'demo' ? '<span class="pub-demo">Demo · not real community content</span>' : '';
  const pics = p => (p.publication_images || []).slice().sort((a, b) => a.position - b.position).filter(i => imgUrl(i.url));
  const coverOf = p => imgUrl(p.cover_url) ? { url: p.cover_url, alt: p.cover_alt || '' } : (pics(p)[0] || null);
  const img = (i, cls = '') => `<img class="${cls}" src="${esc(imgUrl(i.url))}" alt="${esc(i.alt || '')}" loading="lazy" decoding="async"${i.width && i.height ? ` width="${i.width}" height="${i.height}"` : ''}>`;

  // ---------- the card, as For You shows it ----------
  // Colour is never the only signal: every card names its format in words.
  function card(p) {
    const f = FORMAT[p.format], href = '#p-' + p.id, title = p.title || '';
    const label = `<p class="fy-label">${f.label}${EDITORIAL.has(p.origin) ? ' · Editorial' : ''}</p>${demoTag(p)}`;
    const by = `<p class="fy-meta pub-by">${byline(p, false)}</p>`;
    const cover = coverOf(p);
    switch (p.format) {
      case 'take': {
        const tone = EDITORIAL.has(p.origin) ? 'pub-peri' : 'pub-custard';
        return { tone, html: `<a class="pub-link" href="${href}"><div class="fy-pad">${label}
          ${title ? `<h3 class="pub-head">${esc(title)}</h3>` : ''}<p class="pub-text">${esc(excerpt(p.dek || p.body, title ? 180 : 260))}</p>${by}</div></a>` };
      }
      case 'manifesto':
        return { tone: 'pub-red', html: `<a class="pub-link" href="${href}"><div class="fy-pad">${label}
          <h3 class="pub-head">${esc(p.concept)}</h3>${title && title !== p.concept ? `<p class="pub-sub">${esc(title)}</p>` : ''}<p class="pub-text">${esc(excerpt(p.dek || p.body, 160))}</p>${by}</div></a>` };
      case 'edit': {
        const ps = pics(p).slice(0, 4);
        return { tone: 'pub-plain', html: `<a class="pub-link" href="${href}"><div class="pub-collage n${ps.length}">${ps.map(i => img(i)).join('')}</div>
          <div class="fy-cap">${label}<h3 class="pub-head">${esc(title)}</h3>${p.dek ? `<p class="pub-text">${esc(excerpt(p.dek, 140))}</p>` : ''}${by}</div></a>` };
      }
      case 'original':
        return { tone: 'pub-plain', html: `<a class="pub-link" href="${href}">${cover ? `<div class="fy-media">${img(cover)}</div>` : ''}
          <div class="fy-cap">${label}${title ? `<h3 class="pub-head">${esc(title)}</h3>` : ''}${p.dek ? `<p class="pub-text">${esc(excerpt(p.dek, 140))}</p>` : ''}${by}</div></a>` };
      case 'find': {
        const where = host(p.source?.url || p.links?.[0]?.url || '');
        return { tone: 'pub-plain', html: `<a class="pub-link" href="${href}">${cover ? `<div class="fy-media">${img(cover)}</div>` : ''}
          <div class="${cover ? 'fy-cap' : 'fy-pad'}">${label}<h3 class="pub-head">${esc(title || where)}</h3>${p.dek || p.body ? `<p class="pub-text">${esc(excerpt(p.dek || p.body, 160))}</p>` : ''}
          <p class="fy-meta">${where ? esc(where) + ' · ' : ''}${byline(p, false)}</p></div></a>` };
      }
    }
    return { tone: 'pub-plain', html: '' };
  }

  // ---------- the publication's own page ----------
  async function page(id) {
    const app = $('#app');
    app.innerHTML = '<p class="wrap muted">Loading…</p>';
    const rows = await query('/rest/v1/publications?select=' + SELECT + '&id=eq.' + id);
    const p = Array.isArray(rows) ? rows[0] : null;
    if (!p || (p.origin === 'demo' && !isAdmin())) {
      app.innerHTML = `<section class="wrap pubpage"><h1 tabindex="-1">Not found</h1><p>This post doesn’t exist, or it isn’t public. <a href="#discover">Back to For you</a></p></section>`;
      $('#app h1').focus(); return;
    }
    p._who = (await authors([p])).get(p.author) || null;
    const f = FORMAT[p.format], cover = coverOf(p), ps = pics(p);
    const notPublic = p.status !== 'published' ? `<p class="pub-state">Only you${isAdmin() ? ' and the editors' : ''} can see this: it’s <b>${esc({ draft: 'a draft', pending: 'waiting for review', changes_requested: 'waiting for your changes', rejected: 'not accepted', removed: 'taken down' }[p.status] || p.status)}</b>.</p>` : '';
    const heading = p.format === 'manifesto' ? (p.concept || p.title) : (p.title || (p.format === 'take' ? excerpt(p.body, 70) : f.label));
    const s = p.source || {};
    const sourceBox = p.source ? `<aside class="pub-source" aria-labelledby="pubsrc"><h2 id="pubsrc">The original</h2>
      <p>${ext(s.url, esc(s.title || host(s.url)))}${s.platform ? ' on ' + esc(s.platform) : ''}${s.author ? ', by ' + esc(s.author) : ''}.</p>
      <p class="muted">Rabbit Hole Editorial’s words are above; the original author’s are at the link. They aren’t a Rabbit Hole member and didn’t write anything here.</p></aside>` : '';
    const links = (p.links || []).filter(l => linkUrl(l.url));
    const gallery = (p.format === 'edit' || p.format === 'original') ? ps.filter(i => !cover || i.url !== cover.url || p.format === 'edit') : ps.slice(1);
    app.innerHTML = `<article class="wrap pubpage pub-${esc(p.format)}" aria-labelledby="pubh">
      <header class="pub-top">
        <p class="pub-kind"><span class="pub-badge">${f.label}</span> <span class="muted">${f.plain}</span>${demoTag(p)}</p>
        <h1 id="pubh" tabindex="-1">${esc(heading)}</h1>
        ${p.format === 'manifesto' && p.title && p.title !== p.concept ? `<p class="pub-dek">${esc(p.title)}</p>` : ''}
        ${p.dek ? `<p class="pub-dek">${esc(p.dek)}</p>` : ''}
        <p class="pub-byline">By ${byline(p)}${p.published_at ? ` · <time datetime="${esc(p.published_at)}">${esc(new Date(p.published_at).toLocaleDateString(undefined, { dateStyle: 'long' }))}</time>` : ''}</p>
        ${notPublic}
      </header>
      ${cover && p.format !== 'edit' ? `<figure class="pub-cover">${img(cover)}${cover.caption || cover.credit ? `<figcaption>${esc(cover.caption || '')}${credit(cover)}</figcaption>` : ''}</figure>` : ''}
      ${p.body ? `<div class="pub-body">${format(p.body)}</div>` : ''}
      ${gallery.length ? `<div class="pub-gallery ${p.format === 'edit' ? 'edit' : ''}">${gallery.map(i => `<figure>${img(i)}${i.caption || i.credit || i.license ? `<figcaption>${esc(i.caption || '')}${credit(i)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}
      ${sourceBox}
      ${links.length ? `<section class="pub-links" aria-labelledby="publinks"><h2 id="publinks">${p.format === 'find' ? 'Go and see it' : 'Links'}</h2><ul>${links.map(l => `<li>${ext(l.url, esc(l.label || host(l.url)))} <span class="muted">${esc(host(l.url))}</span></li>`).join('')}</ul></section>` : ''}
      ${p.attribution || p.license ? `<p class="pub-credit muted">${esc(p.attribution || '')}${p.license ? ' · ' + esc(p.license) : ''}</p>` : ''}
      ${(p.aesthetic_titles || []).length ? `<section class="pub-aes" aria-labelledby="pubaes"><h2 id="pubaes">Fall into</h2><p>${p.aesthetic_titles.map(t => `<a class="chip" href="#t-${esc(slug(t))}">${esc(t)}</a>`).join(' ')}</p></section>` : ''}
      <p class="pub-actions"><button type="button" class="btn quiet" id="pubshare">Share</button> <span class="say" role="status" aria-live="polite"></span>
        ${p.origin === 'member' && p._who?.username ? `<a class="btn quiet" href="#u-${esc(p._who.username)}">More from ${esc(p._who.display_name || '@' + p._who.username)}</a>` : ''}
        <a class="btn quiet" href="#discover">Back to For you</a></p>
    </article>`;
    // A picture that won't load leaves no empty gap; its caption and credit stay.
    app.querySelectorAll('.pubpage img').forEach(i => i.addEventListener('error', () => i.remove(), { once: true }));
    document.title = heading + ' · Rabbit Hole';
    $('#pubh').focus({ preventScroll: true }); scrollTo(0, 0);
    $('#pubshare').onclick = async () => {
      const url = location.origin + location.pathname + '#p-' + p.id, out = $('.pub-actions .say');
      try { if (navigator.share) { await navigator.share({ title: heading, url }); return; } await navigator.clipboard.writeText(url); out.textContent = 'Link copied.'; }
      catch { out.textContent = url; }
    };
  }
  function credit(i) {
    const bits = [i.credit, i.license].filter(Boolean).map(esc).join(', ');
    const src = i.source_url && linkUrl(i.source_url) ? ` <a href="${esc(linkUrl(i.source_url))}" target="_blank" rel="noopener noreferrer">source</a>` : '';
    return bits || src ? `<span class="pub-cr">${i.caption ? ' · ' : ''}${bits}${src}</span>` : '';
  }

  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => (/^p-/.test(h) && UUID.test(h.slice(2))) || !!prev?.match(h),
    render: h => (/^p-/.test(h) && UUID.test(h.slice(2))) ? page(h.slice(2)) : prev.render(h)
  };
  window.RH_PUBLICATIONS = { forFeed, card, format, FORMAT, EDITORIAL, reset: () => { cache = null; } };
})();
