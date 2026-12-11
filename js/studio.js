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

  const VIEWS = { overview, switches, invites, members, discoveries, log };
  function route() {
    const k = location.hash.slice(1) || 'overview';
    const view = VIEWS[k] || overview;
    document.querySelectorAll('#tabs a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + (VIEWS[k] ? k : 'overview')));
    view().catch(e => show(`<h1>Something went wrong</h1><p class="say error">${esc(e.message || e)}</p>`));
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
      </div>
      ${s.saves != null ? `<h2>Library</h2><div class="grid">${stat(s.saves, 'saves')}${stat(s.collections, 'collections')}${stat(s.collections_public, 'public collections')}${s.follows != null ? stat(s.follows, 'aesthetics followed') + stat(s.onboarded, 'finished or skipped the welcome step') : ''}</div>` : ''}
      <h2>Infrastructure</h2><div class="grid">
        ${stat(fmtBytes(s.database_bytes), 'database size')}${stat(fmtBytes(s.storage_bytes), 'file storage used')}
      </div>
      <p class="muted">Submissions, reports and copyright requests appear here once those features exist. For bandwidth and billing, see the Vercel and Supabase dashboards: Studio can’t read them.</p>`);
  }

  const LABELS = {
    invite_only: 'Invite-only sign-ups', registrations_paused: 'Pause all new sign-ups', uploads_paused: 'Pause image uploads',
    submissions_paused: 'Pause all contributions', auto_publish_paused: 'Pause automatic publishing', admin_requires_mfa: 'Studio requires two-step sign-in',
    daily_submissions_new: 'Daily submissions for new members', max_upload_mb: 'Largest upload (MB)', feed_weights: 'Discover feed balance (%)',
    contribution_weights: 'Contribution ranking (%)'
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
      else if (typeof v === 'number') input = `<label class="inline"><input type="number" name="v" value="${v}" min="0" max="1000" class="w7"></label>`;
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
      <div class="scroll"><table><thead><tr><th>Code and link</th><th>Note</th><th>Used</th><th>Expires</th><th>Status</th><th></th></tr></thead><tbody>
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
    show(`<h1>Members</h1>
      <form class="row" id="fs" role="search"><label>Search email, username or name<input type="search" name="q" value="${esc(search)}"></label><button type="submit">Search</button></form>
      <p class="say" id="msay" role="status" aria-live="polite"></p>
      <div class="scroll"><table><thead><tr><th>Person</th><th>Joined / last seen</th><th>Role</th><th></th></tr></thead><tbody>
      ${rows.map(r => {
        const self = r.id === me.id;
        return `<tr data-id="${esc(r.id)}"><td>${r.username ? '<a href="/#u-' + esc(r.username) + '" target="_blank" rel="noopener">@' + esc(r.username) + '</a>' : '<span class="muted">no username yet</span>'}
          ${r.display_name ? '<br>' + esc(r.display_name) : ''}<br><span class="muted">${esc(r.email)}</span>${r.confirmed ? '' : ' <span class="pill bad">email not confirmed</span>'}</td>
          <td>${when(r.created_at)}<br><span class="muted">${when(r.last_sign_in_at)}</span></td>
          <td><select name="role" ${self ? 'disabled' : ''} aria-label="Role">${roles.map(x => `<option ${x === r.role ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
          <td>${self ? '<span class="muted">You</span>' : '<button class="quiet save" type="button">Save</button>'}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="muted">Nobody matches.</td></tr>'}
      </tbody></table></div><p class="muted">Changing your own role isn’t possible here (another admin, or the SQL editor, must do it). Restricting and suspending members arrives with contributions (Phase 5).</p>`);
    $('#fs').onsubmit = e => { e.preventDefault(); members(e.target.q.value.trim()); };
    main.querySelectorAll('.save').forEach(b => b.onclick = async () => {
      const tr = b.closest('tr');
      const { error } = await sb.rpc('set_user_role', { target: tr.dataset.id, new_role: tr.querySelector('[name=role]').value });
      say($('#msay'), error ? error.message : 'Saved.', !error);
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
      <div class="scroll"><table><thead><tr><th>Discovery</th><th>Rights</th><th>Status</th><th></th></tr></thead><tbody>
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

  async function log() {
    const rows = must(await sb.from('audit_log').select('*').order('id', { ascending: false }).limit(200));
    show(`<h1>Activity log</h1><p class="muted">The latest 200 recorded actions. Entries can’t be edited or deleted.</p>
      <div class="scroll"><table><thead><tr><th>When</th><th>What</th><th>Target</th><th>Details</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${when(r.created_at)}</td><td><code>${esc(r.action)}</code></td><td>${esc(r.target_type || '')} <code>${esc(String(r.target_id || '').slice(0, 12))}</code></td>
        <td><code>${esc(JSON.stringify(r.details))}</code></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>'}
      </tbody></table></div>`);
  }

  start().catch(e => show(`<h1>Studio</h1><p class="say error">${esc(e.message || e)}</p>`));
})();
