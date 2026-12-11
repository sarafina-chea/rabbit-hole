/* Rabbit Hole: connections between aesthetics and the map (migration 0015).
 *
 *   #map/<aesthetic>       the aesthetic in the middle, the aesthetics connected to it around it,
 *                          and theirs further out. Each line says how they're connected. A plain
 *                          list of the same connections sits under the drawing.
 *   #connect/<aesthetic>   suggest a connection (members); admins add one straight away.
 *
 * On an aesthetic's page (js/pages.js): a "Connections" card, and links to the map and the form.
 * Suggestions are reviewed in Studio → Connections; the member is told the outcome. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KINDS = {
    influence: 'Influence', shared_origins: 'Shared origins', visual_similarity: 'Looks alike', fashion: 'Fashion',
    art: 'Art', music: 'Music', architecture: 'Architecture', typography: 'Typography', materials: 'Materials',
    palette: 'Colour palette', internet_subculture: 'Neighbouring internet subculture'
  };
  const slug = s => APP().slug(s);

  // How a connection reads from one side. Influence has a direction; the others don't.
  function phrase(c, from) {
    const other = c.a === from ? { s: c.b, t: c.b_title } : { s: c.a, t: c.a_title };
    let how = KINDS[c.kind] || c.kind;
    if (c.kind === 'influence') how = c.a === from ? 'Influenced' : 'Influenced by';
    return { other, how };
  }
  const srcLink = c => { const u = c.source && APP().safeUrl(c.source); return u ? ` <a class="fsrc" href="${esc(u)}" target="_blank" rel="noopener noreferrer">source</a>` : ''; };
  const basis = c => `<span class="fk ${c.basis === 'documented' ? 'doc' : 'int'}">${c.basis === 'documented' ? 'Documented' : 'Interpretation'}</span>`;

  // ---------- on an aesthetic's page ----------
  // The card for the feed (drawn by app.js as a "links" card), and the two links in the hero.
  function card(slugNow, list) {
    if (!list?.length) return null;
    return { id: 'pconn-' + slugNow, kind: 'links', heading: 'Connections', style: 'related',
      links: list.slice(0, 12).map(c => { const { other, how } = phrase(c, slugNow); return { title: other.t, blurb: `${how}: ${c.explanation}` }; }) };
  }
  // "Suggest a connection" asks visitors to sign in first, like "Suggest an edit".
  function heroLinks(hero, slugNow) {
    if (!hero) return;
    const m = document.createElement('a'); m.className = 'pmap'; m.href = '#map/' + slugNow; m.textContent = 'See the map';
    const s = document.createElement('a'); s.className = 'pconnect'; s.href = '#connect/' + slugNow; s.textContent = 'Suggest a connection';
    hero.append(m, s);
  }

  // ---------- #map/<slug> ----------
  async function mapPage(center) {
    const acc = ACC(); const cfg = await acc?.ready;
    const sb = cfg?.enabled ? await acc.client().catch(() => null) : null;
    if (!sb) return acc.page('Map', '<p class="lede">The map isn’t available right now.</p>');
    const { data, error } = await sb.rpc('connection_graph', { slug: center });
    if (error) return acc.page('Map', '<p class="lede">The map isn’t set up yet.</p>');
    const edges = data || [];
    const titles = new Map();
    for (const c of edges) { titles.set(c.a, c.a_title); titles.set(c.b, c.b_title); }
    const names = await APP().getDirectory().catch(() => []);
    const title = titles.get(center) || names.find(n => slug(n) === center) || center.replace(/-/g, ' ');
    const direct = edges.filter(c => c.a === center || c.b === center);
    acc.page('Map: ' + title, `<p class="lede">How ${esc(title)} connects to other aesthetics. Choose any name on the map to move to it, or open its rabbit hole from the list.</p>
      <p><a href="#t-${esc(center)}" data-title="${esc(title)}">← Back to ${esc(title)}</a>${acc.session ? ` · <a href="#connect/${esc(center)}">Suggest a connection</a>` : ''}</p>
      ${direct.length ? `<div class="cmap" id="cmap"></div>` : `<p class="muted">No connections yet. ${acc.session ? `<a href="#connect/${esc(center)}">Suggest the first one</a>.` : '<a href="#signin">Sign in</a> to suggest one.'}</p>`}
      ${direct.length ? `<h2 class="subh">Connections of ${esc(title)}</h2><ul class="clist">${direct.map(c => { const { other, how } = phrase(c, center); return `<li>
        <p><b>${esc(how)}</b> · <a href="#t-${esc(other.s)}" data-title="${esc(other.t)}">${esc(other.t)}</a> <a class="muted small" href="#map/${esc(other.s)}">(map)</a></p>
        <p>${basis(c)} ${esc(c.explanation)}${srcLink(c)}${c.credit ? ` <span class="muted small">Suggested by <a href="#u-${esc(c.credit)}">@${esc(c.credit)}</a></span>` : ''}</p></li>`; }).join('')}</ul>` : ''}`, true);
    $('#app .acct').classList.add('library');
    if (direct.length) draw($('#cmap'), center, title, edges, titles);
  }

  // The drawing: the centre, a ring of direct connections, and their own connections further out.
  function draw(box, center, title, edges, titles) {
    const W = 900, H = 640, cx = W / 2, cy = H / 2;
    const ring1 = [...new Set(edges.filter(c => c.a === center || c.b === center).map(c => c.a === center ? c.b : c.a))];
    const pos = new Map([[center, [cx, cy]]]);
    const r1 = Math.min(210, 90 + ring1.length * 14);
    ring1.forEach((s, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / ring1.length; pos.set(s, [cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)]); });
    // Outer ring: grouped by the inner aesthetic they hang off, fanned out around it.
    const outer = new Map();
    for (const c of edges) for (const [x, y] of [[c.a, c.b], [c.b, c.a]]) if (ring1.includes(x) && !pos.has(y) && !outer.has(y)) outer.set(y, x);
    const kids = new Map(); for (const [y, x] of outer) { if (!kids.has(x)) kids.set(x, []); kids.get(x).push(y); }
    for (const [x, ys] of kids) {
      const [px, py] = pos.get(x), base = Math.atan2(py - cy, px - cx), spread = Math.min(1.1, .32 * ys.length);
      ys.slice(0, 8).forEach((y, j) => { const a = base + (ys.length === 1 ? 0 : -spread / 2 + j * spread / (Math.min(ys.length, 8) - 1)); pos.set(y, [cx + (r1 + 150) * Math.cos(a), cy + (r1 + 150) * Math.sin(a)]); });
    }
    const shown = edges.filter(c => pos.has(c.a) && pos.has(c.b));
    const node = s => {
      const [x, y] = pos.get(s), t = titles.get(s) || s, main = s === center, inner = ring1.includes(s);
      const label = t.length > 22 ? t.slice(0, 21) + '…' : t;
      return `<a href="#map/${esc(s)}" class="cnode ${main ? 'main' : inner ? 'inner' : 'outer'}" aria-label="${esc(t)}${main ? ' (centre)' : ''}"><title>${esc(t)}</title>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${main ? 12 : inner ? 8 : 5}"></circle>
        <text x="${x.toFixed(1)}" y="${(y + (main ? 30 : inner ? 24 : 18)).toFixed(1)}" text-anchor="middle">${esc(label)}</text></a>`;
    };
    // Fit the drawing to what's on it (labels need room on every side).
    const xs = [...pos.values()].map(p => p[0]), ys = [...pos.values()].map(p => p[1]);
    const vx = Math.min(...xs) - 110, vy = Math.min(...ys) - 40, vw = Math.max(...xs) - Math.min(...xs) + 220, vh = Math.max(...ys) - Math.min(...ys) + 90;
    box.innerHTML = `<svg viewBox="${vx.toFixed(0)} ${vy.toFixed(0)} ${vw.toFixed(0)} ${vh.toFixed(0)}" style="max-width:${Math.max(380, vw).toFixed(0)}px" role="group" aria-label="Map of aesthetics connected to ${esc(title)}">
      ${shown.map(c => { const [x1, y1] = pos.get(c.a), [x2, y2] = pos.get(c.b), near = c.a === center || c.b === center;
        const lab = near ? `<text class="clabel" x="${((x1 + x2) / 2 + 6).toFixed(1)}" y="${((y1 + y2) / 2 + 4).toFixed(1)}" aria-hidden="true">${esc(c.kind === 'influence' ? 'influence' : (KINDS[c.kind] || '').toLowerCase())}</text>` : '';
        return `<line class="cedge ${near ? 'near' : ''} k-${esc(c.kind)}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"><title>${esc(c.a_title)} – ${esc(c.b_title)}: ${esc(KINDS[c.kind])}</title></line>${lab}`; }).join('')}
      ${[...pos.keys()].filter(s => s !== center).map(node).join('')}${node(center)}</svg>
      <p class="muted small">${ring1.length} direct connection${ring1.length === 1 ? '' : 's'}${outer.size ? `, and ${Math.min(outer.size, [...kids.values()].reduce((n, v) => n + Math.min(v.length, 8), 0))} more one step further` : ''}. Choose a name to move the map to it.</p>`;
  }

  // ---------- #connect/<slug> ----------
  async function connectPage(from) {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    if (!acc.me || !acc.role) await acc.refreshMe?.();
    const names = await APP().getDirectory().catch(() => []);
    const fromTitle = names.find(n => slug(n) === from);
    if (!fromTitle) return acc.page('Suggest a connection', '<p class="lede">That aesthetic wasn’t found.</p>');
    if (!acc.me?.username) return acc.page('Suggest a connection', `<p class="lede">Choose a username first, so your suggestion can be credited to you.</p><p><a class="btn" href="#settings">Go to Settings</a></p>`);
    const admin = acc.role?.role === 'admin';
    acc.page('Suggest a connection', `<p class="lede">How is <b>${esc(fromTitle)}</b> connected to another aesthetic? ${admin ? 'As an admin, yours is published straight away.' : 'The founder reviews every suggestion. If it’s accepted, it appears on both pages and the map, credited to you.'}</p>
      <form id="cnf" class="cform" novalidate>
        <label class="field"><span>Connected to</span><input name="other" list="cnlist" required autocomplete="off" placeholder="Type an aesthetic"><datalist id="cnlist">${names.slice(0, 3000).map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
        <label class="field"><span>How</span><select name="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <fieldset class="only-influence"><legend>Which way?</legend>
          <label class="opt"><input type="radio" name="dir" value="from" checked> ${esc(fromTitle)} influenced the other</label>
          <label class="opt"><input type="radio" name="dir" value="to"> The other influenced ${esc(fromTitle)}</label></fieldset>
        <label class="field"><span>Explain the connection (10–400 characters, shown publicly)</span><textarea name="explanation" rows="3" maxlength="400" required></textarea></label>
        <fieldset><legend>Is it documented?</legend>
          <label class="opt"><input type="radio" name="basis" value="interpretation" checked> It’s my reading (interpretation)</label>
          <label class="opt"><input type="radio" name="basis" value="documented"> It’s documented, and I have a source</label></fieldset>
        <label class="field only-doc"><span>Source</span><input name="source" type="url" maxlength="500" placeholder="https://…"></label>
        <div class="say" role="status" aria-live="polite"></div>
        <p><button class="btn" type="submit">${admin ? 'Add connection' : 'Send suggestion'}</button> <a class="btn quiet" href="#t-${esc(from)}" data-title="${esc(fromTitle)}">Cancel</a></p>
      </form>`);
    const f = $('#cnf'), out = f.querySelector('.say');
    const sync = () => { f.querySelector('.only-influence').hidden = f.kind.value !== 'influence'; f.querySelector('.only-doc').hidden = f.basis.value !== 'documented'; };
    f.addEventListener('change', sync); sync();
    const sayIt = (m, k = 'error') => { out.className = 'say ' + k; out.textContent = m; };
    f.onsubmit = async e => {
      e.preventDefault();
      const t = f.other.value.trim(), other = names.find(n => n.toLowerCase() === t.toLowerCase());
      if (!other) return sayIt(`“${t}” isn’t in the aesthetics list. Pick one of the suggestions.`);
      if (slug(other) === from) return sayIt('Choose a different aesthetic.');
      const ex = f.explanation.value.trim();
      if (ex.length < 10) return sayIt('Explain the connection in a sentence or two (at least 10 characters).');
      const src = f.source.value.trim();
      if (f.basis.value === 'documented' && !/^https:\/\/\S+$/.test(src)) return sayIt('A documented connection needs a source link starting with https://.');
      const flip = f.kind.value === 'influence' && f.dir.value === 'to';
      const [a, at, b, bt] = flip ? [slug(other), other, from, fromTitle] : [from, fromTitle, slug(other), other];
      const row = { a, a_title: at, b, b_title: bt, kind: f.kind.value, explanation: ex, basis: f.basis.value, source: f.basis.value === 'documented' ? src : null,
        ...(admin ? {} : { status: 'pending', suggested_by: acc.session.user.id }) };
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      const { error } = await sb.from('aesthetic_connections').insert(row);
      btn.disabled = false;
      if (error) return sayIt(/already there|duplicate|unique/i.test(error.message) ? 'That connection is already there or waiting for review.' : error.message);
      f.outerHTML = `<p class="say ok" role="status">${admin ? 'Added. It’s on both pages and the map now.' : 'Thank you! Your suggestion is waiting for review. You’ll get a notification when it’s decided.'}</p>
        <p><a class="btn" href="#t-${esc(from)}" data-title="${esc(fromTitle)}">Back to ${esc(fromTitle)}</a> <a class="btn quiet" href="#contribute/mine">Your contributions</a></p>`;
    };
  }

  // ---------- "Your contributions": your suggested connections ----------
  async function mineList(sb, me) {
    const { data, error } = await sb.from('aesthetic_connections').select('id, a_title, b_title, kind, explanation, status, review_note, created_at').eq('suggested_by', me).order('created_at', { ascending: false }).limit(100);
    if (error || !data?.length) return '';
    const ST = { pending: ['Waiting for review', 'info'], published: ['Accepted', 'ok'], declined: ['Not accepted', 'error'] };
    return `<h2 class="subh">Suggested connections</h2><ul class="sublist conns">${data.map(c => `<li data-cid="${esc(c.id)}"><div><b>${esc(c.a_title)} – ${esc(c.b_title)}</b> <span class="pill ${ST[c.status][1]}">${ST[c.status][0]}</span><br>
      <small class="muted">${esc(KINDS[c.kind])} · ${esc(c.explanation)}</small>${c.review_note ? `<p class="revnote"><b>Reviewer:</b> ${esc(c.review_note)}</p>` : ''}
      ${c.status === 'pending' ? '<p class="acts"><button type="button" class="btn quiet cwd">Withdraw</button></p>' : ''}</div></li>`).join('')}</ul>`;
  }
  function wire(sb, again) {
    document.querySelectorAll('.conns .cwd').forEach(b => b.onclick = async () => {
      if (!confirm('Withdraw this suggestion?')) return;
      const { error } = await sb.from('aesthetic_connections').delete().eq('id', b.closest('li').dataset.cid);
      if (error) return alert(error.message);
      again();
    });
  }

  const prev = window.RH_EXTRA_ROUTES;
  const mine = h => /^(map|connect)\/[a-z0-9-]{1,120}$/.test(h);
  window.RH_EXTRA_ROUTES = {
    match: h => mine(h) || !!prev?.match(h),
    render: h => !mine(h) ? prev.render(h) : h.startsWith('map/') ? mapPage(h.slice(4)) : connectPage(h.slice(8))
  };
  window.RH_CONNECTIONS = { card, heroLinks, mineList, wire, KINDS };
})();
