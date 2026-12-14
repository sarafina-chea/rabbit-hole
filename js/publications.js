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

  const api = async (action, body) => {
    const s = ACC()?.session;
    const r = await fetch('/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: 'Something went wrong' }));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { problems: j.problems || [j.error], status: r.status });
    return j;
  };

  // ---------- loading ----------
  let cache = null, cacheAt = 0;
  async function stage() {
    const cfg = await ACC()?.ready; if (!cfg?.enabled) return 1;
    const r = await fetch(cfg.url + '/rest/v1/site_settings?select=value&key=eq.foryou_stage', { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }).then(x => x.ok ? x.json() : []).catch(() => []);
    const n = parseInt(String(r?.[0]?.value ?? '1').replace(/"/g, ''), 10);
    return n >= 1 && n <= 4 ? n : 1;
  }
  const isAdmin = () => ACC()?.role?.role === 'admin';
  const SELECT = 'id,format,origin,author,title,dek,body,cover_url,cover_alt,links,source,attribution,license,aesthetics,aesthetic_titles,concept,status,feed_eligible,is_seed,preview_only,published_at,retired_at,publication_images(id,position,url,file_path,alt,caption,credit,license,source_url,width,height,own_work)';
  async function query(path, body) {
    const acc = ACC(), cfg = await acc?.ready; if (!cfg?.enabled) return null;
    // A saved sign-in may still be loading: wait for it, so admins see what they should.
    try { if (!acc.session && Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))) await acc.client(); } catch {}
    // Signed in: read with their own sign-in (their own drafts; admins also see demos). Otherwise a plain request.
    if (acc.session) {
      const sb = await acc.client();
      const token = (await sb.auth.getSession()).data.session?.access_token;
      if (token) return fetch(cfg.url + path, { method: body ? 'POST' : 'GET', headers: { apikey: cfg.key, Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(r => r.ok ? r.json() : null).catch(() => null);
    }
    return fetch(cfg.url + path, { method: body ? 'POST' : 'GET', headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(r => r.ok ? r.json() : null).catch(() => null);
  }

  // ---------- upvotes (migration 0022) ----------
  // Counts are public; who upvoted is private. Members can't upvote their own posts.
  const myVotes = new Set();
  const meId = () => ACC()?.session?.user?.id || null;
  async function withVotes(list) {
    const ids = list.map(p => p.id).filter(id => UUID.test(id));
    if (!ids.length) return list;
    const [counts, mine] = await Promise.all([
      query('/rest/v1/rpc/publication_vote_counts', { ids: ids.slice(0, 500) }),
      meId() ? query('/rest/v1/publication_votes?select=publication_id&user_id=eq.' + meId() + '&publication_id=in.(' + ids.slice(0, 300).join(',') + ')') : null
    ]);
    const n = new Map((counts || []).map(c => [c.publication_id, c.votes]));
    for (const p of list) p._votes = n.get(p.id) || 0;
    for (const v of mine || []) myVotes.add(v.publication_id);
    return list;
  }
  function voteButton(p) {
    if (p.status && p.status !== 'published') return '';
    const n = p._votes || 0, own = meId() && p.author === meId(), on = myVotes.has(p.id);
    if (own) return `<span class="pub-votes">${n} ${n === 1 ? 'upvote' : 'upvotes'}</span>`;
    return `<button type="button" class="pub-vote" data-vote="${esc(p.id)}" aria-pressed="${on}"><span aria-hidden="true">▲</span> <span class="n">${n}</span><span class="sr-only"> ${n === 1 ? 'upvote' : 'upvotes'}. Upvote ${esc(p.title || p.concept || FORMAT[p.format]?.label || 'this post')}</span></button>`;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('.pub-vote'); if (!b) return;
    e.preventDefault();
    const acc = ACC(), id = b.dataset.vote;
    if (!acc?.session) { sessionStorage.setItem('rh-back', location.hash); location.hash = '#signin'; return; }
    const sb = await acc.client(), on = b.getAttribute('aria-pressed') === 'true';
    const all = document.querySelectorAll(`.pub-vote[data-vote="${id}"]`);
    const set = (pressed, d) => all.forEach(x => { x.setAttribute('aria-pressed', String(pressed)); const c = x.querySelector('.n'); c.textContent = Math.max(0, Number(c.textContent) + d); });
    set(!on, on ? -1 : 1); b.disabled = true;
    const { error } = on ? await sb.from('publication_votes').delete().eq('publication_id', id).eq('user_id', acc.session.user.id)
                         : await sb.from('publication_votes').insert({ publication_id: id, user_id: acc.session.user.id });
    b.disabled = false;
    if (error && !/duplicate/i.test(error.message)) { set(on, on ? 1 : -1); window.RH_LIBRARY?.toast?.('Couldn’t save your upvote. Please try again.'); return; }
    on ? myVotes.delete(id) : myVotes.add(id);
  });

  // ---------- how posts are ordered (docs/FORYOU-CREATIVE.md, "How posts are ranked") ----------
  // Upvotes count, but with diminishing returns (the 10th upvote adds less than the 1st), and
  // newness fades by half every three days, so a good new post can reach people quickly and an
  // old one with many upvotes doesn't stay on top forever.
  const ageHours = p => Math.max(0, (Date.now() - new Date(p.published_at || p.created_at || Date.now())) / 36e5);
  const hot = p => Math.log2(1 + (p._votes || 0)) * 0.6 + 1.5 * Math.pow(0.5, ageHours(p) / 72);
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
    await withVotes(list);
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
  const pics = p => (p.publication_images || []).slice().sort((a, b) => a.position - b.position).filter(i => i._private ? /^https:\/\//.test(i.url) : imgUrl(i.url));
  const coverOf = p => imgUrl(p.cover_url) ? { url: p.cover_url, alt: p.cover_alt || '' } : (pics(p)[0] || null);
  const img = (i, cls = '') => `<img class="${cls}" src="${esc(i._private ? i.url : imgUrl(i.url))}" alt="${esc(i.alt || '')}" loading="lazy" decoding="async"${i.width && i.height ? ` width="${i.width}" height="${i.height}"` : ''}>`;

  // ---------- the card, as For You shows it ----------
  // Colour is never the only signal: every card names its format in words.
  function card(p) {
    const r = cardBody(p);
    if (r.html) r.html += `<div class="pub-foot">${voteButton(p)}</div>`;
    return r;
  }
  function cardBody(p) {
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
    await withVotes([p]);
    const mine = !!meId() && p.author === meId();
    // Pictures still waiting for review are private: the author (and editors) see them through short-lived links.
    if ((p.publication_images || []).some(i => !i.url && i.file_path) && ACC()?.session) {
      const urls = (await api('pub-media', { id: p.id }).catch(() => null))?.urls || {};
      for (const i of p.publication_images) if (!i.url && urls[i.id]) { i.url = urls[i.id]; i._private = true; }
    }
    const f = FORMAT[p.format], cover = coverOf(p), ps = pics(p);
    const notPublic = p.status !== 'published' ? `${p.review_note && mine && ['changes_requested', 'rejected', 'removed'].includes(p.status) ? `<p class="say warn"><b>The editors said:</b> ${esc(p.review_note)}</p>` : ''}<p class="pub-state">Only you${isAdmin() ? ' and the editors' : ''} can see this: it’s <b>${esc({ draft: 'a draft', pending: 'waiting for review', changes_requested: 'waiting for your changes', rejected: 'not accepted', removed: 'taken down' }[p.status] || p.status)}</b>.</p>` : '';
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
      <p class="pub-actions">${voteButton(p)}<button type="button" class="btn quiet" id="pubshare">Share</button> <span class="say" role="status" aria-live="polite"></span>
        ${mine && p.status !== 'removed' ? `<a class="btn quiet" href="#share/edit/${esc(p.id)}">Edit</a> <a class="btn quiet" href="#my-posts">Your posts</a>` : ''}
        ${!mine && p.status === 'published' && p.origin === 'member' ? window.RH_REPORTS?.thingButton('publication', p.id, heading) || '' : ''}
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

  // A grid of post cards (profiles and the Posts page).
  const tiles = list => list.length ? `<div class="pub-tiles">${list.map(p => { const c = card(p); return `<article class="card fy-card pub-tile ${c.tone}" data-fmt="${esc(p.format)}">${c.html}</article>`; }).join('')}</div>` : '';

  // A picture that won't load is taken out (a collage closes up around it) instead of leaving a gap.
  const dropBroken = root => root.querySelectorAll('.pub-tile img').forEach(i => i.addEventListener('error', () => {
    const col = i.closest('.pub-collage'), fig = i.closest('.fy-media');
    (fig || i).remove();
    if (col) { const n = col.querySelectorAll('img').length; n ? (col.className = 'pub-collage n' + n) : col.remove(); }
  }, { once: true }));

  // ---------- a member's profile: their published posts (js/account.js calls this) ----------
  async function profile(p, box, sb, mine) {
    const sec = box.querySelector('#pposts'); if (!sec) return;
    const rows = await query('/rest/v1/publications?select=' + SELECT + '&author=eq.' + p.id + '&origin=eq.member&status=eq.published&order=published_at.desc&limit=100');
    if (!Array.isArray(rows)) { sec.remove(); return; }
    await withVotes(rows);
    for (const r of rows) r._who = { username: p.username, display_name: p.display_name };
    const total = rows.reduce((n, r) => n + (r._votes || 0), 0);
    if (!rows.length && !mine) { sec.remove(); return; }
    sec.hidden = false;
    sec.innerHTML = `<h2 id="h-pposts">${mine ? 'Your posts' : 'Posts'}</h2>
      ${rows.length ? `<p class="muted">${rows.length} ${rows.length === 1 ? 'post' : 'posts'} · ${total} ${total === 1 ? 'upvote' : 'upvotes'}</p>` : ''}
      ${mine ? `<p><a class="btn" href="#contribute">Share something</a> <a class="btn quiet" href="#my-posts">Drafts and posts waiting for review</a></p>` : ''}
      ${tiles(rows) || (mine ? '<p class="muted">Nothing published yet. Takes, Edits, Finds, Originals and Manifestos you share appear here once the editors publish them.</p>' : '')}`;
    dropBroken(sec);
  }

  // ---------- #posts: everyone's posts, popular or new ----------
  async function postsPage(how) {
    const app = $('#app');
    app.innerHTML = '<p class="wrap muted">Loading…</p>';
    const sort = how === 'new' ? 'new' : 'popular';
    const { list } = await forFeed();
    const shown = list.filter(p => p.origin !== 'demo').slice();
    shown.sort(sort === 'new' ? (a, b) => new Date(b.published_at) - new Date(a.published_at) : (a, b) => hot(b) - hot(a));
    app.innerHTML = `<section class="wrap pubposts" aria-labelledby="ppsh">
      <h1 id="ppsh" tabindex="-1">Posts</h1>
      <p class="lede">Takes, Edits, Finds, Originals and Manifestos from members and Rabbit Hole Editorial.</p>
      <p class="row"><a class="btn" href="#contribute">Share something</a></p>
      <nav class="dtabs" aria-label="Order"><a href="#posts"${sort === 'popular' ? ' aria-current="page"' : ''}>Popular</a><a href="#posts/new"${sort === 'new' ? ' aria-current="page"' : ''}>New</a></nav>
      ${sort === 'popular' ? '<p class="muted">Popular mixes upvotes with how new a post is, so new posts get a fair chance.</p>' : ''}
      <h2 class="sr-only">${sort === 'new' ? 'Newest posts' : 'Popular posts'}</h2>
      ${tiles(shown) || '<p class="muted">No posts yet. Be the first: <a href="#contribute">share something</a>.</p>'}</section>`;
    dropBroken(app);
    document.title = 'Posts · Rabbit Hole';
    $('#ppsh').focus({ preventScroll: true }); scrollTo(0, 0);
  }

  const prev = window.RH_EXTRA_ROUTES;
  const mineRoute = h => (/^p-/.test(h) && UUID.test(h.slice(2))) || h === 'posts' || h === 'posts/new';
  window.RH_EXTRA_ROUTES = {
    match: h => mineRoute(h) || !!prev?.match(h),
    render: h => !mineRoute(h) ? prev.render(h) : h.startsWith('posts') ? postsPage(h.slice(6)) : page(h.slice(2))
  };
  window.RH_PUBLICATIONS = { forFeed, card, format, FORMAT, EDITORIAL, hot, profile, query, withVotes, api, excerpt, reset: () => { cache = null; } };
})();
