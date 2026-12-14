/* Rabbit Hole Studio (studio.html).
 *
 * Hiding this page proves nothing: every action here is checked again by the database
 * (is_admin() in supabase/migrations/0001), which also requires two-step sign-in.
 * Everything shown is read live from the database; nothing is estimated or invented. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtBytes = n => n == null ? '—' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const when = t => t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const main = $('#main');
  let sb, me;

  const show = html => { main.innerHTML = html; main.focus({ preventScroll: true }); };
  const say = (el, msg, ok) => { el.textContent = msg; el.className = 'say ' + (ok ? 'ok' : 'error'); };

  async function start() {
    let cfg = { enabled: false };
    try { const r = await fetch('/api/rh?action=config'); if (r.ok) cfg = await r.json(); } catch {}
    if (!cfg.enabled) return show('<h1>Studio</h1><p>Accounts aren’t switched on for this site yet, so Studio is unavailable.</p>');
    await new Promise((ok, fail) => { const s = document.createElement('script'); s.src = '/vendor/supabase-2.120.0.js'; s.onload = ok; s.onerror = fail; document.head.appendChild(s); })
      .catch(() => show('<h1>Studio</h1><p>Couldn’t load the sign-in library.</p>'));
    if (!window.supabase) return;
    sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return show('<h1>Studio</h1><p>Please <a href="/#signin">sign in</a> first, then come back here.</p>');
    me = session.user;
    $('#who').textContent = me.email;
    const { data: role } = await sb.from('user_roles').select('role').eq('user_id', me.id).maybeSingle();
    if (role?.role !== 'admin') return show('<h1>Studio</h1><p>Studio is only for administrators.</p><p><a href="/">Back to Rabbit Hole</a></p>');
    if (!(await secondStep())) return;
    $('#tabs').hidden = false;
    addEventListener('hashchange', route);
    route();
  }

  // Admins need a code from their authenticator app (aal2) before the database lets them in.
  async function secondStep() {
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') return true;
    const { data: f } = await sb.auth.mfa.listFactors();
    const factor = (f?.totp || []).find(x => x.status === 'verified');
    if (!factor) {
      // The founder may have switched the requirement off in the database; try once.
      const t = await sb.rpc('admin_stats');
      if (!t.error) return true;
      show('<h1>Studio</h1><div class="box"><p><b>Two-step sign-in is required for Studio.</b></p><p>Set it up under <a href="/#settings">Your account → Sign-in and security</a>, then come back.</p></div>');
      return false;
    }
    return new Promise(resolve => {
      show(`<h1>Studio</h1><form class="box" id="f2"><label>Code from your authenticator app
        <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
        <p><button type="submit">Continue</button></p><p class="say" role="status" aria-live="polite"></p></form>`);
      const form = $('#f2'); form.code.focus();
      form.onsubmit = async e => {
        e.preventDefault();
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: form.code.value.trim() });
        if (error) return say(form.querySelector('.say'), 'That code didn’t work. Try the newest one.');
        resolve(true);
      };
    });
  }

  const VIEWS = { overview, beta, review, reports, edits, connections, editorial, publications, switches, invites, members, recognition, archives, discoveries, pages, aesthetics, log };

  // ---------- Recognition (migration 0012) ----------
  // Founding contributors (once per person) and featured contributors for an aesthetic, each
  // with a short public reason. Always chosen by a person, never automatic (the spec).
  const slugOf = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  async function recognition(arg, msg = '') {
    const { data: rows, error } = await sb.from('recognitions').select('*').order('created_at', { ascending: false }).limit(500);
    if (error) return show('<h1>Recognition</h1><p class="muted">Run migration 0012 to switch this on.</p>');
    const ids = [...new Set(rows.map(r => r.user_id))];
    const people = ids.length ? must(await sb.from('profiles').select('id, username, display_name').in('id', ids)) : [];
    const who = id => people.find(p => p.id === id);
    show(`<h1>Recognition</h1>
      <p class="muted">Name people for the quality of what they share, not how much. <b>Founding contributor</b> can be given once per person; <b>featured contributor</b> is for one aesthetic. The reason is shown publicly on their profile, and they get a notification.</p>
      <form class="stack box wide" id="rform">
        <label>Username <input type="text" name="username" required pattern="@?[a-z0-9_]{3,30}" placeholder="e.g. mae_s"></label>
        <fieldset><legend>Recognition</legend>
          <label class="inline"><input type="radio" name="kind" value="featured" checked> Featured contributor for an aesthetic</label>
          <label class="inline"><input type="radio" name="kind" value="founding"> Founding contributor of Rabbit Hole</label></fieldset>
        <label id="raes">Aesthetic <input type="text" name="aesthetic" placeholder="e.g. Cottagecore"></label>
        <label>Reason (shown publicly, 5–300 characters) <textarea name="reason" rows="2" maxlength="300" required></textarea></label>
        <div><button type="submit">Give recognition</button></div>
        <p class="say" role="status" aria-live="polite">${esc(msg)}</p>
      </form>
      <h2>Given so far</h2>
      ${rows.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Person</th><th>Recognition</th><th>Reason</th><th>Given</th><th></th></tr></thead><tbody>${rows.map(r => { const p = who(r.user_id); return `<tr>
        <td>${p ? `<a href="/#u-${esc(p.username)}">@${esc(p.username)}</a>` : '<span class="muted">(no username)</span>'}</td>
        <td>${r.kind === 'founding' ? 'Founding contributor' : (r.kind === 'archive' ? 'Open Archives · ' : 'Featured · ') + esc(r.aesthetic_title)}</td><td>${esc(r.reason)}</td>
        <td>${esc(new Date(r.created_at).toLocaleDateString())}</td><td><button type="button" class="quiet" data-del="${esc(r.id)}">Remove</button></td></tr>`; }).join('')}</tbody></table></div>`
        : '<p class="muted">Nobody yet.</p>'}`);
    if (msg) $('#rform .say').className = 'say ok';
    const f = $('#rform');
    const sync = () => { $('#raes').hidden = f.kind.value !== 'featured'; };
    f.querySelectorAll('[name=kind]').forEach(i => i.onchange = sync); sync();
    f.onsubmit = async e => {
      e.preventDefault();
      const out = f.querySelector('.say');
      const name = f.username.value.trim().replace(/^@/, '').toLowerCase();
      const { data: p } = await sb.from('profiles').select('id, username').eq('username', name).maybeSingle();
      if (!p) return say(out, 'No member has that username.');
      const kind = f.kind.value, title = f.aesthetic.value.trim(), reason = f.reason.value.trim();
      if (reason.length < 5) return say(out, 'Write a short reason (at least 5 characters).');
      if (kind === 'featured' && !slugOf(title)) return say(out, 'Which aesthetic?');
      const row = { user_id: p.id, kind, reason, awarded_by: me.id, ...(kind === 'featured' ? { aesthetic: slugOf(title), aesthetic_title: title } : {}) };
      const { error: err } = await sb.from('recognitions').insert(row);
      if (err) return say(out, /duplicate|unique/i.test(err.message) ? (kind === 'founding' ? '@' + p.username + ' is already a founding contributor.' : '@' + p.username + ' is already featured for ' + title + '.') : err.message);
      recognition(null, 'Done. @' + p.username + ' will see it on their profile and in their notifications.');
    };
    main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Remove this recognition? It disappears from their profile.')) return;
      const { error: err } = await sb.from('recognitions').delete().eq('id', b.dataset.del);
      if (err) return alert(err.message);
      recognition(null, 'Removed.');
    });
  }

  // ---------- Open Archives (migration 0013) ----------
  // Requests for real gaps. Suggested gaps come from the database (aesthetics people follow
  // that have few discoveries). A request is filled only by a person choosing a published
  // contribution that answered it; that gives its contributor a recognition.
  const INTERESTS = { art_history: 'Art history', fashion: 'Fashion', architecture: 'Architecture', music: 'Music', graphic_design: 'Graphic design',
    internet_culture: 'Internet culture', interior_design: 'Interior design', subcultures: 'Subcultures', nature: 'Nature' };
  const WANTS = { any: 'Anything', upload: 'Pictures', link: 'Links (music, video, articles, books…)', knowledge: 'Knowledge (history, facts, with sources)' };
  const PRIORITY = { 1: 'Most wanted', 2: 'Wanted', 3: 'Nice to have' };
  const ASTATUS = { open: 'Open', fulfilled: 'Filled', closed: 'Closed' };
  async function archives(arg, msg = '') {
    const { data: rows, error } = await sb.from('open_archive_requests').select('*').order('status').order('priority').order('created_at', { ascending: false }).limit(300);
    if (error) return show('<h1>Open Archives</h1><p class="muted">Run migration 0013 to switch this on (docs/SETUP-ACCOUNTS.md, step 19).</p>');
    const [gaps, answers] = await Promise.all([
      sb.rpc('archive_gaps').then(r => r.data || []),
      rows.length ? sb.from('submissions').select('id, user_id, title, status, archive_id, discovery_id').in('archive_id', rows.map(r => r.id)).in('status', ['pending', 'changes_requested', 'published']).order('created_at') .then(r => r.data || []) : []
    ]);
    const ids = [...new Set([...answers.map(a => a.user_id), ...rows.map(r => r.filled_by).filter(Boolean)])];
    const people = ids.length ? must(await sb.from('profiles').select('id, username').in('id', ids)) : [];
    const at = id => { const p = people.find(x => x.id === id); return p?.username ? '@' + esc(p.username) : 'a member'; };
    const opts = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');
    show(`<h1>Open Archives</h1>
      <p class="muted">Ask members for something an aesthetic is missing. Requests are public (on the Open Archives page and the aesthetic’s page) and shown first to members whose interests or followed aesthetics match. Only post real gaps: no made-up urgency. When a published contribution answers a request well, press <b>Mark as filled</b>: its contributor is recognised on their profile and gets a notification.</p>
      <h2>Gaps</h2>
      ${gaps.length ? `<p class="muted">Aesthetics members follow, with the fewest published discoveries first.</p><div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Aesthetic</th><th>Followers</th><th>Discoveries</th><th>Open requests</th><th></th></tr></thead><tbody>${gaps.map(g => `<tr>
        <td><a href="/#t-${esc(g.aesthetic)}" target="_blank" rel="noopener">${esc(g.title)}</a></td><td>${g.followers}</td><td>${g.discoveries}</td><td>${g.open_requests}</td>
        <td><button type="button" class="quiet" data-gap="${esc(g.title)}">Write a request</button></td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">No gaps to suggest yet: nobody follows an aesthetic so far. You can still write a request.</p>'}
      <h2>New request</h2>
      <form class="stack box wide" id="oaform">
        <label>Aesthetic (exact name, as on the site) <input type="text" name="aesthetic" list="oalist" required autocomplete="off" placeholder="e.g. Googie"></label><datalist id="oalist"></datalist>
        <label>What’s missing (5–160 characters, shown publicly) <input type="text" name="title" required maxlength="160" placeholder="e.g. Historical architecture references from the 1950s"></label>
        <label>More detail (optional) <textarea name="detail" rows="3" maxlength="800"></textarea></label>
        <label>Kind of contribution <select name="wants">${opts(WANTS, 'any')}</select></label>
        <label>Matching interest (optional) <select name="interest"><option value="">None</option>${opts(INTERESTS, '')}</select></label>
        <label>Priority <select name="priority">${opts(PRIORITY, 2)}</select></label>
        <div><button type="submit">Post request</button></div>
        <p class="say" role="status" aria-live="polite">${esc(msg)}</p>
      </form>
      <h2>Requests</h2>
      ${rows.length ? rows.map(r => { const ans = answers.filter(a => a.archive_id === r.id); return `<article class="box wide oareq" data-id="${esc(r.id)}">
        <h3>${esc(r.title)} <span class="pill">${ASTATUS[r.status]}</span></h3>
        <p class="muted"><a href="/#t-${esc(r.aesthetic)}" target="_blank" rel="noopener">${esc(r.aesthetic_title)}</a> · ${esc(WANTS[r.wants])}${r.interest ? ' · ' + esc(INTERESTS[r.interest]) : ''} · posted ${esc(new Date(r.created_at).toLocaleDateString())}</p>
        ${r.detail ? `<p>${esc(r.detail)}</p>` : ''}
        ${r.status === 'fulfilled' ? `<p>Filled by ${at(r.filled_by)}${r.resolved_note ? ': ' + esc(r.resolved_note) : ''}</p>` : r.status === 'closed' && r.resolved_note ? `<p class="muted">Closed: ${esc(r.resolved_note)}</p>` : ''}
        <h4>Answers</h4>
        ${ans.length ? `<ul>${ans.map(a => `<li>${a.discovery_id ? `<a href="/#d-${esc(a.discovery_id)}" target="_blank" rel="noopener">${esc(a.title)}</a>` : esc(a.title)} by ${at(a.user_id)} <span class="pill">${SUBSTATUS[a.status] || a.status}</span>
          ${r.status === 'open' && a.status === 'published' ? ` <button type="button" class="quiet" data-fill="${esc(a.id)}">Mark as filled</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
        <div class="row">
          ${r.status === 'open' ? `<label>Priority <select data-prio>${opts(PRIORITY, r.priority)}</select></label><button type="button" class="quiet" data-close>Close without filling</button>` : `<button type="button" class="quiet" data-reopen>Reopen</button>`}
          <button type="button" class="danger" data-delreq>Delete</button>
        </div></article>`; }).join('') : '<p class="muted">No requests yet.</p>'}`);
    const f = $('#oaform'), out = f.querySelector('.say');
    if (msg) out.className = 'say ok';
    directoryNames().then(n => { if ($('#oalist')) $('#oalist').innerHTML = n.slice(0, 3000).map(t => `<option value="${esc(t)}">`).join(''); });
    main.querySelectorAll('[data-gap]').forEach(b => b.onclick = () => { f.aesthetic.value = b.dataset.gap; f.title.focus(); });
    f.onsubmit = async e => {
      e.preventDefault();
      const names = await directoryNames();
      const t = f.aesthetic.value.trim(), name = names.find(n => n.toLowerCase() === t.toLowerCase()) || (names.length ? null : t);
      if (!name) return say(out, `“${t}” isn’t in the aesthetics list. Pick one of the suggestions.`);
      if (f.title.value.trim().length < 5) return say(out, 'Say what’s missing (at least 5 characters).');
      const { error: err } = await sb.from('open_archive_requests').insert({ aesthetic: slugOf(name), aesthetic_title: name, title: f.title.value.trim(),
        detail: f.detail.value.trim() || null, wants: f.wants.value, interest: f.interest.value || null, priority: +f.priority.value });
      if (err) return say(out, err.message);
      archives(null, 'Posted. It’s now on the Open Archives page and on ' + name + '’s page.');
    };
    const upd = async (el, patch, done) => {
      const { error: err } = await sb.from('open_archive_requests').update(patch).eq('id', el.closest('.oareq').dataset.id);
      if (err) return alert(err.message);
      archives(null, done);
    };
    main.querySelectorAll('[data-prio]').forEach(s => s.onchange = () => upd(s, { priority: +s.value }, 'Priority changed.'));
    main.querySelectorAll('[data-close]').forEach(b => b.onclick = () => {
      const note = prompt('Close this request without filling it. A short public reason (optional):', '');
      if (note === null) return;
      upd(b, { status: 'closed', resolved_note: note.trim().slice(0, 300) || null }, 'Closed.');
    });
    main.querySelectorAll('[data-reopen]').forEach(b => b.onclick = () => {
      if (!confirm('Reopen this request? If it was filled, the recognition stays (remove it under Recognition if you want).')) return;
      upd(b, { status: 'open', resolved_note: null }, 'Reopened.');
    });
    main.querySelectorAll('[data-delreq]').forEach(b => b.onclick = async () => {
      if (!confirm('Delete this request? Contributions that answered it are kept. An Open Archives recognition for it is removed.')) return;
      const { error: err } = await sb.from('open_archive_requests').delete().eq('id', b.closest('.oareq').dataset.id);
      if (err) return alert(err.message);
      archives(null, 'Deleted.');
    });
    main.querySelectorAll('[data-fill]').forEach(b => b.onclick = async () => {
      const reason = prompt('Why this answers the request well (shown publicly on their profile, 5–300 characters):', '');
      if (reason === null) return;
      const { error: err } = await sb.rpc('fulfil_archive_request', { req: b.closest('.oareq').dataset.id, sub: b.dataset.fill, reason: reason.trim() });
      if (err) return alert(err.message);
      archives(null, 'Filled. The contributor is recognised on their profile and gets a notification.');
    });
  }

  // ---------- Connections (migration 0015) ----------
  // Typed links between aesthetics with an explanation. Members' suggestions wait here; the
  // member is told the decision (with your message if you decline).
  const CKINDS = { influence: 'Influence', shared_origins: 'Shared origins', visual_similarity: 'Looks alike', fashion: 'Fashion', art: 'Art', music: 'Music',
    architecture: 'Architecture', typography: 'Typography', materials: 'Materials', palette: 'Colour palette', internet_subculture: 'Neighbouring internet subculture' };
  async function connections(arg, msg = '') {
    const { data: rows, error } = await sb.from('aesthetic_connections').select('*').order('created_at', { ascending: false }).limit(500);
    if (error) return show('<h1>Connections</h1><p class="muted">Run migration 0015 to switch this on (docs/SETUP-ACCOUNTS.md, step 21).</p>');
    const ids = [...new Set(rows.map(r => r.suggested_by).filter(Boolean))];
    const people = ids.length ? must(await sb.from('profiles').select('id, username').in('id', ids)) : [];
    const at = id => { const p = people.find(x => x.id === id); return p?.username ? '@' + esc(p.username) : 'a member'; };
    const pending = rows.filter(r => r.status === 'pending'), live = rows.filter(r => r.status === 'published');
    const line = r => `<b><a href="/#t-${esc(r.a)}" target="_blank" rel="noopener">${esc(r.a_title)}</a> ${r.kind === 'influence' ? '→' : '–'} <a href="/#t-${esc(r.b)}" target="_blank" rel="noopener">${esc(r.b_title)}</a></b> · ${esc(CKINDS[r.kind])} · ${r.basis === 'documented' ? 'Documented' : 'Interpretation'}${r.source ? ` (<a href="${esc(r.source)}" target="_blank" rel="noopener noreferrer nofollow">source</a>)` : ''}<br>${esc(r.explanation)}`;
    show(`<h1>Connections</h1>
      <p class="muted">How aesthetics connect, each with a short explanation. Published ones appear on both pages and on the map. For influence, the first aesthetic influenced the second. Members can suggest connections from any aesthetic page; they wait here for you.</p>
      <p class="say ${msg ? 'ok' : ''}" id="csay" role="status" aria-live="polite">${esc(msg)}</p>
      <h2>Waiting for review (${pending.length})</h2>
      ${pending.length ? pending.map(r => `<article class="box wide oareq" data-id="${esc(r.id)}"><p>${line(r)}</p><p class="muted">Suggested by ${at(r.suggested_by)} · ${esc(new Date(r.created_at).toLocaleDateString())}</p>
        <label>Message to the member if you don’t accept it (optional)<textarea name="note" rows="2" maxlength="600"></textarea></label>
        <div class="row"><button type="button" data-cop="published">Accept</button><button type="button" class="quiet" data-cop="declined">Don’t accept</button></div></article>`).join('') : '<p class="muted">Nothing waiting.</p>'}
      <h2>Add a connection</h2>
      <form class="stack box wide" id="cform">
        <label>From (exact name) <input name="a" list="clist" required autocomplete="off" placeholder="e.g. Dark Academia"></label>
        <label>To (exact name) <input name="b" list="clist" required autocomplete="off" placeholder="e.g. Gothic"></label><datalist id="clist"></datalist>
        <label>How <select name="kind">${Object.entries(CKINDS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Explanation (10–400 characters, shown publicly) <textarea name="explanation" rows="2" maxlength="400" required></textarea></label>
        <label>This is <select name="basis"><option value="interpretation">Interpretation</option><option value="documented">Documented (needs a source)</option></select></label>
        <label>Source <input name="source" type="url" maxlength="500" placeholder="https://…"></label>
        <div><button type="submit">Add connection</button></div>
      </form>
      <h2>Published (${live.length})</h2>
      ${live.length ? `<ul class="clist-admin">${live.map(r => `<li data-id="${esc(r.id)}">${line(r)}${r.suggested_by ? ` <span class="muted">· suggested by ${at(r.suggested_by)}</span>` : ''} <button type="button" class="quiet" data-cdel>Remove</button></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}`);
    directoryNames().then(n => { if ($('#clist')) $('#clist').innerHTML = n.slice(0, 3000).map(t => `<option value="${esc(t)}">`).join(''); });
    const out = $('#csay');
    main.querySelectorAll('[data-cop]').forEach(b => b.onclick = async () => {
      const card = b.closest('[data-id]'), status = b.dataset.cop;
      const { error: err } = await sb.from('aesthetic_connections').update({ status, review_note: status === 'declined' ? card.querySelector('[name=note]').value.trim() || null : null }).eq('id', card.dataset.id);
      if (err) return say(out, /unique|duplicate/i.test(err.message) ? 'That connection is already published.' : err.message);
      connections(null, status === 'published' ? 'Accepted. It’s on both pages and the map, and the member was told.' : 'Not accepted. The member was told.');
    });
    main.querySelectorAll('[data-cdel]').forEach(b => b.onclick = async () => {
      if (!confirm('Remove this connection from both pages and the map?')) return;
      const { error: err } = await sb.from('aesthetic_connections').delete().eq('id', b.closest('[data-id]').dataset.id);
      if (err) return say(out, err.message);
      connections(null, 'Removed.');
    });
    const f = $('#cform');
    f.onsubmit = async e => {
      e.preventDefault();
      const names = await directoryNames();
      const find = t => names.find(n => n.toLowerCase() === t.trim().toLowerCase()) || (names.length ? null : t.trim());
      const a = find(f.a.value), b = find(f.b.value);
      if (!a || !b) return say(out, 'Both aesthetics must be on the site. Pick names from the suggestions.');
      if (slugOf(a) === slugOf(b)) return say(out, 'Choose two different aesthetics.');
      if (f.explanation.value.trim().length < 10) return say(out, 'Write an explanation of at least 10 characters.');
      if (f.basis.value === 'documented' && !/^https:\/\/\S+$/.test(f.source.value.trim())) return say(out, 'A documented connection needs a source starting with https://.');
      const { error: err } = await sb.from('aesthetic_connections').insert({ a: slugOf(a), a_title: a, b: slugOf(b), b_title: b, kind: f.kind.value,
        explanation: f.explanation.value.trim(), basis: f.basis.value, source: f.source.value.trim() || null });
      if (err) return say(out, /unique|duplicate/i.test(err.message) ? 'That connection is already published.' : err.message);
      connections(null, 'Added. It’s on both pages and the map.');
    };
  }

  // ---------- Publications (migration 0021) ----------
  // Write as Rabbit Hole Editorial, review members' posts, and retire seed content from For You.
  const PFORMATS = { take: 'Take: an opinion or essay', edit: 'Edit: a curated set of pictures', find: 'Find: something worth seeing elsewhere', original: 'Original: something made by its author', manifesto: 'Manifesto: a new idea for an aesthetic' };
  const PORIGINS = { editorial: 'Rabbit Hole Editorial', external: 'Outside recommendation (Reddit, an article…)', archive: 'Archive reference' };
  const PSTATUS = { draft: 'Draft', pending: 'Waiting for review', published: 'Published', changes_requested: 'Changes requested', rejected: 'Not accepted', removed: 'Taken down' };
  async function publications(only = 'pending', msg = '') {
    const only2 = typeof only === 'string' && PSTATUS[only] || only === 'all' ? only : 'pending';
    let q = sb.from('publications').select('*, publication_images(*)').order('updated_at', { ascending: false }).limit(300);
    if (only2 !== 'all') q = q.eq('status', only2);
    const { data: rows, error } = await q;
    if (error) return show('<h1>Publications</h1><p class="muted">Run migration 0021 to switch this on (docs/SETUP-ACCOUNTS.md, step 26).</p>');
    const ids = [...new Set(rows.filter(r => r.origin === 'member').map(r => r.author))];
    const people = ids.length ? must(await sb.from('profiles').select('id, username').in('id', ids)) : [];
    const who = r => r.origin === 'member' ? (people.find(p => p.id === r.author)?.username ? '@' + esc(people.find(p => p.id === r.author).username) : 'a member') : esc(PORIGINS[r.origin]);
    const { data: stageRow } = await sb.from('site_settings').select('value').eq('key', 'foryou_stage').maybeSingle();
    const stage = String(stageRow?.value ?? '1').replace(/"/g, '');
    show(`<h1>Publications</h1>
      <p class="muted">Takes, Edits, Finds, Originals and Manifestos. Members send theirs for review; only you publish. Write your own as Rabbit Hole Editorial below.</p>
      <p class="say ${msg ? 'ok' : ''}" id="pbsay" role="status" aria-live="polite">${esc(msg)}</p>
      <form class="row" id="pbstage"><label>For You stage <select name="v">${[['1', '1 · Private preview: admins also see demos'], ['2', '2 · Early beta: no demos'], ['3', '3 · Growing community: members’ posts first'], ['4', '4 · Established: seed content only when nothing else fits']].map(([v, l]) => `<option value="${v}"${v === stage ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label><button type="submit" class="quiet">Save stage</button></form>
      <div class="row" role="group" aria-label="Show">${[['pending', 'Waiting for review'], ['published', 'Published'], ['draft', 'Drafts'], ['changes_requested', 'Changes requested'], ['all', 'Everything']].map(([k, l]) => `<a class="btn-link" href="#publications/${k}"${k === only2 ? ' aria-current="page"' : ''}>${l}</a>`).join(' · ')}</div>
      <h2>${esc(PSTATUS[only2] || 'Everything')} (${rows.length})</h2>
      ${rows.length ? rows.map(r => `<article class="box wide oareq" data-id="${esc(r.id)}">
        <p><span class="pill">${esc(r.format)}</span> <span class="pill">${esc(PSTATUS[r.status])}</span>${r.origin === 'demo' ? ' <span class="pill bad">Demo</span>' : ''}${r.is_seed ? ' <span class="pill">Seed</span>' : ''}${r.retired_at ? ' <span class="pill">Retired from For You</span>' : ''}${!r.feed_eligible ? ' <span class="pill">Not in For You</span>' : ''}</p>
        <h3><a href="/#p-${esc(r.id)}" target="_blank" rel="noopener">${esc(r.title || r.concept || (r.body || '').slice(0, 80) || '(untitled)')}</a></h3>
        <p class="muted">By ${who(r)} · ${(r.publication_images || []).length} pictures${(r.publication_images || []).some(i => !i.url) ? ' (some uploaded by the member: open the post to look at them before publishing)' : ''} · updated ${esc(new Date(r.updated_at).toLocaleString())}</p>
        ${r.origin === 'member' && (r.body || r.dek) ? `<p>${esc((r.dek || r.body).slice(0, 400))}${(r.dek || r.body).length > 400 ? '…' : ''}</p>` : ''}
        ${r.review_note && ['changes_requested', 'rejected', 'removed'].includes(r.status) ? `<p class="muted">Your note: ${esc(r.review_note)}</p>` : ''}
        ${r.origin === 'member' && r.status === 'pending' ? `<label>Message to the member (needed when asking for changes or not accepting)<textarea name="note" rows="2" maxlength="1000"></textarea></label>` : ''}
        <div class="row">
          ${r.status !== 'published' ? '<button type="button" data-pb="publish">Publish</button>' : '<button type="button" class="quiet" data-pb="unpublish">Back to draft</button>'}
          ${r.origin === 'member' && r.status === 'pending' ? '<button type="button" class="quiet" data-pb="changes">Ask for changes</button><button type="button" class="quiet" data-pb="reject">Don’t accept</button>' : ''}
          ${r.status === 'published' ? (r.retired_at ? '<button type="button" class="quiet" data-pb="unretire">Back into For You</button>' : '<button type="button" class="quiet" data-pb="retire">Retire from For You</button>') : ''}
          ${r.origin !== 'member' ? '<button type="button" class="quiet" data-pb="edit">Edit</button>' : ''}
          ${r.origin === 'member' && r.status === 'published' ? '<button type="button" class="danger" data-pb="remove">Take down</button>' : ''}
          ${r.origin !== 'member' ? '<button type="button" class="danger" data-pb="delete">Delete</button>' : ''}
        </div></article>`).join('') : '<p class="muted">Nothing here.</p>'}
      <h2 id="pbformh">Write as Rabbit Hole Editorial</h2>
      <form class="stack box wide" id="pbform" aria-labelledby="pbformh">
        <input type="hidden" name="id">
        <label>Kind <select name="format">${Object.entries(PFORMATS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Published as <select name="origin">${Object.entries(PORIGINS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Title (optional, except for Edits) <input name="title" maxlength="200"></label>
        <label>Manifesto: the idea’s name <input name="concept" maxlength="120" placeholder="e.g. Office Romanticism"></label>
        <label>One-line summary or caption (optional) <input name="dek" maxlength="400"></label>
        <label>Writing <textarea name="body" rows="10" maxlength="40000"></textarea></label>
        <p class="muted">A blank line starts a new paragraph. <code>## </code> starts a subheading, <code>&gt; </code> a quotation. <code>**bold**</code>, <code>*italic*</code>, <code>[words](https://address)</code>.</p>
        <label>Cover picture address (optional; Wikimedia, museums, Openverse or your Supabase storage) <input name="cover_url" type="url" maxlength="1000"></label>
        <label>Describe the cover picture <input name="cover_alt" maxlength="300"></label>
        <label>Pictures, one per line: <code>address | description | credit | licence | source page</code> <textarea name="pics" rows="5"></textarea></label>
        <label>Links, one per line: <code>address | label</code> <textarea name="links" rows="3"></textarea></label>
        <fieldset><legend>Outside recommendation: the original (required for that kind)</legend>
          <label>Address <input name="s_url" type="url" maxlength="1000" placeholder="https://www.reddit.com/r/…"></label>
          <label>Platform <input name="s_platform" maxlength="80" placeholder="Reddit"></label>
          <label>Original author, as they’re publicly named <input name="s_author" maxlength="120" placeholder="u/…"></label>
          <label>Original title <input name="s_title" maxlength="200"></label></fieldset>
        <label>Aesthetics (up to 5, exact names, commas between) <input name="aes" list="pblist" autocomplete="off"></label><datalist id="pblist"></datalist>
        <label>Credit for the writing or pictures (optional) <input name="attribution" maxlength="600"></label>
        <label>Licence (optional) <input name="license" maxlength="120"></label>
        <div class="row"><button type="submit" name="go" value="draft" class="quiet">Save as draft</button><button type="submit" name="go" value="published">Publish</button><button type="reset" class="quiet">Clear</button></div>
      </form>`);
    const out = $('#pbsay');
    directoryNames().then(n => { if ($('#pblist')) $('#pblist').innerHTML = n.slice(0, 3000).map(t => `<option value="${esc(t)}">`).join(''); });
    $('#pbstage').onsubmit = async e => {
      e.preventDefault();
      const { error: err } = await sb.from('site_settings').update({ value: Number(e.target.v.value) }).eq('key', 'foryou_stage');
      if (err) return say(out, err.message);
      say(out, 'Stage saved. For You uses it within two minutes.', true);
    };
    const f = $('#pbform');
    main.querySelectorAll('[data-pb]').forEach(b => b.onclick = async () => {
      const card = b.closest('[data-id]'), id = card.dataset.id, r = rows.find(x => x.id === id), act = b.dataset.pb;
      const note = card.querySelector('[name=note]')?.value.trim() || null;
      const patch = { retire: { retired_at: new Date().toISOString() }, unretire: { retired_at: null } }[act];
      // Decisions go through the server: publishing moves a member's own pictures into public storage and tells them.
      const decision = { publish: 'publish', unpublish: 'draft', changes: 'changes', reject: 'reject', remove: 'remove' }[act];
      if ((act === 'changes' || act === 'reject') && !note) return say(out, 'Write a short message to the member first.');
      if (act === 'delete') {
        if (!confirm('Delete this for good? This can’t be undone.')) return;
        const { error: err } = await sb.from('publications').delete().eq('id', id);
        return err ? say(out, err.message) : publications(only2, 'Deleted.');
      }
      if (act === 'remove' && !confirm('Take this member’s post down? It disappears for everyone except them.')) return;
      if (act === 'edit') {
        f.id.value = r.id; f.format.value = r.format; f.origin.value = r.origin; f.title.value = r.title || ''; f.concept.value = r.concept || ''; f.dek.value = r.dek || ''; f.body.value = r.body || '';
        f.cover_url.value = r.cover_url || ''; f.cover_alt.value = r.cover_alt || '';
        f.pics.value = (r.publication_images || []).filter(i => i.url).sort((a, z) => a.position - z.position).map(i => [i.url, i.alt, i.credit || '', i.license || '', i.source_url || ''].join(' | ')).join('\n');
        f.links.value = (r.links || []).map(l => l.url + ' | ' + (l.label || '')).join('\n');
        const s = r.source || {}; f.s_url.value = s.url || ''; f.s_platform.value = s.platform || ''; f.s_author.value = s.author || ''; f.s_title.value = s.title || '';
        f.aes.value = (r.aesthetic_titles || []).join(', '); f.attribution.value = r.attribution || ''; f.license.value = r.license || '';
        f.scrollIntoView(); f.title.focus(); return;
      }
      if (decision) { try { await call('pub-review', { id, decision, note }); } catch (x) { return say(out, x.message); } }
      else { const { error: err } = await sb.from('publications').update(patch).eq('id', id); if (err) return say(out, err.message); }
      publications(only2, { publish: 'Published.', unpublish: 'Back to draft.', retire: 'Retired from For You. Its page still works.', unretire: 'Back in For You.', changes: 'Changes requested. The member sees your message.', reject: 'Not accepted. The member sees your message.', remove: 'Taken down.' }[act]);
    });
    f.onreset = () => { f.id.value = ''; };
    f.onsubmit = async e => {
      e.preventDefault();
      const go = e.submitter?.value || 'draft';
      const names = await directoryNames();
      const aes = f.aes.value.split(',').map(x => x.trim()).filter(Boolean);
      if (aes.length > 5) return say(out, 'Up to five aesthetics.');
      const titles = [];
      for (const a of aes) { const n = names.find(x => x.toLowerCase() === a.toLowerCase()) || (names.length ? null : a); if (!n) return say(out, `“${a}” isn’t on the site. Pick names from the suggestions.`); titles.push(n); }
      const lines = t => t.split('\n').map(l => l.split('|').map(x => x.trim())).filter(x => x[0]);
      const pics = lines(f.pics.value);
      for (const [u, alt] of pics) { if (!/^https:\/\/\S+$/.test(u)) return say(out, 'Each picture needs an address starting with https://.'); if (!alt) return say(out, 'Describe every picture (the part after the first |).'); }
      const links = lines(f.links.value).map(([url, label]) => ({ url, label: label || null }));
      if (links.some(l => !/^https:\/\/\S+$/.test(l.url))) return say(out, 'Each link needs an address starting with https://.');
      const row = { format: f.format.value, origin: f.origin.value, title: f.title.value.trim() || null, concept: f.concept.value.trim() || null, dek: f.dek.value.trim() || null, body: f.body.value.trim() || null,
        cover_url: f.cover_url.value.trim() || null, cover_alt: f.cover_alt.value.trim() || null, links,
        source: f.s_url.value.trim() ? { url: f.s_url.value.trim(), platform: f.s_platform.value.trim() || null, author: f.s_author.value.trim() || null, title: f.s_title.value.trim() || null } : null,
        aesthetics: titles.map(slugOf), aesthetic_titles: titles, attribution: f.attribution.value.trim() || null, license: f.license.value.trim() || null,
        is_seed: true, status: 'draft' };
      // Save as a draft with its pictures first, then publish: what a format needs is checked on publishing.
      let id = f.id.value;
      const saved = id ? await sb.from('publications').update(row).eq('id', id).select('id').single() : await sb.from('publications').insert({ ...row, author: me.id }).select('id').single();
      if (saved.error) return say(out, saved.error.message);
      id = saved.data.id;
      const del = await sb.from('publication_images').delete().eq('publication_id', id);
      if (del.error) return say(out, del.error.message);
      if (pics.length) {
        const ins = await sb.from('publication_images').insert(pics.map(([url, alt, credit, license, source_url], i) => ({ publication_id: id, position: i, url, alt, credit: credit || null, license: license || null, source_url: source_url || null })));
        if (ins.error) return say(out, ins.error.message);
      }
      if (go === 'published') {
        const pub = await sb.from('publications').update({ status: 'published' }).eq('id', id);
        if (pub.error) { f.id.value = id; return say(out, 'Saved as a draft, but not published: ' + pub.error.message); }
      }
      publications(go === 'published' ? 'published' : 'draft', go === 'published' ? 'Published. Open it from the list to see its page.' : 'Saved as a draft.');
    };
  }

  // ---------- Editorial (migration 0016) ----------
  // Hand-picked sections with a note in the founder's words. A pick shows only while it's live
  // (between its start and end) and only if what it points to is really public.
  const ESECTIONS = { discovery_week: ['Discovery of the Week', ['discovery']], through_their_eyes: ['Through Their Eyes', ['collection', 'member']],
    forgotten_worlds: ['Forgotten Worlds', ['aesthetic']], sounds: ['Sounds from the Rabbit Hole', ['discovery']], from_archives: ['From the Archives', ['discovery']],
    hidden_gems: ['Hidden Gems', ['discovery', 'aesthetic']] };
  const ETARGET = { discovery: ['A find', 'Paste the find’s link (…#d-…)'], aesthetic: ['An aesthetic', 'Its exact name, e.g. Googie'], collection: ['A public collection', 'Paste the collection’s link (…#c-…)'], member: ['A member', 'Their username, e.g. @mae_s'] };
  async function editorial(arg, msg = '') {
    const { data: rows, error } = await sb.from('editorial_picks').select('*').order('section').order('position').order('starts_at', { ascending: false }).limit(500);
    if (error) return show('<h1>Editorial</h1><p class="muted">Run migration 0016 to switch this on (docs/SETUP-ACCOUNTS.md, step 22).</p>');
    const ids = (k, t) => [...new Set(rows.filter(r => r[k]).map(r => r[k]))];
    const [ds, cs, ms] = await Promise.all([
      ids('discovery_id').length ? sb.from('discoveries').select('id, title, status').in('id', ids('discovery_id')).then(r => r.data || []) : [],
      ids('collection_id').length ? sb.from('collections').select('id, title, is_public').in('id', ids('collection_id')).then(r => r.data || []) : [],
      ids('member_id').length ? sb.from('profiles').select('id, username, is_public').in('id', ids('member_id')).then(r => r.data || []) : []
    ]);
    const now = Date.now();
    const what = r => r.target === 'discovery' ? (d => d ? `<a href="/#d-${esc(d.id)}" target="_blank" rel="noopener">${esc(d.title)}</a>${d.status !== 'published' ? ' <b>(taken down: not shown)</b>' : ''}` : '(deleted)')(ds.find(x => x.id === r.discovery_id))
      : r.target === 'aesthetic' ? `<a href="/#t-${esc(r.aesthetic)}" target="_blank" rel="noopener">${esc(r.aesthetic_title)}</a>`
      : r.target === 'collection' ? (c => c ? `<a href="/#c-${esc(c.id)}" target="_blank" rel="noopener">${esc(c.title)}</a>${c.is_public ? '' : ' <b>(now private: not shown)</b>'}` : '(deleted)')(cs.find(x => x.id === r.collection_id))
      : (m => m ? `<a href="/#u-${esc(m.username)}" target="_blank" rel="noopener">@${esc(m.username)}</a>${m.is_public ? '' : ' <b>(profile now private: not shown)</b>'}` : '(deleted)')(ms.find(x => x.id === r.member_id));
    const state = r => new Date(r.starts_at) > now ? `Scheduled for ${esc(new Date(r.starts_at).toLocaleDateString())}` : r.ends_at && new Date(r.ends_at) <= now ? 'Ended' : `Live${r.ends_at ? ' until ' + esc(new Date(r.ends_at).toLocaleDateString()) : ''}`;
    show(`<h1>Editorial</h1>
      <p class="muted">Pick things for the named sections on the home page and the editorial page, each with a short note in your words. Only what’s really public is shown: a find must be published, a collection and a member’s profile public. An empty section simply isn’t shown. Discovery of the Week lasts seven days unless you set an end.</p>
      <p class="say ${msg ? 'ok' : ''}" id="esay" role="status" aria-live="polite">${esc(msg)}</p>
      <form class="stack box wide" id="eform">
        <label>Section <select name="section">${Object.entries(ESECTIONS).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
        <label id="etargetl">What <select name="target"></select></label>
        <label><span id="ereflabel">Link or name</span> <input name="ref" required autocomplete="off" list="elist"></label><datalist id="elist"></datalist>
        <label>Your note (shown publicly, up to 600 characters) <textarea name="note" rows="2" maxlength="600"></textarea></label>
        <label>Start <input name="starts" type="date"></label>
        <label>End (optional) <input name="ends" type="date"></label>
        <label>Order within the section (lower first) <input name="position" type="number" value="0" min="-999" max="999"></label>
        <div><button type="submit">Add pick</button></div>
      </form>
      ${Object.entries(ESECTIONS).map(([k, [t]]) => { const list = rows.filter(r => r.section === k); return `<h2>${esc(t)} (${list.length})</h2>${list.length ? `<ul class="clist-admin">${list.map(r => `<li class="epick" data-id="${esc(r.id)}">${what(r)} · <span class="pill">${state(r)}</span>${r.note ? `<br><span class="muted">${esc(r.note)}</span>` : ''}
        <br>${!r.ends_at || new Date(r.ends_at) > now ? '<button type="button" class="quiet" data-eend>End now</button> ' : ''}<button type="button" class="quiet" data-edel>Remove</button></li>`).join('')}</ul>` : '<p class="muted">Nothing picked.</p>'}`; }).join('')}`);
    const f = $('#eform'), out = $('#esay');
    f.starts.value = new Date().toISOString().slice(0, 10);
    const sync = () => {
      const allowed = ESECTIONS[f.section.value][1];
      f.target.innerHTML = allowed.map(t => `<option value="${t}">${esc(ETARGET[t][0])}</option>`).join('');
      $('#etargetl').hidden = allowed.length < 2; syncRef();
    };
    const syncRef = () => {
      $('#ereflabel').textContent = ETARGET[f.target.value][1];
      if (f.target.value === 'aesthetic') directoryNames().then(n => { if ($('#elist')) $('#elist').innerHTML = n.slice(0, 3000).map(t => `<option value="${esc(t)}">`).join(''); });
      else $('#elist').innerHTML = '';
    };
    f.section.onchange = sync; f.target.onchange = syncRef; sync();
    const uuidIn = (v, p) => (String(v).match(new RegExp(p + '-?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})')) || String(v).match(/^\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/) || [])[1];
    f.onsubmit = async e => {
      e.preventDefault();
      const section = f.section.value, target = f.target.value, ref = f.ref.value.trim();
      const row = { section, target, note: f.note.value.trim() || null, position: Number(f.position.value) || 0 };
      if (f.starts.value) row.starts_at = new Date(f.starts.value + 'T00:00:00').toISOString();
      if (f.ends.value) row.ends_at = new Date(f.ends.value + 'T23:59:59').toISOString();
      if (target === 'discovery') {
        const id = uuidIn(ref, '#d');
        const d = id ? (await sb.from('discoveries').select('id, status').eq('id', id).maybeSingle()).data : null;
        if (!d) return say(out, 'That find wasn’t found. Paste the link of its page (it contains #d-).');
        if (d.status !== 'published') return say(out, 'That find isn’t published, so it can’t be picked.');
        row.discovery_id = d.id;
      } else if (target === 'collection') {
        const id = uuidIn(ref, '#c');
        const c = id ? (await sb.from('collections').select('id, is_public, owner').eq('id', id).maybeSingle()).data : null;
        if (!c) return say(out, 'That collection wasn’t found. Paste the link of its page (it contains #c-).');
        const o = (await sb.from('profiles').select('is_public, username').eq('id', c.owner).maybeSingle()).data;
        if (!c.is_public || !o?.is_public || !o?.username) return say(out, 'That collection (or its owner’s profile) isn’t public, so it can’t be picked.');
        row.collection_id = c.id;
      } else if (target === 'member') {
        const m = (await sb.from('profiles').select('id, is_public').eq('username', ref.replace(/^@/, '').toLowerCase()).maybeSingle()).data;
        if (!m) return say(out, 'No member has that username.');
        if (!m.is_public) return say(out, 'That member’s profile isn’t public, so they can’t be picked.');
        row.member_id = m.id;
      } else {
        const names = await directoryNames();
        const name = names.find(n => n.toLowerCase() === ref.toLowerCase()) || (names.length ? null : ref);
        if (!name) return say(out, `“${ref}” isn’t in the aesthetics list. Pick one of the suggestions.`);
        Object.assign(row, { aesthetic: slugOf(name), aesthetic_title: name });
      }
      const { error: err } = await sb.from('editorial_picks').insert(row);
      if (err) return say(out, err.message);
      editorial(null, 'Added to ' + ESECTIONS[section][0] + '.');
    };
    main.querySelectorAll('[data-eend]').forEach(b => b.onclick = async () => {
      const id = b.closest('[data-id]').dataset.id, r = rows.find(x => x.id === id);
      const t = new Date(Math.max(Date.now(), new Date(r.starts_at).getTime() + 1000)).toISOString();
      const { error: err } = await sb.from('editorial_picks').update({ ends_at: t }).eq('id', id);
      if (err) return say(out, err.message);
      editorial(null, 'Ended. It’s no longer shown.');
    });
    main.querySelectorAll('[data-edel]').forEach(b => b.onclick = async () => {
      if (!confirm('Remove this pick?')) return;
      const { error: err } = await sb.from('editorial_picks').delete().eq('id', b.closest('[data-id]').dataset.id);
      if (err) return say(out, err.message);
      editorial(null, 'Removed.');
    });
  }

  function route() {
    const [k, arg] = (location.hash.slice(1) || 'overview').split('/');
    const view = VIEWS[k] || overview;
    document.querySelectorAll('#tabs a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + (VIEWS[k] ? k : 'overview')));
    (k === 'pages' && arg ? pageEditor(decodeURIComponent(arg)) : k === 'publications' ? publications(arg) : view()).catch(e => show(`<h1>Something went wrong</h1><p class="say error">${esc(e.message || e)}</p>`));
  }
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  async function overview() {
    const s = must(await sb.rpc('admin_stats'));
    const stat = (n, label) => `<div class="stat"><b>${esc(n)}</b><span>${esc(label)}</span></div>`;
    show(`<h1>Overview</h1><p class="muted">Live numbers from the database.</p>
      <h2>People</h2><div class="grid">
        ${stat(s.accounts, 'accounts')}${stat(s.confirmed, 'confirmed their email')}${stat(s.active_7_days, 'signed in, last 7 days')}
        ${stat(s.active_30_days, 'signed in, last 30 days')}${stat(s.new_7_days, 'joined, last 7 days')}${stat(s.with_username, 'chose a username')}
        ${stat(s.admins, 'administrators')}${stat(s.restricted, 'restricted or suspended')}${stat(s.invites_open, 'invites still usable')}
      </div>
      <h2>Archive</h2><div class="grid">
        ${stat(s.aesthetics_imported, 'wiki articles imported')}${stat(s.saved_themes, 'saved aesthetic themes')}
        ${s.discoveries != null ? stat(s.discoveries, 'discoveries stored') + stat(s.discoveries_hidden, 'discoveries taken down or held') : ''}
        ${s.reports_open != null ? stat(s.reports_open, 'reports waiting for a decision') : ''}
        ${s.suggestions_pending != null ? stat(s.suggestions_pending, 'suggested edits waiting') : ''}
        ${s.recognitions != null ? stat(s.recognitions, 'recognitions given') : ''}${s.connections != null ? stat(s.connections, 'connections between aesthetics') + stat(s.connections_pending, 'suggested connections waiting') : ''}${s.trails_saved != null ? stat(s.trails_saved, 'trails saved') + stat(s.trails_shared, 'trails shared') : ''}${s.archive_open != null ? stat(s.archive_open, 'Open Archives requests open') + stat(s.archive_filled, 'Open Archives requests filled') : ''}${s.member_follows != null ? stat(s.member_follows, 'members following members') : ''}
        ${s.submissions_pending != null ? stat(s.submissions_pending, 'contributions waiting for review') + stat(s.submissions_published, 'contributions published') : ''}
      </div>
      ${s.saves != null ? `<h2>Library</h2><div class="grid">${stat(s.saves, 'saves')}${stat(s.collections, 'collections')}${stat(s.collections_public, 'public collections')}${s.follows != null ? stat(s.follows, 'aesthetics followed') + stat(s.onboarded, 'finished or skipped the welcome step') : ''}</div>` : ''}
      <div id="ovvision"></div>
      <h2>Infrastructure</h2><div class="grid">
        ${stat(fmtBytes(s.database_bytes), 'database size')}${stat(fmtBytes(s.storage_bytes), 'file storage used')}
      </div>
      <p class="muted">Submissions, reports and copyright requests appear here once those features exist. For bandwidth and billing, see the Vercel and Supabase dashboards: Studio can’t read them.</p>`);    // Picture recognition (migration 0023, api/_vision.js): spending against the cap.
    call('vision-status', {}).then(v => {
      const box = $('#ovvision'); if (!box) return;
      const usd = n => '$' + Number(n || 0).toFixed(2);
      const state = v.dbProblem ? 'Stopped: the server can’t use its database tables (' + v.dbProblem + '). Run the latest migration (SETUP step 28).' : !v.hasKey ? 'Waiting for the Gemini key in Vercel (GEMINI_API_KEY).' : !v.enabled ? 'Off. Turn it on in Switches.' : v.month.cost >= v.cap ? 'Paused: this month’s cap is reached. It starts again on the 1st.' : v.day.cost >= v.dayCap ? 'Paused for today (a tenth of the monthly cap). It starts again tomorrow.' : 'On.';
      box.innerHTML = `<h2>Picture recognition, song and picture ideas (Google Gemini)</h2><p>${esc(state)}</p><div class="grid">
        ${stat(usd(v.month.cost) + ' of ' + usd(v.cap), 'spent this month')}${stat(usd(v.day.cost) + ' of ' + usd(v.dayCap), 'spent today')}
        ${stat(v.month.calls, 'Gemini calls this month')}${v.pictures != null ? stat(v.pictures, 'pictures known so far') : ''}${v.songLists != null ? stat(v.songLists, 'aesthetics with song ideas') : ''}${v.pictureIdeas != null ? stat(v.pictureIdeas, 'aesthetics with picture ideas') : ''}${stat(v.month.failed, 'calls that failed this month')}</div>
        <p class="muted">Model: ${esc(v.lastModel || v.models.join(', then '))}. Costs are worked out from the tokens Google reports for each call. ${v.lastProblem ? 'Last problem (' + esc(when(v.lastProblem.at)) + '): ' + esc(v.lastProblem.error || '') : ''}</p>`;
    }).catch(() => {});
  }

  const LABELS = {
    invite_only: 'Invite-only sign-ups', registrations_paused: 'Pause all new sign-ups', uploads_paused: 'Pause image uploads',
    submissions_paused: 'Pause all contributions', auto_publish_paused: 'Pause automatic publishing', admin_requires_mfa: 'Studio requires two-step sign-in',
    daily_submissions_new: 'Daily submissions for new members', max_upload_mb: 'Largest upload (MB)', feed_weights: 'Discover feed balance (%)',
    contribution_weights: 'Contribution ranking (%)',
    vision_enabled: 'Picture recognition (Google Gemini)', vision_monthly_cap_usd: 'Picture recognition: monthly cap (US $)'
  };
  async function switches() {
    const rows = must(await sb.from('site_settings').select('*').order('key'));
    show(`<h1>Switches</h1><p class="muted">Changes take effect immediately and are recorded in the activity log.</p><div id="sw"></div>`);
    const box = $('#sw');
    for (const r of rows) {
      const el = document.createElement('form'); el.className = 'switch';
      const v = r.value, label = LABELS[r.key] || r.key;
      let input;
      if (typeof v === 'boolean') input = `<label class="inline"><input type="checkbox" name="v" ${v ? 'checked' : ''}> On</label>`;
      else if (typeof v === 'number') input = `<label class="inline"><input type="number" name="v" value="${v}" min="0" max="1000" class="w7" aria-label="${esc(label)}"></label>`;
      else input = Object.entries(v).map(([k, n]) => `<label class="inline">${esc(k)} <input type="number" name="w_${esc(k)}" value="${n}" min="0" max="100" class="w5"></label>`).join(' ');
      el.innerHTML = `<div><b>${esc(label)}</b><small>${esc(r.key)}</small>${r.description ? `<span class="muted">${esc(r.description)}</span>` : ''}
        <div class="say" role="status" aria-live="polite"></div></div><div>${input} <button type="submit" class="quiet">Save</button></div>`;
      el.onsubmit = async e => {
        e.preventDefault();
        let nv;
        if (typeof v === 'boolean') nv = el.v.checked;
        else if (typeof v === 'number') { nv = Number(el.v.value); if (!Number.isFinite(nv) || nv < 0) return say(el.querySelector('.say'), 'Enter a number.'); }
        else {
          nv = Object.fromEntries(Object.keys(v).map(k => [k, Number(el['w_' + k].value)]));
          const sum = Object.values(nv).reduce((a, b) => a + b, 0);
          if (sum !== 100) return say(el.querySelector('.say'), 'These must add up to 100 (now ' + sum + ').');
        }
        const { data, error } = await sb.from('site_settings').update({ value: nv }).eq('key', r.key).select('key');
        if (error || !data?.length) return say(el.querySelector('.say'), error ? error.message : 'Not saved: permission refused.');
        say(el.querySelector('.say'), 'Saved.', true);
      };
      box.appendChild(el);
    }
  }

  async function invites() {
    const rows = must(await sb.from('invites').select('*').order('created_at', { ascending: false }).limit(200));
    const link = c => location.origin + '/#join?code=' + encodeURIComponent(c);
    const usable = r => r.uses < r.max_uses && (!r.expires_at || new Date(r.expires_at) > new Date());
    show(`<h1>Invites</h1><p class="muted">Send someone the link; it fills in the code for them.</p>
      <form class="row" id="fi"><label>Note (who is it for?)<input type="text" name="note" maxlength="120"></label>
        <label>Uses<input type="number" name="uses" value="1" min="1" max="100" class="w6"></label>
        <label>Expires after (days, blank = never)<input type="number" name="days" min="1" max="365" class="w8"></label>
        <button type="submit">Create invite</button></form><p class="say" id="isay" role="status" aria-live="polite"></p>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Code and link</th><th>Note</th><th>Used</th><th>Expires</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><code>${esc(r.code)}</code><br><button class="quiet copy" type="button" data-link="${esc(link(r.code))}">Copy link</button></td>
        <td>${esc(r.note || '')}</td><td>${r.uses} of ${r.max_uses}</td><td>${r.expires_at ? when(r.expires_at) : 'Never'}</td>
        <td>${usable(r) ? '<span class="pill">Usable</span>' : '<span class="pill bad">Used up or closed</span>'}</td>
        <td>${usable(r) ? `<button class="quiet close" type="button" data-code="${esc(r.code)}">Close</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No invites yet.</td></tr>'}
      </tbody></table></div>`);
    $('#fi').onsubmit = async e => {
      e.preventDefault();
      const f = e.target, days = Number(f.days.value);
      const row = { note: f.note.value.trim() || null, max_uses: Math.min(100, Math.max(1, Number(f.uses.value) || 1)), created_by: me.id,
        expires_at: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null };
      const { error } = await sb.from('invites').insert(row);
      if (error) return say($('#isay'), error.message);
      invites();
    };
    main.querySelectorAll('.copy').forEach(b => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.link); say($('#isay'), 'Link copied.', true); }
      catch { prompt('Copy this link:', b.dataset.link); }
    });
    main.querySelectorAll('.close').forEach(b => b.onclick = async () => {
      const { error } = await sb.from('invites').update({ expires_at: new Date().toISOString() }).eq('code', b.dataset.code);
      if (error) return say($('#isay'), error.message);
      invites();
    });
  }

  async function members(search = '') {
    const rows = must(await sb.rpc('admin_users', { search, max_rows: 100 }));
    const roles = ['member', 'established', 'trusted', 'curator', 'admin'];
    const tr0 = await sb.rpc('admin_trust');      // migration 0011
    const trust = new Map((tr0.data || []).map(t => [t.user_id, t]));
    show(`<h1>Members</h1>
      <form class="row" id="fs" role="search"><label>Search email, username or name<input type="search" name="q" value="${esc(search)}"></label><button type="submit">Search</button></form>
      <p class="say" id="msay" role="status" aria-live="polite"></p>
      ${tr0.error ? '' : `<p class="muted">Levels change automatically as members’ posts are published (Switches → trust settings): <b>member</b> → <b>established</b> → <b>trusted</b>. A takedown puts someone back to member. If you set a level by hand, it stays until you press “Back to automatic”. <b>Can’t contribute</b> stops posts and suggested edits; <b>suspended</b> also stops saving and reporting.</p>`}
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Person</th><th>Joined / last seen</th><th>Role</th><th>Record</th><th></th></tr></thead><tbody>
      ${rows.map(r => {
        const self = r.id === me.id;
        return `<tr data-id="${esc(r.id)}"><td>${r.username ? '<a href="/#u-' + esc(r.username) + '" target="_blank" rel="noopener">@' + esc(r.username) + '</a>' : '<span class="muted">no username yet</span>'}
          ${r.display_name ? '<br>' + esc(r.display_name) : ''}<br><span class="muted">${esc(r.email)}</span>${r.confirmed ? '' : ' <span class="pill bad">email not confirmed</span>'}</td>
          <td>${when(r.created_at)}<br><span class="muted">${when(r.last_sign_in_at)}</span></td>
          <td><select name="role" ${self ? 'disabled' : ''} aria-label="Role">${roles.map(x => `<option ${x === r.role ? 'selected' : ''}>${x}</option>`).join('')}</select>
            ${self ? '' : `<br><label class="inline"><input type="checkbox" name="restricted" ${r.restricted ? 'checked' : ''}> Can’t contribute</label><br><label class="inline"><input type="checkbox" name="suspended" ${r.suspended ? 'checked' : ''}> Suspended</label>`}</td>
          <td>${(t => t ? `${t.published} published · ${t.waiting} waiting · ${t.takedowns} taken down<br><span class="muted">${['curator', 'admin'].includes(r.role) ? 'Set by hand' : t.trust_manual ? 'Level set by hand' : 'Level is automatic'}</span>${t.trust_manual && !['curator', 'admin'].includes(r.role) && !self ? ' <button type="button" class="quiet auto">Back to automatic</button>' : ''}` : '<span class="muted">—</span>')(trust.get(r.id))}</td>
          <td>${self ? '<span class="muted">You</span>' : '<button class="quiet save" type="button">Save</button>'}</td></tr>`;
      }).join('') || '<tr><td colspan="5" class="muted">Nobody matches.</td></tr>'}
      </tbody></table></div><p class="muted">Changing your own role isn’t possible here (another admin, or the SQL editor, must do it).</p>`);
    $('#fs').onsubmit = e => { e.preventDefault(); members(e.target.q.value.trim()); };
    main.querySelectorAll('.save').forEach(b => b.onclick = async () => {
      const tr = b.closest('tr');
      const { error } = await sb.rpc('set_user_role', { target: tr.dataset.id, new_role: tr.querySelector('[name=role]').value,
        is_restricted: tr.querySelector('[name=restricted]')?.checked ?? null, is_suspended: tr.querySelector('[name=suspended]')?.checked ?? null });
      if (error) return say($('#msay'), error.message, false);
      await members(search); say($('#msay'), 'Saved.', true);
    });
    main.querySelectorAll('.auto').forEach(b => b.onclick = async () => {
      const { data, error } = await sb.rpc('set_trust_auto', { target: b.closest('tr').dataset.id });
      if (error) return say($('#msay'), error.message, false);
      await members(search); say($('#msay'), `Back to automatic: now ${data}.`, true);
    });
  }

  // Discoveries are stored once, the first time someone saves them. Taking one down hides it
  // everywhere at once (feeds of saves, collections, profiles); it is never deleted, so it can be restored.
  const STATUS = { published: 'Published', quarantined: 'Held for review', removed: 'Taken down' };
  async function discoveries(search = '', only = '') {
    let q = sb.from('discoveries').select('id, title, kind, creator, source_url, source_name, license, rights_status, status, created_at').order('created_at', { ascending: false }).limit(100);
    if (search) q = q.or(`title.ilike.*${search.replace(/[,()*%]/g, ' ')}*,creator.ilike.*${search.replace(/[,()*%]/g, ' ')}*`);
    if (only) q = q.eq('status', only);
    const rows = must(await q);
    show(`<h1>Discoveries</h1><p class="muted">Everything members have saved, newest first (up to 100). Taking something down hides it from every Library, collection and profile straight away; it is kept, so you can put it back. Each change is recorded in the activity log.</p>
      <form class="row" id="fd" role="search"><label>Search title or creator<input type="search" name="q" value="${esc(search)}"></label>
        <label>Show<select name="only"><option value="">All</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === only ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <button type="submit">Search</button></form>
      <p class="say" id="dsay" role="status" aria-live="polite"></p>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Discovery</th><th>Rights</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr data-id="${esc(r.id)}"><td><a href="/#d-${esc(r.id)}" target="_blank" rel="noopener">${esc(r.title)}</a><br><span class="muted">${esc(r.kind.replace(/_/g, ' '))}${r.creator ? ' · ' + esc(r.creator) : ''} · ${esc(r.source_name || '')} · ${when(r.created_at)}</span></td>
        <td>${esc(r.license || '')}<br><span class="muted">${esc(r.rights_status.replace(/_/g, ' '))}</span></td>
        <td><select name="status" aria-label="Status of ${esc(r.title)}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><button class="quiet save" type="button">Save</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing here yet.</td></tr>'}
      </tbody></table></div>`);
    $('#fd').onsubmit = e => { e.preventDefault(); discoveries(e.target.q.value.trim(), e.target.only.value); };
    main.querySelectorAll('.save').forEach(b => b.onclick = async () => {
      const tr = b.closest('tr');
      const { error } = await sb.from('discoveries').update({ status: tr.querySelector('[name=status]').value }).eq('id', tr.dataset.id);
      say($('#dsay'), error ? error.message : 'Saved.', !error);
    });
  }

  // ---------- Review: contributions waiting for a decision (migration 0007) ----------
  const SUBSTATUS = { pending: 'Waiting for review', changes_requested: 'Changes requested', published: 'Published', rejected: 'Not accepted', removed: 'Removed', withdrawn: 'Withdrawn' };
  const RIGHTS = { found: 'Found by the contributor (credit optional)', own_work: 'Contributor’s own work', public_domain: 'Public domain (contributor says)', open_license: 'Open license (contributor says)', link_only: 'Link only' };
  const RELS = { historical_origin: 'Historical origin', cultural_context: 'Cultural context', influence: 'Influence', modern_interpretation: 'Modern take', personal_expression: 'Personal expression', adjacent_reference: 'Nearby reference' };
  async function call(action, body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch('/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    return j;
  }
  async function review(only = 'waiting', msg = '') {
    let q = sb.from('submissions').select('*').order('created_at', { ascending: only === 'waiting' }).limit(100);
    q = only === 'waiting' ? q.in('status', ['pending']) : only === 'all' ? q : q.eq('status', only);
    const res = await q;
    if (res.error) return show(`<h1>Review</h1><p class="say error">Contributions aren’t set up yet. Run <code>supabase/migrations/0007_contributions.sql</code> (docs/SETUP-ACCOUNTS.md, step 13), then reload.</p><p class="muted">(${esc(res.error.message)})</p>`);
    const rows = res.data;
    const ids = [...new Set(rows.map(r => r.user_id))];
    const [people, notes] = await Promise.all([
      ids.length ? sb.rpc('admin_users', { search: '', max_rows: 500 }).then(r => r.data || []) : [],
      rows.length ? sb.from('submission_notes').select('*').in('submission_id', rows.map(r => r.id)).order('id') : { data: [] }
    ]);
    const who = id => { const p = people.find(x => x.id === id); return p ? `@${esc(p.username || '(no username)')} · ${esc(p.role || 'member')}` : 'a member'; };
    const notesOf = id => (notes.data || []).filter(n => n.submission_id === id);
    const link = u => u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${esc(u.length > 70 ? u.slice(0, 70) + '…' : u)}</a>` : '';
    show(`<h1>Review</h1><p class="muted">What members sent, after the automatic checks. Nothing appears on the site until you press <b>Publish</b>. “Ask for changes” and “Don’t accept” send your message to the contributor. Internal notes are only for admins. Every decision is in the activity log.</p>
      <p class="say ${msg ? 'ok' : ''}" id="rsay" role="status" aria-live="polite">${esc(msg)}</p>
      <form class="row" id="rf"><label>Show<select name="only">${[['waiting', 'Waiting for review'], ['changes_requested', 'Changes requested'], ['published', 'Published'], ['rejected', 'Not accepted'], ['removed', 'Removed'], ['all', 'Everything']].map(([k, l]) => `<option value="${k}" ${k === only ? 'selected' : ''}>${l}</option>`).join('')}</select></label><button type="submit">Show</button></form>
      <div class="queue">${rows.map(r => `<article class="sub" data-id="${esc(r.id)}">
        <div class="subpic">${r.kind === 'upload' ? '<span class="muted">Loading picture…</span>' : r.card?.kind === 'video' ? `<img src="${esc(r.card.thumb)}" alt="">` : ''}</div>
        <div class="subbody">
          <h2>${esc(r.title)} <span class="pill">${SUBSTATUS[r.status] || r.status}</span></h2>
          <p class="muted">${{ upload: 'Picture upload', link: 'Link', knowledge: 'Knowledge' }[r.kind]} from ${who(r.user_id)} · ${when(r.created_at)}</p>
          ${r.note ? `<p class="subnote">${esc(r.note)}</p>` : ''}
          <dl>
            ${r.url ? `<dt>Link</dt><dd>${link(r.url)}${r.card?.kind ? ` <span class="muted">(shown as: ${esc({ video: 'YouTube video', embed: 'Spotify player', image: 'picture', link: 'link card' }[r.card.kind] || r.card.kind)})</span>` : ''}</dd>` : ''}
            ${r.sources?.length ? `<dt>Sources</dt><dd>${r.sources.map(link).join('<br>')}</dd>` : ''}
            ${r.creator ? `<dt>Made by</dt><dd>${esc(r.creator)}</dd>` : ''}${r.date_label ? `<dt>Date</dt><dd>${esc(r.date_label)}</dd>` : ''}
            ${r.archive_id ? `<dt>Answers</dt><dd>An <a href="#archives">Open Archives</a> request</dd>` : ''}
            <dt>Aesthetics</dt><dd>${r.aesthetics.map(a => `<a href="/#t-${esc(a)}" target="_blank" rel="noopener">${esc(a.replace(/-/g, ' '))}</a>`).join(', ')} · ${esc(RELS[r.relationship] || r.relationship)}</dd>
            <dt>Rights</dt><dd>${esc(RIGHTS[r.rights_basis] || r.rights_basis)}${r.license ? ' · ' + esc(r.license) : ''}${r.width ? ` · ${r.width} × ${r.height} px, ${Math.round(r.file_size / 1024)} KB` : ''}</dd>
          </dl>
          <div class="flags"><b>Automatic check:</b> ${(r.screening?.flags || []).length ? `<ul>${r.screening.flags.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : '<span class="ok">nothing unusual found.</span>'}</div>
          ${r.review_note ? `<p><b>Message sent:</b> ${esc(r.review_note)}</p>` : ''}
          ${notesOf(r.id).length ? `<div class="inotes"><b>Internal notes</b><ul>${notesOf(r.id).map(n => `<li>${esc(n.note)} <span class="muted">${when(n.created_at)}</span></li>`).join('')}</ul></div>` : ''}
          <form class="decide">
            ${['pending', 'changes_requested'].includes(r.status) || r.status === 'published' ? `<label>Message to the contributor (needed to ask for changes or not accept)<textarea name="message" rows="2" maxlength="1000"></textarea></label>` : ''}
            <label>Internal note (admins only)<textarea name="note" rows="1" maxlength="2000"></textarea></label>
            <p>${['pending', 'changes_requested'].includes(r.status) ? '<button type="button" data-d="publish">Publish</button> <button type="button" class="quiet" data-d="changes">Ask for changes</button> <button type="button" class="quiet" data-d="reject">Don’t accept</button> ' : ''}${r.status === 'published' ? `<a href="/#d-${esc(r.discovery_id)}" target="_blank" rel="noopener">View on the site ↗</a> <button type="button" class="quiet" data-d="remove">Take down</button> ` : ''}<button type="button" class="quiet" data-d="note">Save note only</button></p>
          </form>
        </div></article>`).join('') || '<p class="muted">Nothing here.</p>'}</div>`);
    $('#rf').onsubmit = e => { e.preventDefault(); review(e.target.only.value); };
    main.querySelectorAll('article.sub').forEach(async a => {
      const r = rows.find(x => x.id === a.dataset.id);
      if (r.kind === 'upload' && (r.file_path || r.card?.url)) {
        try { const j = await call('review-media', { id: r.id }); a.querySelector('.subpic').innerHTML = j.url ? `<a href="${esc(j.url)}" target="_blank" rel="noopener"><img src="${esc(j.url)}" alt="The uploaded picture"></a>` : ''; }
        catch (e) { a.querySelector('.subpic').textContent = e.message; }
      } else if (r.kind === 'upload') a.querySelector('.subpic').textContent = 'Picture deleted.';
      a.querySelectorAll('.decide button').forEach(b => b.onclick = async () => {
        const f = a.querySelector('.decide'), d = b.dataset.d;
        if (d === 'remove' && !confirm('Take this down from the whole site? It stays recorded and the contributor sees it as removed.')) return;
        a.querySelectorAll('button').forEach(x => x.disabled = true);
        try {
          await call('review', { id: r.id, decision: d, message: f.message?.value || '', note: f.note.value });
          review(only, { publish: `Published “${r.title}”.`, changes: 'Sent back for changes.', reject: 'Not accepted; the contributor sees your message.', remove: 'Taken down.', note: 'Note saved.' }[d]);
        } catch (e) { say($('#rsay'), e.message, false); a.querySelectorAll('button').forEach(x => x.disabled = false); }
      });
    });
  }

  // ---------- Reports and copyright notices (migration 0009) ----------
  const REASON = { copyright: 'Copyright notice', hate: 'Hate or extremism', harassment: 'Harassment', sexual: 'Sexual content', violence: 'Violence or gore', self_harm: 'Self-harm', spam: 'Spam or scam', misinformation: 'Wrong information', wrong_aesthetic: 'Wrong aesthetic', other: 'Something else' };
  const REPSTATUS = { open: 'Waiting', disputed: 'Disputed by the contributor', removed: 'Taken down', kept: 'Kept', restored: 'Put back' };
  async function reports(only = 'waiting', msg = '') {
    let q = sb.from('reports').select('*, discoveries(id, title, kind, media_url, source_url, status, origin, data), trails(id, title, is_public, taken_down_at), collections(id, title, is_public, taken_down_at), publications(id, title, concept, format, status)').order('created_at', { ascending: only === 'waiting' }).limit(100);
    q = only === 'waiting' ? q.in('status', ['open', 'disputed']) : only === 'all' ? q : q.eq('status', only);
    const res = await q;
    if (res.error) return show(`<h1>Reports</h1><p class="say error">Reports aren’t set up yet. Run <code>supabase/migrations/0009_reports.sql</code> (docs/SETUP-ACCOUNTS.md, step 15), then reload.</p><p class="muted">(${esc(res.error.message)})</p>`);
    const rows = res.data;
    const people = rows.some(r => r.reporter_id || r.target_user) ? (await sb.rpc('admin_users', { search: '', max_rows: 500 })).data || [] : [];
    const who = id => { const p = people.find(x => x.id === id); return p ? `@${esc(p.username || '(no username)')}` : 'a member'; };
    const targets = [...new Set(rows.map(r => r.target_user).filter(Boolean))];
    const strikes = {};
    if (targets.length) {
      const { data } = await sb.from('reports').select('target_user, discovery_id').eq('kind', 'copyright').eq('status', 'removed').in('target_user', targets);
      for (const x of data || []) (strikes[x.target_user] ||= new Set()).add(x.discovery_id);
    }
    const keyOf = r => r.discovery_id || r.trail_id || r.collection_id || r.profile_id || r.publication_id;
    const others = {};   // how many reports each item has in this list
    for (const r of rows) others[keyOf(r)] = (others[keyOf(r)] || 0) + 1;
    // Members' own things (migration 0017): a shared trail, a public collection, a profile.
    const uname = id => people.find(x => x.id === id)?.username;
    const thing = r => {
      const t = r.subject === 'trail' ? r.trails : r.subject === 'collection' ? r.collections : r.subject === 'publication' ? r.publications && { ...r.publications, title: r.publications.title || r.publications.concept || 'A ' + r.publications.format } : null;
      const name = r.subject === 'profile' ? (uname(r.profile_id) ? '@' + uname(r.profile_id) : 'a profile') : t?.title || r.subject;
      const href = r.subject === 'trail' ? '/#trail-' + r.trail_id : r.subject === 'collection' ? '/#c-' + r.collection_id : r.subject === 'publication' ? '/#p-' + r.publication_id : uname(r.profile_id) ? '/#u-' + uname(r.profile_id) : '';
      const label = { trail: 'Shared trail', collection: 'Public collection', profile: 'Profile', publication: 'Post' }[r.subject];
      return { name, href, label, gone: r.subject !== 'profile' && !t };
    };
    const link = u => u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${esc(u.length > 70 ? u.slice(0, 70) + '…' : u)}</a>` : '';
    const pic = d => { const u = d?.media_url || d?.data?.thumb || (d?.data?.kind === 'image' ? d.data.url : ''); return /^https:\/\//.test(u || '') ? `<img src="${esc(u)}" alt="">` : `<span class="muted">${esc(d?.kind?.replace(/_/g, ' ') || '')}</span>`; };
    show(`<h1>Reports</h1><p class="muted">What people reported, and copyright notices from owners. <b>Take down</b> hides it everywhere at once; a contributor’s post shows them as removed, with your message. Copyright takedowns of members’ posts count as strikes: at the limit (Switches → strike limit, normally 3) the member can no longer contribute. The contributor can dispute a copyright takedown once; then you can <b>Put it back</b>. If three different members report something, it’s hidden until you decide.</p>
      <p class="say ${msg ? 'ok' : ''}" id="rsay" role="status" aria-live="polite">${esc(msg)}</p>
      <form class="row" id="rf"><label>Show<select name="only">${[['waiting', 'Waiting for a decision'], ['removed', 'Taken down'], ['kept', 'Kept'], ['restored', 'Put back'], ['all', 'Everything']].map(([k, l]) => `<option value="${k}" ${k === only ? 'selected' : ''}>${l}</option>`).join('')}</select></label><button type="submit">Show</button></form>
      <div class="queue">${rows.map(r => { const d = r.discoveries, th = r.subject && r.subject !== 'discovery' ? thing(r) : null; return `<article class="sub rep" data-id="${esc(r.id)}">
        <div class="subpic">${th ? `<span class="muted">${esc(th.label)}</span>` : pic(d)}</div>
        <div class="subbody">
          <h2>${esc(REASON[r.reason] || r.reason)}: ${esc(th ? th.name : d?.title || 'item')} <span class="pill">${esc(REPSTATUS[r.status] || r.status)}</span></h2>
          <p class="muted">${r.kind === 'copyright' ? `From <b>${esc(r.claimant_name)}</b> &lt;${esc(r.claimant_email)}&gt;` : `Reported by ${who(r.reporter_id)}`} · ${when(r.created_at)}${others[keyOf(r)] > 1 ? ` · <b>${others[keyOf(r)]} reports</b> on this item` : ''}</p>
          ${r.details ? `<p class="subnote">${esc(r.details)}</p>` : ''}
          <dl>
            ${th ? `<dt>${esc(th.label)}</dt><dd>${th.gone ? 'Deleted by its owner' : `${th.href ? `<a href="${esc(th.href)}" target="_blank" rel="noopener">Open it ↗</a> · ` : ''}${r.status === 'open' ? 'Taking it down makes it private and its owner can’t make it public again until you put it back. They’re told it was made private after a report, never by whom.' : ''}`}</dd>
            <dt>Owner</dt><dd>${who(r.target_user)}</dd>` : `<dt>The item</dt><dd>${d ? `<a href="/#d-${esc(d.id)}" target="_blank" rel="noopener">Open its page ↗</a> · ${esc(d.status === 'published' ? 'showing on the site' : d.status === 'quarantined' ? 'hidden while reports are looked at' : 'not showing')}${d.source_url ? ' · source: ' + link(d.source_url) : ''}` : 'Deleted'}</dd>`}
            ${th ? '' : r.target_user ? `<dt>Shared by</dt><dd>${who(r.target_user)} · ${(strikes[r.target_user]?.size || 0)} copyright strike${strikes[r.target_user]?.size === 1 ? '' : 's'}</dd>` : `<dt>Shared by</dt><dd>Found by Rabbit Hole (not a member’s post)</dd>`}
            ${r.kind === 'copyright' ? `${r.original_url ? `<dt>Their original</dt><dd>${link(r.original_url)}</dd>` : ''}<dt>Signed</dt><dd>${esc(r.signature)} (both statements ticked)</dd>` : ''}
            ${r.counter_at ? `<dt>Dispute</dt><dd><b>${esc(r.counter_name)}</b>, ${when(r.counter_at)}: ${esc(r.counter_statement)}</dd>` : ''}
            ${r.resolved_at ? `<dt>Decided</dt><dd>${when(r.resolved_at)}${r.decision_note ? ' · ' + esc(r.decision_note) : ''}</dd>` : ''}
          </dl>
          <form class="decide">
            ${['open', 'disputed', 'removed'].includes(r.status) && r.target_user && !th ? '<label>Message to the contributor (optional; a plain reason is sent if empty)<textarea name="message" rows="2" maxlength="1000"></textarea></label>' : ''}
            ${['open', 'disputed', 'removed'].includes(r.status) ? '<label>Internal note (admins only)<textarea name="note" rows="1" maxlength="1000"></textarea></label>' : ''}
            <p>${r.status === 'open' ? '<button type="button" data-d="remove">Take down</button> <button type="button" class="quiet" data-d="keep">Keep it</button>' : ''}${r.status === 'disputed' ? '<button type="button" data-d="restore">Put it back</button> <button type="button" class="quiet" data-d="remove">Leave it down</button>' : ''}${r.status === 'removed' ? '<button type="button" class="quiet" data-d="restore">Put it back</button>' : ''}${r.kind === 'copyright' ? ` <a href="mailto:${esc(r.claimant_email)}?subject=${encodeURIComponent('Your copyright notice to Rabbit Hole')}">Email them</a>` : ''}</p>
          </form>
        </div></article>`; }).join('') || '<p class="muted">Nothing here.</p>'}</div>`);
    $('#rf').onsubmit = e => { e.preventDefault(); reports(e.target.only.value); };
    main.querySelectorAll('article.rep').forEach(a => {
      const r = rows.find(x => x.id === a.dataset.id);
      a.querySelectorAll('.decide button').forEach(b => b.onclick = async () => {
        const f = a.querySelector('.decide'), d = b.dataset.d;
        if (d === 'remove' && r.status === 'open' && !confirm('Take this down from the whole site?')) return;
        a.querySelectorAll('button').forEach(x => x.disabled = true);
        try {
          const j = await call('resolve', { id: r.id, decision: d, message: f.message?.value || '', note: f.note?.value || '' });
          reports(only, { remove: 'Taken down.' + (j.restricted ? ' That member has reached the strike limit and can no longer contribute (undo in Members).' : '') + (j.warning ? ' ' + j.warning : ''), keep: 'Kept. The report is closed.', restore: 'Put back on the site.' }[d]);
        } catch (e) { say($('#rsay'), e.message, false); a.querySelectorAll('button').forEach(x => x.disabled = false); }
      });
    });
  }

  // ---------- Beta: real numbers, and members' feedback (migration 0018) ----------
  const FBKIND = { idea: 'Idea', problem: 'Something’s wrong', praise: 'Something they love', other: 'Something else' };
  const FBSTATUS = { new: 'New', read: 'Read', done: 'Done' };
  async function beta(only = 'new', msg = '') {
    let q = sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(200);
    if (only !== 'all') q = q.eq('status', only);
    const [n, fb] = await Promise.all([sb.rpc('beta_numbers'), q]);
    if (n.error || fb.error) return show(`<h1>Beta</h1><p class="say error">The beta tools aren’t set up yet. Run <code>supabase/migrations/0018_beta.sql</code> (docs/SETUP-ACCOUNTS.md, step 24), then reload.</p><p class="muted">(${esc((n.error || fb.error).message)})</p>`);
    const N = n.data, rows = fb.data || [];
    const people = rows.length ? (await sb.rpc('admin_users', { search: '', max_rows: 500 })).data || [] : [];
    const who = id => { const p = people.find(x => x.id === id); return p?.username ? '@' + esc(p.username) : 'a member'; };
    const stat = (v, label) => `<div class="stat"><b>${esc(v ?? '—')}</b><span>${esc(label)}</span></div>`;
    const mb = b => b == null ? 'not available here' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
    const share = (b, limit) => b == null ? '' : ` (${Math.max(b / limit * 100, 0).toFixed(b / limit < .01 ? 2 : 0)}%)`;
    const hours = h => h == null ? '—' : h < 1 ? 'under an hour' : h < 48 ? `${h} hours` : `${(h / 24).toFixed(1)} days`;
    const speed = (d, what) => !d || !d.decided ? `<p>No ${what} decided in the last 30 days.</p>` : `<p><b>${esc(d.decided)}</b> ${what} decided in the last 30 days. Half were decided within <b>${esc(hours(d.median_hours))}</b>; 9 in 10 within <b>${esc(hours(d.p90_hours))}</b>.</p>`;
    const W = N.waiting, P = N.people, A = N.activity_7d, Z = N.size;
    show(`<h1>Beta</h1>
      <p class="muted">Real numbers from the database, for running the invite-only beta: who joined and came back, how much moderation there is, and how close you are to the free plan’s limits. Nothing here is estimated.</p>
      <h2>People</h2><div class="grid">
        ${stat(P.members, 'members')}${stat(P.joined_7d, 'joined in the last 7 days')}${stat(P.active_7d, 'signed in during the last 7 days')}${stat(P.active_30d, 'signed in during the last 30 days')}${stat(P.onboarded, 'finished the welcome steps')}${stat(P.invite_uses + ' of ' + P.invites, 'invites used (of invites made)')}
      </div>
      <h3>In the last 7 days</h3><div class="grid">
        ${stat(A.saves, 'saves')}${stat(A.submissions, 'contributions sent')}${stat(A.trails, 'trails saved')}${stat(A.reports, 'reports sent')}${stat(A.feedback, 'feedback sent')}
      </div>
      <h2>Moderation</h2>
      <div class="grid">
        ${stat(W.submissions, 'contributions waiting' + (W.oldest_submission_hours != null ? ` (oldest: ${hours(W.oldest_submission_hours)})` : ''))}
        ${stat(W.reports, 'reports waiting' + (W.oldest_report_hours != null ? ` (oldest: ${hours(W.oldest_report_hours)})` : ''))}
        ${stat(W.edits, 'suggested edits waiting')}${stat(W.connections, 'suggested connections waiting')}${stat(W.feedback, 'new feedback')}
      </div>
      <h3>How long decisions take</h3>
      ${speed(N.decisions_30d.submissions, 'contributions')}${speed(N.decisions_30d.reports, 'reports')}
      <p class="muted">Time is counted from when something was sent until you decided it. It isn’t your working time, but it shows whether the queue is keeping up.</p>
      <h2>Space on the free plan</h2>
      <ul class="plain">
        <li><b>Database:</b> ${mb(Z.database_bytes)} of 500 MB${share(Z.database_bytes, 500 * 1048576)}.</li>
        <li><b>Files</b> (contributed pictures): ${mb(Z.storage_bytes)}${Z.storage_bytes != null ? ' of 1 GB' + share(Z.storage_bytes, 1024 * 1048576) : ''}.${(Z.storage_buckets || []).length ? ' ' + Z.storage_buckets.map(b => `${esc(b.bucket)}: ${esc(b.files)} files, ${mb(b.bytes)}`).join('; ') + '.' : ''}</li>
        <li><b>Members signing in each month:</b> ${esc(P.active_30d)} of 50,000.</li>
        <li><b>Biggest tables:</b> ${(Z.biggest_tables || []).map(t => `${esc(t.table)} ${mb(t.bytes)}`).join(', ')}.</li>
      </ul>
      <p class="muted">These are the Supabase Free plan’s limits as of the Phase 0 audit. Website traffic and server time are counted by Vercel, which Studio can’t read: see your Vercel dashboard → Usage.</p>
      <h2 id="fb">Feedback</h2>
      <p class="say ${msg ? 'ok' : ''}" id="fsay" role="status" aria-live="polite">${esc(msg)}</p>
      <form class="row" id="ff"><label>Show<select name="only">${[['new', 'New'], ['read', 'Read'], ['done', 'Done'], ['all', 'Everything']].map(([k, l]) => `<option value="${k}" ${k === only ? 'selected' : ''}>${l}</option>`).join('')}</select></label><button type="submit">Show</button></form>
      <div class="queue">${rows.map(f => `<article class="sub fbitem" data-id="${esc(f.id)}">
        <div class="subbody">
          <h3>${esc(FBKIND[f.kind] || f.kind)} <span class="pill">${esc(FBSTATUS[f.status] || f.status)}</span></h3>
          <p class="muted">From ${who(f.user_id)} · ${when(f.created_at)}${f.page ? ` · on <a href="/${esc(f.page)}" target="_blank" rel="noopener">${esc(f.page)}</a>` : ''}</p>
          <p class="subnote">${esc(f.message)}</p>
          <form class="decide">
            <label>Your reply (they see it, and get a notification)<textarea name="reply" rows="2" maxlength="1000">${esc(f.reply || '')}</textarea></label>
            <p><button type="button" data-f="reply">Save reply</button>
            ${f.status !== 'read' ? '<button type="button" class="quiet" data-f="read">Mark as read</button>' : ''}
            ${f.status !== 'done' ? '<button type="button" class="quiet" data-f="done">Mark as done</button>' : ''}
            <button type="button" class="danger" data-f="delete">Delete</button></p>
          </form>
        </div></article>`).join('') || '<p class="muted">Nothing here.</p>'}</div>`);
    $('#ff').onsubmit = e => { e.preventDefault(); beta(e.target.only.value); };
    main.querySelectorAll('article.fbitem').forEach(a => a.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => {
      const id = a.dataset.id, d = b.dataset.f, reply = a.querySelector('[name=reply]').value.trim();
      if (d === 'delete' && !confirm('Delete this feedback for good?')) return;
      const r = d === 'delete' ? await sb.from('feedback').delete().eq('id', id)
        : await sb.from('feedback').update(d === 'reply' ? { reply: reply || null, status: 'read' } : { status: d }).eq('id', id);
      if (r.error) return say($('#fsay'), r.error.message, false);
      beta(only, { reply: reply ? 'Reply saved. They’ll get a notification.' : 'Reply removed.', read: 'Marked as read.', done: 'Marked as done.', delete: 'Deleted.' }[d]);
    }));
  }

  // ---------- Edits: members' suggested changes to aesthetic pages (migration 0011) ----------
  const SKIND = { add_fact: 'Add a fact', correct_fact: 'Correct a fact', related: 'Related aesthetic', decade: 'Decade or period', intro: 'Introduction' };
  const SSTATUS = { pending: 'Waiting', accepted: 'Accepted', declined: 'Not accepted', withdrawn: 'Withdrawn' };
  async function edits(only = 'pending', msg = '') {
    let q = sb.from('page_suggestions').select('*').order('created_at', { ascending: only === 'pending' }).limit(100);
    if (only !== 'all') q = q.eq('status', only);
    const res = await q;
    if (res.error) return show(`<h1>Edits</h1><p class="say error">Suggested edits aren’t set up yet. Run <code>supabase/migrations/0011_trust_and_suggestions.sql</code> (docs/SETUP-ACCOUNTS.md, step 17), then reload.</p><p class="muted">(${esc(res.error.message)})</p>`);
    const rows = res.data;
    const people = rows.length ? (await sb.rpc('admin_users', { search: '', max_rows: 500 })).data || [] : [];
    const who = id => { const p = people.find(x => x.id === id); return p ? `@${esc(p.username || '(no username)')} · ${esc(p.role || 'member')}` : 'a member'; };
    const link = u => u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${esc(u.length > 70 ? u.slice(0, 70) + '…' : u)}</a>` : '';
    show(`<h1>Edits</h1><p class="muted">Members’ suggested changes to aesthetic pages. Nothing changes until you press <b>Accept</b>; you can tidy the wording first. Accepted changes credit the member on the page, and the page keeps its earlier version (Pages → Earlier versions). “Don’t accept” sends your message to the member.</p>
      <p class="say ${msg ? 'ok' : ''}" id="esay" role="status" aria-live="polite">${esc(msg)}</p>
      <form class="row" id="ef"><label>Show<select name="only">${Object.entries({ pending: 'Waiting', accepted: 'Accepted', declined: 'Not accepted', all: 'Everything' }).map(([k, l]) => `<option value="${k}" ${k === only ? 'selected' : ''}>${l}</option>`).join('')}</select></label><button type="submit">Show</button></form>
      <div class="queue">${rows.map(r => `<article class="sub sug" data-id="${esc(r.id)}"><div class="subbody">
        <h2>${esc(SKIND[r.kind] || r.kind)}: <a href="/#t-${esc(r.aesthetic)}" target="_blank" rel="noopener">${esc(r.aesthetic.replace(/-/g, ' '))}</a> <span class="pill">${esc(SSTATUS[r.status] || r.status)}</span></h2>
        <p class="muted">From ${who(r.user_id)} · ${when(r.created_at)}</p>
        ${r.note ? `<p class="subnote"><b>Why:</b> ${esc(r.note)}</p>` : ''}
        <dl>
          ${r.original ? `<dt>Now</dt><dd>${esc(r.original)}</dd>` : ''}
          <dt>${r.kind === 'related' ? 'Related' : 'Suggested'}</dt><dd>${esc(r.text || '')}</dd>
          ${r.fact_kind && r.kind !== 'intro' ? `<dt>Kind</dt><dd>${r.fact_kind === 'documented' ? 'Documented' : 'Interpretation'}</dd>` : ''}
          ${r.source ? `<dt>Source</dt><dd>${link(r.source)}</dd>` : ''}
          ${r.review_note ? `<dt>Your message</dt><dd>${esc(r.review_note)}</dd>` : ''}
        </dl>
        ${r.status === 'pending' ? `<form class="decide">
          ${r.kind !== 'related' ? `<label>Wording (you can tidy it before accepting)<textarea name="text" rows="${r.kind === 'intro' ? 4 : 2}" maxlength="1200">${esc(r.text || '')}</textarea></label>` : ''}
          ${['add_fact', 'correct_fact'].includes(r.kind) ? `<label>Kind<select name="fact_kind"><option value="documented" ${r.fact_kind === 'documented' ? 'selected' : ''}>Documented (needs a source)</option><option value="interpretation" ${r.fact_kind === 'interpretation' ? 'selected' : ''}>Interpretation</option></select></label>` : ''}
          ${['add_fact', 'correct_fact', 'intro'].includes(r.kind) ? `<label>Source<input name="source" type="url" maxlength="500" value="${esc(r.source || '')}" placeholder="https://…"></label>` : ''}
          <label>Message to the member (needed to not accept; optional when accepting)<textarea name="message" rows="2" maxlength="1000"></textarea></label>
          <p><button type="button" data-d="accept">Accept</button> <button type="button" class="quiet" data-d="decline">Don’t accept</button></p>
        </form>` : ''}
      </div></article>`).join('') || '<p class="muted">Nothing here.</p>'}</div>`);
    $('#ef').onsubmit = e => { e.preventDefault(); edits(e.target.only.value); };
    main.querySelectorAll('article.sug').forEach(a => a.querySelectorAll('.decide button').forEach(b => b.onclick = async () => {
      const f = a.querySelector('.decide'), d = b.dataset.d;
      a.querySelectorAll('button').forEach(x => x.disabled = true);
      try {
        await call('suggest-review', { id: a.dataset.id, decision: d, message: f.message.value, ...(f.text ? { text: f.text.value } : {}), ...(f.fact_kind ? { fact_kind: f.fact_kind.value } : {}), ...(f.source ? { source: f.source.value.trim() } : {}) });
        edits(only, d === 'accept' ? 'Accepted. The page updates within about 2 minutes.' : 'Not accepted; the member sees your message.');
      } catch (e) { say($('#esay'), e.message, false); a.querySelectorAll('button').forEach(x => x.disabled = false); }
    }));
  }

  // ---------- Pages: the founder's corrections for one aesthetic page (migration 0006) ----------
  const slugify = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let dirNames = null;
  const directoryNames = async () => (dirNames ||= await fetch('/api/directory').then(r => r.ok ? r.json() : {}).then(d => d.names || []).catch(() => []));
  const KIND = { documented: 'Documented (needs a source)', interpretation: 'Interpretation (opinion or modern reading)' };
  const FACETS = { palette: 'Colour palette', typography: 'Typography', motifs: 'Motifs', materials: 'Materials', textures: 'Textures', silhouettes: 'Silhouettes',
    architecture: 'Architecture', periods: 'Periods', artists: 'Artists', designers: 'Designers', influences: 'Influences', music: 'Music' };
  const DNAKIND = { documented: 'Documented (needs a source)', interpretation: 'Interpretation', editorial: 'Editorial suggestion' };
  const REL = { historical_origin: 'Historical origin', cultural_context: 'Cultural context', influence: 'Influence', modern_interpretation: 'Modern take', personal_expression: 'Personal expression', adjacent_reference: 'Nearby reference' };

  async function pages() {
    const rows = await sb.from('aesthetic_pages').select('aesthetic, title, facts, related, hidden_media, intro, updated_at').order('updated_at', { ascending: false });
    if (rows.error) return show(`<h1>Pages</h1><p class="say error">The pages table isn’t there yet. Run <code>supabase/migrations/0006_aesthetic_pages.sql</code> in the Supabase SQL Editor (see docs/SETUP-ACCOUNTS.md, step 12), then reload.</p><p class="muted">(${esc(rows.error.message)})</p>`);
    const feat = await sb.from('discovery_aesthetics').select('aesthetic').eq('featured', true);
    const counts = {}; for (const f of feat.data || []) counts[f.aesthetic] = (counts[f.aesthetic] || 0) + 1;
    show(`<h1>Pages</h1><p class="muted">Correct and enrich any aesthetic page: its introduction and decade, facts marked <b>documented</b> (with a source) or <b>interpretation</b>, related aesthetics, hidden pictures and featured finds. Changes show on the site within about 2 minutes. You can also press <b>★ Feature</b> or <b>Hide here</b> on any card while browsing a page.</p>
      <form class="row" id="fp" role="search"><label>Aesthetic<input name="t" list="plist" required autocomplete="off" placeholder="e.g. Cottagecore"></label><datalist id="plist"></datalist><button type="submit">Open</button></form>
      <h2>Edited pages (${rows.data.length})</h2>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Aesthetic</th><th>Facts</th><th>Related</th><th>Hidden pictures</th><th>Featured</th><th>Last change</th></tr></thead><tbody>
      ${rows.data.map(r => `<tr><td><a href="#pages/${esc(r.aesthetic)}">${esc(r.title)}</a></td><td>${r.facts.length}${r.intro ? ' + intro' : ''}</td><td>${r.related.length}</td><td>${r.hidden_media.length}</td><td>${counts[r.aesthetic] || 0}</td><td>${when(r.updated_at)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">None yet.</td></tr>'}
      </tbody></table></div>`);
    directoryNames().then(n => { if ($('#plist')) $('#plist').innerHTML = n.slice(0, 3000).map(t => `<option value="${esc(t)}">`).join(''); });
    $('#fp').onsubmit = async e => {
      e.preventDefault();
      const v = e.target.t.value.trim(), names = await directoryNames();
      const exact = names.find(n => n.toLowerCase() === v.toLowerCase()) || v;
      location.hash = '#pages/' + slugify(exact);
    };
  }

  async function pageEditor(slug) {
    if (!/^[a-z0-9-]{1,120}$/.test(slug)) return pages();
    const names = await directoryNames();
    const [pg, links] = await Promise.all([
      sb.from('aesthetic_pages').select('*').eq('aesthetic', slug).maybeSingle(),
      sb.from('discovery_aesthetics').select('discovery_id, relationship, featured, hidden, discoveries(id, title, kind, media_url, source_name, status)').eq('aesthetic', slug).order('featured', { ascending: false }).limit(200)
    ]);
    if (pg.error) return show(`<h1>Pages</h1><p class="say error">${esc(pg.error.message)}</p><p>Has migration 0006 been run?</p>`);
    const p = pg.data || { title: names.find(n => slugify(n) === slug) || slug.replace(/-/g, ' '), intro: '', intro_kind: null, intro_source: '', decade: '', facts: [], related: [], hidden_media: [] };
    const factRow = (f = {}, i = -1) => `<li class="fact" data-i="${i}"><textarea name="ftext" maxlength="600" rows="2" aria-label="Fact">${esc(f.text || '')}</textarea>
      <select name="fkind" aria-label="Kind of fact">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === (f.kind || 'documented') ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input name="fsrc" type="url" maxlength="500" placeholder="https://… source" value="${esc(f.source || '')}" aria-label="Source"><button type="button" class="quiet fdel">Remove</button></li>`;
    const finds = (links.data || []).filter(l => l.discoveries);
    // Aesthetic DNA (migration 0015): what the aesthetic is made of, each entry marked.
    const hasDna = !pg.data || 'dna' in pg.data;
    const dnaRow = (d = {}) => `<li class="fact dna"><select name="dfacet" aria-label="Part of the DNA">${Object.entries(FACETS).map(([k, v]) => `<option value="${k}" ${k === (d.facet || 'palette') ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input name="dtext" maxlength="300" aria-label="What it is" placeholder="e.g. Muted browns and deep greens" value="${esc(d.text || '')}">
      <select name="dkind" aria-label="Kind">${Object.entries(DNAKIND).map(([k, v]) => `<option value="${k}" ${k === (d.kind || 'interpretation') ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input name="dsrc" type="url" maxlength="500" placeholder="https://… source" value="${esc(d.source || '')}" aria-label="Source"><button type="button" class="quiet fdel">Remove</button></li>`;
    show(`<p><a href="#pages">← All pages</a> · <a href="/#t-${esc(slug)}" target="_blank" rel="noopener">Open the page ↗</a></p>
      <h1>${esc(p.title)}</h1>
      <p class="say" id="psay" role="status" aria-live="polite"></p>
      <form id="fpage" class="stack">
        <label>Name shown on the page<input name="title" required maxlength="200" value="${esc(p.title)}"></label>
        <fieldset><legend>Introduction (replaces the wiki’s first line; leave empty to keep it)</legend>
          <textarea name="intro" maxlength="2000" rows="3" aria-label="Introduction">${esc(p.intro || '')}</textarea>
          <label>This is<select name="intro_kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === (p.intro_kind || 'interpretation') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label>Source<input name="intro_source" type="url" maxlength="500" placeholder="https://…" value="${esc(p.intro_source || '')}"></label></fieldset>
        <label>Decade or period (replaces the wiki’s)<input name="decade" maxlength="80" value="${esc(p.decade || '')}" placeholder="e.g. 1970s–1980s"></label>
        <fieldset><legend>Facts (shown as “Notes from Rabbit Hole” near the top)</legend><ul class="facts-edit" id="facts">${p.facts.map((x, i) => factRow(x, i)).join('')}</ul>
          <button type="button" class="quiet" id="fadd">Add a fact</button></fieldset>
        ${hasDna ? `<fieldset><legend>Aesthetic DNA (shown as a card near the top). Keep what’s documented apart from modern readings.</legend><ul class="facts-edit" id="dna">${(p.dna || []).map(dnaRow).join('')}</ul>
          <button type="button" class="quiet" id="dadd">Add to the DNA</button></fieldset>` : '<p class="muted">Aesthetic DNA arrives with migration 0015 (docs/SETUP-ACCOUNTS.md, step 21).</p>'}
        <label>Related aesthetics (one per line, exact names; shown as a row of links)<textarea name="related" rows="4">${esc(p.related.join('\n'))}</textarea></label>
        <p><button type="submit">Save page</button> ${pg.data ? '<button type="button" class="quiet" id="preset">Reset to the wiki version</button>' : ''}</p>
      </form>
      <h2>Saved finds on this page (${finds.length})</h2>
      <p class="muted">Featured finds open the page and appear in Discover. Hidden ones disappear from this page only.</p>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Find</th><th>How it relates</th><th></th></tr></thead><tbody>
      ${finds.map(l => `<tr data-id="${esc(l.discovery_id)}"><td>${l.discoveries.media_url ? `<img class="thumb" src="${esc(l.discoveries.media_url)}" alt="" loading="lazy" referrerpolicy="no-referrer"> ` : ''}<a href="/#d-${esc(l.discovery_id)}" target="_blank" rel="noopener">${esc(l.discoveries.title)}</a><br><span class="muted">${esc(l.discoveries.kind.replace(/_/g, ' '))} · ${esc(l.discoveries.source_name || '')}${l.discoveries.status !== 'published' ? ' · <b>taken down</b>' : ''}</span></td>
        <td>${esc(REL[l.relationship] || l.relationship)}</td>
        <td><button type="button" class="quiet tog" data-f="featured" data-v="${!l.featured}">${l.featured ? 'Unfeature' : '★ Feature'}</button> <button type="button" class="quiet tog" data-f="hidden" data-v="${!l.hidden}">${l.hidden ? 'Show again' : 'Hide here'}</button></td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nothing saved from this aesthetic yet.</td></tr>'}
      </tbody></table></div>
      <h2>Earlier versions</h2>
      <div id="phist"><p class="muted">Loading…</p></div>
      <h2>Hidden pictures (${p.hidden_media.length})</h2>
      <ul class="hidden-media">${p.hidden_media.map(u => `<li><img class="thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer"> <code>${esc(u.slice(0, 90))}</code> <button type="button" class="quiet unhide" data-u="${esc(u)}">Show again</button></li>`).join('') || '<li class="muted">None. Press “Hide here” on a picture while browsing the page.</li>'}</ul>`);

    // Page history (migration 0011): every change keeps the version before it.
    (async () => {
      const h = await sb.from('aesthetic_page_revisions').select('id, before, changed_by, created_at').eq('aesthetic', slug).order('id', { ascending: false }).limit(30);
      const box = $('#phist'); if (!box) return;
      if (h.error) { box.innerHTML = '<p class="muted">Page history arrives with migration 0011 (docs/SETUP-ACCOUNTS.md, step 17).</p>'; return; }
      const people = h.data.length ? (await sb.rpc('admin_users', { search: '', max_rows: 200 })).data || [] : [];
      const who = id => { const x = people.find(u => u.id === id); return x ? '@' + esc(x.username || x.email) : 'the server'; };
      box.innerHTML = h.data.length ? `<p class="muted">Each line is how the page looked <b>before</b> a change. Restoring puts that version back (and keeps the current one here too).</p><ul class="hist">${h.data.map(v => `<li data-id="${v.id}">${when(v.created_at)}, changed by ${who(v.changed_by)}: ${v.before ? `${(v.before.facts || []).length} facts, ${(v.before.related || []).length} related${v.before.decade ? ', ' + esc(v.before.decade) : ''} <button type="button" class="quiet hrest">Restore this version</button>` : 'the page was first created (before that, the wiki version)'}</li>`).join('')}</ul>` : '<p class="muted">No changes yet.</p>';
      box.querySelectorAll('.hrest').forEach(b => b.onclick = async () => {
        const v = h.data.find(x => String(x.id) === b.closest('li').dataset.id).before;
        if (!confirm('Put this earlier version of the page back?')) return;
        const { error } = await sb.from('aesthetic_pages').update({ title: v.title, intro: v.intro, intro_kind: v.intro_kind, intro_source: v.intro_source, decade: v.decade, facts: v.facts, related: v.related, ...('dna' in v ? { dna: v.dna } : {}) }).eq('aesthetic', slug);
        if (error) return say($('#psay'), error.message, false);
        await pageEditor(slug); say($('#psay'), 'Restored. The page updates within about 2 minutes.', true);
      });
    })();
    const f = $('#fpage');
    $('#fadd').onclick = () => $('#facts').insertAdjacentHTML('beforeend', factRow());
    $('#facts').onclick = e => { if (e.target.closest('.fdel')) e.target.closest('li').remove(); };
    $('#dadd')?.addEventListener('click', () => $('#dna').insertAdjacentHTML('beforeend', dnaRow()));
    $('#dna')?.addEventListener('click', e => { if (e.target.closest('.fdel')) e.target.closest('li').remove(); });
    f.onsubmit = async e => {
      e.preventDefault();
      // Members' credit on a fact (suggested edits) is kept when the founder edits it.
      const facts = [...f.querySelectorAll('li.fact:not(.dna)')].map(li => { const old = p.facts[+li.dataset.i] || {}; return { ...(old.by ? { by: old.by } : {}), ...(old.improved_by ? { improved_by: old.improved_by } : {}), text: li.querySelector('[name=ftext]').value.trim(), kind: li.querySelector('[name=fkind]').value, source: li.querySelector('[name=fsrc]').value.trim() || undefined }; }).filter(x => x.text);
      const bad = facts.find(x => x.kind === 'documented' && !x.source) || facts.find(x => x.source && !/^https:\/\//.test(x.source));
      if (bad) return say($('#psay'), `“${bad.text.slice(0, 50)}…” needs a source starting with https:// (or mark it as an interpretation).`, false);
      const dna = [...f.querySelectorAll('li.dna')].map(li => ({ facet: li.querySelector('[name=dfacet]').value, text: li.querySelector('[name=dtext]').value.trim(), kind: li.querySelector('[name=dkind]').value, source: li.querySelector('[name=dsrc]').value.trim() || undefined })).filter(x => x.text);
      const badDna = dna.find(x => x.kind === 'documented' && !x.source) || dna.find(x => x.source && !/^https:\/\//.test(x.source));
      if (badDna) return say($('#psay'), `DNA: “${badDna.text.slice(0, 50)}” needs a source starting with https:// (or mark it as an interpretation or editorial suggestion).`, false);
      const intro = f.intro.value.trim();
      if (intro && f.intro_kind.value === 'documented' && !/^https:\/\//.test(f.intro_source.value.trim())) return say($('#psay'), 'A documented introduction needs a source starting with https://.', false);
      const related = [...new Set(f.related.value.split('\n').map(t => t.trim()).filter(Boolean))].map(t => names.find(n => n.toLowerCase() === t.toLowerCase()) || t);
      const unknown = related.filter(t => names.length && !names.includes(t));
      const row = { aesthetic: slug, title: f.title.value.trim(), intro: intro || null, intro_kind: intro ? f.intro_kind.value : null, intro_source: intro && f.intro_source.value.trim() ? f.intro_source.value.trim() : null,
        decade: f.decade.value.trim() || null, facts, related: related.slice(0, 24), hidden_media: p.hidden_media, ...(hasDna ? { dna } : {}) };
      const { error } = await sb.from('aesthetic_pages').upsert(row, { onConflict: 'aesthetic' });
      if (error) return say($('#psay'), error.message, false);
      await pageEditor(slug);
      say($('#psay'), 'Saved. The page updates within about 2 minutes.' + (unknown.length ? ` Note: ${unknown.join(', ')} ${unknown.length > 1 ? 'aren’t' : 'isn’t'} in the aesthetics list, so ${unknown.length > 1 ? 'those links open' : 'that link opens'} a search-style page.` : ''), true);
    };
    $('#preset')?.addEventListener('click', async () => {
      if (!confirm('Remove all your changes to this page (intro, facts, related, hidden pictures)? Featured finds stay featured.')) return;
      const { error } = await sb.from('aesthetic_pages').delete().eq('aesthetic', slug);
      if (error) return say($('#psay'), error.message, false);
      await pageEditor(slug); say($('#psay'), 'Back to the wiki version.', true);
    });
    main.querySelectorAll('.tog').forEach(b => b.onclick = async () => {
      const id = b.closest('tr').dataset.id;
      const v = b.dataset.v === 'true', patch = { [b.dataset.f]: v };
      if (b.dataset.f === 'hidden' && v) patch.featured = false;
      const { error } = await sb.from('discovery_aesthetics').update(patch).eq('discovery_id', id).eq('aesthetic', slug);
      if (error) return say($('#psay'), error.message, false);
      await pageEditor(slug); say($('#psay'), 'Saved.', true);
    });
    main.querySelectorAll('.unhide').forEach(b => b.onclick = async () => {
      const { error } = await sb.from('aesthetic_pages').update({ hidden_media: p.hidden_media.filter(u => u !== b.dataset.u) }).eq('aesthetic', slug);
      if (error) return say($('#psay'), error.message, false);
      await pageEditor(slug); say($('#psay'), 'That picture will show again.', true);
    });
  }

  // Safety decisions about whole aesthetics. The automatic list comes from scripts/safety-audit.js;
  // a decision made here always wins over it, and is recorded in the activity log.
  const LEVEL = { blocked: 'Blocked (never shown)', sensitive: 'Content note', ok: 'Allowed' };
  async function aesthetics(msg = '') {
    const [auto, rules] = await Promise.all([
      fetch('/api/directory?flags=1').then(r => r.ok ? r.json() : { flags: [] }).catch(() => ({ flags: [] })),
      sb.from('aesthetic_rules').select('title, level, note, updated_at').order('updated_at', { ascending: false })
    ]);
    if (rules.error) {
      return show(`<h1>Aesthetics</h1><p class="say error">The rules table isn’t there yet. Run <code>supabase/migrations/0005_aesthetic_rules.sql</code> in the Supabase SQL Editor (see docs/SETUP.md), then reload this page.</p><p class="muted">(${esc(rules.error.message)})</p>`);
    }
    const mine = new Map(rules.data.map(r => [r.title.toLowerCase(), r]));
    const autoRows = auto.flags.filter(f => !mine.has(f.title.toLowerCase())).sort((a, b) => a.level.localeCompare(b.level) || a.title.localeCompare(b.title));
    const pick = (cur, label) => `<select name="level" aria-label="${esc(label)}">${Object.entries(LEVEL).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
    show(`<h1>Aesthetics</h1><p class="muted">Which aesthetics Rabbit Hole leaves out or shows behind a content note. <b>Blocked</b> ones never appear anywhere and can’t be opened or saved. <b>Content note</b> ones open only after a “Show it” button and are never suggested. Your decisions override the automatic list and reach the whole site within about 15 minutes.</p>
      <p class="say" id="asay" role="status" aria-live="polite">${esc(msg)}</p>
      <h2>Add a decision</h2>
      <form class="row" id="fa"><label>Aesthetic (exact name, as on the site)<input name="title" required maxlength="200" list="alist" autocomplete="off"></label><datalist id="alist"></datalist>
        <label>Decision${pick('blocked', 'Decision')}</label><label>Reason (optional, shown on the content note)<input name="note" maxlength="200"></label><button type="submit">Save</button></form>
      <h2>Your decisions (${rules.data.length})</h2>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Aesthetic</th><th>Decision</th><th>Reason</th><th></th></tr></thead><tbody>
      ${rules.data.map(r => `<tr data-title="${esc(r.title)}"><td>${esc(r.title)}<br><span class="muted">${when(r.updated_at)}</span></td><td>${pick(r.level, 'Decision for ' + r.title)}</td><td><input name="note" maxlength="200" value="${esc(r.note || '')}" aria-label="Reason for ${esc(r.title)}"></td>
        <td><button class="quiet save" type="button">Save</button> <button class="quiet undo" type="button">Back to automatic</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">None yet.</td></tr>'}
      </tbody></table></div>
      <h2>Flagged automatically (${autoRows.length})</h2>
      <p class="muted">Found by reading each aesthetic’s name and opening paragraph${auto.generated ? ` (checked ${when(auto.generated)})` : ''}. The program can be wrong both ways: change any of these, or add one it missed above.</p>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>Aesthetic</th><th>Decision</th><th>Why</th><th></th></tr></thead><tbody>
      ${autoRows.map(f => `<tr data-title="${esc(f.title)}"><td><a href="/#t-${esc(f.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}" target="_blank" rel="noopener">${esc(f.title)}</a></td><td>${pick(f.level, 'Decision for ' + f.title)}</td>
        <td>${esc(f.reason)}${f.because && f.because !== 'title' ? `<br><span class="muted">“${esc(f.because)}”</span>` : '<br><span class="muted">from its name</span>'}<input type="hidden" name="note" value="${esc(f.reason)}"></td>
        <td><button class="quiet save" type="button">Save</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing flagged.</td></tr>'}
      </tbody></table></div>`);
    let names = [];
    fetch('/api/directory').then(r => r.ok ? r.json() : null).then(d => { if (d?.names) { names = d.names; $('#alist').innerHTML = names.slice(0, 3000).map(t => `<option value="${esc(t)}">`).join(''); } }).catch(() => {});
    const put = async (title, level, note) => {
      // Use the site's own spelling, and an existing decision's, so one aesthetic never gets two rules.
      title = [...mine.values()].find(r => r.title.toLowerCase() === title.toLowerCase())?.title || names.find(n => n.toLowerCase() === title.toLowerCase()) || title;
      const { error } = await sb.from('aesthetic_rules').upsert({ title, level, note: note || null }, { onConflict: 'title' });
      if (error) return say($('#asay'), error.message, false);
      aesthetics(`Saved: ${title} is now “${LEVEL[level]}”.`);
    };
    $('#fa').onsubmit = e => { e.preventDefault(); const f = e.target; put(f.title.value.trim(), f.level.value, f.note.value.trim()); };
    main.querySelectorAll('tbody .save').forEach(b => b.onclick = () => { const tr = b.closest('tr'); put(tr.dataset.title, tr.querySelector('[name=level]').value, tr.querySelector('[name=note]').value.trim()); });
    main.querySelectorAll('tbody .undo').forEach(b => b.onclick = async () => {
      const t = b.closest('tr').dataset.title;
      const { error } = await sb.from('aesthetic_rules').delete().eq('title', t);
      if (error) return say($('#asay'), error.message, false);
      aesthetics(`${t} is back to the automatic decision.`);
    });
  }

  async function log() {
    const rows = must(await sb.from('audit_log').select('*').order('id', { ascending: false }).limit(200));
    show(`<h1>Activity log</h1><p class="muted">The latest 200 recorded actions. Entries can’t be edited or deleted.</p>
      <div class="scroll" tabindex="0" role="region" aria-label="Table (scrolls sideways)"><table><thead><tr><th>When</th><th>What</th><th>Target</th><th>Details</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${when(r.created_at)}</td><td><code>${esc(r.action)}</code></td><td>${esc(r.target_type || '')} <code>${esc(String(r.target_id || '').slice(0, 12))}</code></td>
        <td><code>${esc(JSON.stringify(r.details))}</code></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>'}
      </tbody></table></div>`);
  }

  start().catch(e => show(`<h1>Studio</h1><p class="say error">${esc(e.message || e)}</p>`));
})();
