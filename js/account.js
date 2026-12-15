/* Rabbit Hole accounts.
 *
 * Pages: #signin  #join  #forgot  #reset  #settings  #u-<username>
 * (js/library.js adds #library, #c-<collection> and #d-<discovery>.)
 *
 * Browsing never needs an account. The Supabase library (vendor/) is only downloaded
 * when someone opens an account page or already has a saved sign-in. If the site has no
 * Supabase settings yet (/api/rh?action=config says enabled: false), the Sign in link
 * stays hidden and account pages say so plainly.
 *
 * Security lives in the database (Row Level Security, see supabase/migrations/0001):
 * this file only decides what to show. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slugify = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);
  const httpsUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
  const LIB = '/vendor/supabase-2.120.0.js';
  const A = { cfg: null, sb: null, session: null, me: null, role: null, listeners: [] };

  // ---------- setup ----------
  function config() {
    return (A.cfgP ||= fetch('/api/rh?action=config').then(r => (r.ok ? r.json() : { enabled: false })).catch(() => ({ enabled: false })).then(c => (A.cfg = c)));
  }
  function loadLib() {
    if (window.supabase?.createClient) return Promise.resolve();
    return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = () => fail(new Error('Could not load the sign-in library')); document.head.appendChild(s); });
  }
  async function client() {
    if (A.sb) return A.sb;
    const c = await config();
    if (!c.enabled) return null;
    await loadLib();
    A.sb = window.supabase.createClient(c.url, c.key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    A.sb.auth.onAuthStateChange((event, session) => {
      A.session = session;
      if (event === 'SIGNED_OUT') { A.me = null; A.role = null; }
      // Supabase asks that no other Supabase call runs inside this callback.
      setTimeout(() => refreshMe().then(() => { nav(); window.RH_LIBRARY?.loadSaved(); window.RH_REACTIONS?.load(); window.RH_DISCOVER?.reset(); }), 0);
    });
    const { data } = await A.sb.auth.getSession();
    A.session = data.session;
    await refreshMe();
    return A.sb;
  }
  const hasSavedSession = () => { try { return Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)); } catch { return false; } };

  async function refreshMe() {
    if (!A.sb || !A.session) { A.me = null; A.role = null; return; }
    const id = A.session.user.id;
    const [p, r] = await Promise.all([
      A.sb.rpc('my_profile').maybeSingle(),            // your own settings stay private (migration 0019)
      A.sb.from('user_roles').select('role, restricted, suspended').eq('user_id', id).maybeSingle()
    ]);
    let me = p.data || null;
    // If migration 0019 hasn't been run yet, my_profile() doesn't exist. Read the profile directly
    // instead, so a saved username is still seen (otherwise saving looks like it did nothing).
    if (!me && p.error) {
      const q = await A.sb.from('profiles').select('*').eq('id', id).maybeSingle();
      me = q.data || null;
      if (!me) { const q2 = await A.sb.from('profiles').select('id, username, display_name, bio, website, avatar_path, cover_path, is_public, created_at, favorite_aesthetics, avatar_discovery, cover_discovery').eq('id', id).maybeSingle(); me = q2.data || null; }
      if (p.error) console.warn('my_profile() failed; has migration 0019 been run?', p.error.message);
    }
    A.me = me; A.role = r.data || null;
  }

  function nav() {
    const a = $('#acct'); if (!a) return;
    const lib = $('#libnav');
    document.body.classList.toggle('accounts-on', !!A.cfg?.enabled);
    if (lib) lib.hidden = !(A.cfg?.enabled && A.session);
    if (!A.cfg?.enabled) { a.hidden = true; return; }
    a.hidden = false;
    if (A.session) {
      const name = A.me?.username;
      a.textContent = name ? '@' + name : 'Your account';
      a.href = name ? '#u-' + name : '#settings';
    } else { a.textContent = 'Sign in'; a.href = '#signin'; }
    window.RH_PEOPLE?.nav();
    window.RH_BETA?.tab();
    // After signing in, come back to the page you were on.
    a.onclick = () => { if (!A.session && location.hash !== '#signin') sessionStorage.setItem('rh-back', location.hash || '#'); };
  }

  // ---------- page helpers ----------
  const page = (title, body, wide) => {
    $('#app').innerHTML = `<section class="acct wrap${wide ? ' wide' : ''}"><h1 tabindex="-1">${title}</h1>${body}</section>`;
    $('#app h1').focus({ preventScroll: true }); scrollTo(0, 0);
  };
  const say = (el, msg, kind = 'error') => { const o = el.querySelector('.say'); if (!o) return; o.className = 'say ' + kind; o.textContent = msg; };
  const busy = (form, on) => form.querySelectorAll('button, input, textarea').forEach(x => { x.disabled = on; });
  const field = (name, label, type = 'text', attrs = '', hint = '') =>
    `<label class="field"><span>${label}</span><input name="${name}" type="${type}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
  const status = '<p class="say" role="status" aria-live="polite"></p>';
  // A one-time message for the next page. The page can be drawn twice in quick succession
  // (for example right after an email link), so the message stays for a few seconds.
  let flashMsg = null;
  const takeFlash = () => {
    const m = sessionStorage.getItem('rh-flash'); sessionStorage.removeItem('rh-flash');
    if (m) flashMsg = { m, until: Date.now() + 5000 };
    return flashMsg && Date.now() < flashMsg.until ? flashMsg.m : null;
  };
  const goBack = () => { const b = sessionStorage.getItem('rh-back'); sessionStorage.removeItem('rh-back'); location.hash = b && b !== '#signin' ? b : '#'; };

  async function needAccounts() {
    let sb = null;
    try { sb = await client(); } catch { page('Accounts', '<p class="lede">The sign-in service could not be reached. Please try again in a moment.</p>'); return null; }
    if (!sb) { page('Accounts', '<p class="lede">Accounts aren’t switched on yet. You can browse everything without one.</p>'); return null; }
    nav();
    return sb;
  }
  async function needSignIn() {
    const sb = await needAccounts(); if (!sb) return null;
    if (!A.session) { sessionStorage.setItem('rh-back', location.hash); location.hash = '#signin'; return null; }
    return sb;
  }

  // Friendly versions of Supabase's messages.
  function explain(err) {
    const m = String(err?.message || err || '');
    if (/Invalid login credentials/i.test(m)) return 'That email and password don’t match.';
    if (/Email not confirmed/i.test(m)) return 'Please confirm your email first. Check your inbox (and spam folder).';
    if (/Database error saving new user/i.test(m)) return 'We couldn’t create the account. The invite may have just been used up, or sign-ups are paused.';
    if (/rate limit|too many/i.test(m)) return 'Too many tries. Please wait a few minutes and try again.';
    if (/should be different/i.test(m)) return 'The new password must be different from the old one.';
    if (/Password should be at least/i.test(m)) return 'Passwords need at least 8 characters.';
    if (/profiles_username_key/.test(m)) return 'That username is taken.';
    if (/profiles_username_check/.test(m)) return 'Use 3–30 lowercase letters, numbers or underscores. A few names are reserved.';
    if (/profiles_website_check/.test(m)) return 'The website must start with https://';
    if (/Invalid TOTP code|invalid.*code/i.test(m)) return 'That code didn’t work. Codes change every 30 seconds, so try the newest one.';
    if (/AAL2 required|aal2/i.test(m)) return 'Please confirm a two-step code first.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Couldn’t reach the server. Check your connection and try again.';
    return m || 'Something went wrong.';
  }

  // ---------- #signin ----------
  async function signinPage() {
    const sb = await needAccounts(); if (!sb) return;
    if (A.session) { location.hash = '#settings'; return; }
    page('Sign in', `<form class="aform" id="f" novalidate>
      ${field('email', 'Email', 'email', 'autocomplete="email" required')}
      ${field('password', 'Password', 'password', 'autocomplete="current-password" required')}
      <button class="btn" type="submit">Sign in</button>${status}
      <p class="alt"><a href="#forgot">Forgot your password?</a> · <a href="#join">Have an invite? Join</a></p></form>`);
    const f = $('#f');
    f.onsubmit = async e => {
      e.preventDefault();
      if (!f.email.value || !f.password.value) return say(f, 'Enter your email and password.');
      busy(f, true); say(f, 'Signing in…', 'info');
      const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      busy(f, false);
      if (error) return say(f, explain(error));
      A.session = (await sb.auth.getSession()).data.session; await refreshMe(); nav();
      if (!A.me?.username) { location.hash = '#settings'; return; }
      goBack();
    };
  }

  // ---------- #join ----------
  async function joinPage() {
    const sb = await needAccounts(); if (!sb) return;
    if (A.session) { location.hash = '#settings'; return; }
    const { data: rows } = await sb.from('site_settings').select('key, value');
    const set = Object.fromEntries((rows || []).map(r => [r.key, r.value]));
    if (set.registrations_paused === true) return page('Join Rabbit Hole', '<p class="lede">New sign-ups are paused right now. Please check back soon.</p>');
    const inviteOnly = set.invite_only !== false;
    page('Join Rabbit Hole', `<p class="lede">Rabbit Hole is in a small, invite-only beta for adults. You only need an account to save, follow and contribute. Browsing is open to everyone.</p>
      <form class="aform" id="f" novalidate>
      ${inviteOnly ? field('invite', 'Invite code', 'text', 'autocomplete="off" required spellcheck="false"') : ''}
      ${field('email', 'Email', 'email', 'autocomplete="email" required')}
      ${field('password', 'Password', 'password', 'autocomplete="new-password" minlength="8" required', 'At least 8 characters.')}
      <label class="check"><input type="checkbox" name="adult" required> <span>I am 18 or older.</span></label>
      <button class="btn" type="submit">Create account</button>${status}
      <p class="alt">Already joined? <a href="#signin">Sign in</a></p></form>`);
    const f = $('#f');
    const code = new URLSearchParams(location.hash.split('?')[1] || '').get('code');
    if (code && f.invite) f.invite.value = code;
    f.onsubmit = async e => {
      e.preventDefault();
      const invite = f.invite ? f.invite.value.trim() : '';
      if (inviteOnly && !invite) return say(f, 'Enter your invite code.');
      if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) return say(f, 'Enter a valid email address.');
      if (f.password.value.length < 8) return say(f, 'Passwords need at least 8 characters.');
      if (!f.adult.checked) return say(f, 'The beta is for adults (18+) only.');
      busy(f, true); say(f, 'Creating your account…', 'info');
      if (inviteOnly) {
        const { data: ok, error } = await sb.rpc('check_invite', { invite });
        if (error || !ok) { busy(f, false); return say(f, error ? explain(error) : 'That invite code isn’t valid, or it has been used up.'); }
      }
      const { data, error } = await sb.auth.signUp({
        email: f.email.value.trim(), password: f.password.value,
        options: { emailRedirectTo: location.origin + '/?welcome=1', data: { invite_code: invite || null, adult: 'true' } }
      });
      busy(f, false);
      if (error) return say(f, explain(error));
      if (data.session) { location.hash = '#settings'; return; }
      page('Check your email', `<p class="lede">We sent a confirmation link to <b>${esc(f.email.value.trim())}</b>. Open it to finish joining. It can take a minute, and it may land in spam.</p>
        <p class="alt">If you already had an account with that email, no new email is sent. <a href="#signin">Sign in</a> or <a href="#forgot">reset your password</a> instead.</p>`);
    };
  }

  // ---------- #forgot and #reset ----------
  async function forgotPage() {
    const sb = await needAccounts(); if (!sb) return;
    page('Reset your password', `<form class="aform" id="f" novalidate>
      ${field('email', 'Email', 'email', 'autocomplete="email" required')}
      <button class="btn" type="submit">Send reset link</button>${status}
      <p class="alt"><a href="#signin">Back to sign in</a></p></form>`);
    const f = $('#f');
    f.onsubmit = async e => {
      e.preventDefault();
      if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) return say(f, 'Enter a valid email address.');
      busy(f, true);
      const { error } = await sb.auth.resetPasswordForEmail(f.email.value.trim(), { redirectTo: location.origin + '/?reset=1' });
      busy(f, false);
      if (error && /rate limit|too many/i.test(error.message)) return say(f, explain(error));
      say(f, 'If there’s an account for that email, a reset link is on its way. Open it in this same browser.', 'ok');
    };
  }

  async function resetPage() {
    const sb = await needAccounts(); if (!sb) return;
    if (!A.session) return page('Reset your password', '<p class="lede">This reset link has expired, or it was opened in a different browser from the one you asked in. <a href="#forgot">Ask for a new link</a>.</p>');
    page('Choose a new password', `<form class="aform" id="f" novalidate>
      ${field('password', 'New password', 'password', 'autocomplete="new-password" minlength="8" required', 'At least 8 characters.')}
      ${field('again', 'Type it again', 'password', 'autocomplete="new-password" required')}
      <button class="btn" type="submit">Save new password</button>${status}</form>`);
    const f = $('#f');
    f.onsubmit = async e => {
      e.preventDefault();
      if (f.password.value.length < 8) return say(f, 'Passwords need at least 8 characters.');
      if (f.password.value !== f.again.value) return say(f, 'The two passwords don’t match.');
      busy(f, true);
      const { error } = await sb.auth.updateUser({ password: f.password.value });
      busy(f, false);
      if (error) return say(f, explain(error));
      sessionStorage.setItem('rh-flash', 'Your password has been changed.');
      location.hash = '#settings';
    };
  }

  // ---------- #settings ----------
  async function settingsPage() {
    const sb = await needSignIn(); if (!sb) return;
    await refreshMe(); nav();
    const p = A.me || {}, user = A.session.user;
    const flash = takeFlash();
    const isAdmin = A.role?.role === 'admin';
    page('Your account', `${flash ? `<p class="say ok" role="status">${esc(flash)}</p>` : ''}
      ${!p.username ? '<p class="say info" role="status">Welcome! Choose a username to finish your profile.</p>' : ''}
      <section class="panel" aria-labelledby="h-profile"><h2 id="h-profile">Profile</h2>
      <form class="aform" id="fp" novalidate>
        ${field('username', 'Username', 'text', `value="${esc(p.username || '')}" autocomplete="username" required pattern="[a-z0-9_]{3,30}" spellcheck="false" aria-describedby="uhint"`, '<span id="uhint">3–30 lowercase letters, numbers or underscores. Your page will be at #u-yourname.</span>')}
        ${field('display_name', 'Display name', 'text', `value="${esc(p.display_name || '')}" maxlength="80" autocomplete="name"`)}
        <label class="field"><span>About you</span><textarea name="bio" maxlength="600" rows="4">${esc(p.bio || '')}</textarea><small>Up to 600 characters.</small></label>
        ${field('website', 'Website or portfolio', 'url', `value="${esc(p.website || '')}" placeholder="https://" maxlength="300"`)}
        <label class="check"><input type="checkbox" name="is_public" ${p.is_public !== false ? 'checked' : ''}> <span>Show my profile page to everyone. Untick to keep it private.</span></label>
        <fieldset class="favs"><legend>Favorite aesthetics</legend>
          <ul class="chips plain" id="favlist"></ul>
          <div class="row"><label class="field"><span>Add one (up to 12)</span><input id="favin" list="favopts" autocomplete="off" placeholder="e.g. Cottagecore"></label><button type="button" class="btn quiet" id="favadd">Add</button></div>
          <datalist id="favopts"></datalist>
        </fieldset>
        <fieldset class="pics"><legend>Profile picture and cover</legend>
          <p class="muted">Choose from pictures you’ve saved that are public domain or openly licensed, so they can be shown and credited properly. Uploading your own pictures comes later, together with moderation.</p>
          <label class="field"><span>Profile picture</span><select name="avatar_discovery"></select></label>
          <label class="field"><span>Cover</span><select name="cover_discovery"></select></label>
        </fieldset>
        <button class="btn" type="submit">Save profile</button>${status}
      </form></section>

      <section class="panel" id="feedprefs" aria-labelledby="h-feed"></section>
      <section class="panel" id="peopleprefs" aria-labelledby="h-people"></section>

      <section class="panel" aria-labelledby="h-sec"><h2 id="h-sec">Sign-in and security</h2>
        <p>Signed in as <b>${esc(user.email)}</b>.</p>
        <form class="aform" id="fpw" novalidate>
          ${field('password', 'New password', 'password', 'autocomplete="new-password" minlength="8"', 'At least 8 characters.')}
          ${field('again', 'Type it again', 'password', 'autocomplete="new-password"')}
          <button class="btn quiet" type="submit">Change password</button>${status}
        </form>
        <div id="mfa"></div>
        ${isAdmin ? '<p><a class="btn quiet" href="/studio.html">Open Rabbit Hole Studio</a></p>' : ''}
        <p><button class="btn quiet" type="button" id="out">Sign out</button></p>
      </section>

      <section class="panel" aria-labelledby="h-data"><h2 id="h-data">Your data</h2>
        <p>Download everything Rabbit Hole stores about you as a file.</p>
        <p><button class="btn quiet" type="button" id="export">Download my data</button></p>
        <p>Your path history (the trails you take between aesthetics) is private. You can switch it off or clear it on <a href="#trails">Your trails</a>.</p>
        <form class="aform danger" id="fdel" novalidate>
          <h3>Delete account</h3>
          <p>This removes your account, profile and private data for good. It can’t be undone.</p>
          ${field('confirm', 'Type DELETE to confirm', 'text', 'autocomplete="off" spellcheck="false"')}
          <button class="btn danger" type="submit">Delete my account</button>${status}
        </form>
      </section>`, true);

    const fp = $('#fp');
    // Favorite aesthetics: chips with a remove button, suggestions from the directory.
    let favs = [...(p.favorite_aesthetics || [])];
    const names = new Map();
    const drawFavs = () => {
      $('#favlist').innerHTML = favs.map((f, i) => `<li><span>${esc(names.get(f) || f.replace(/-/g, ' '))}</span> <button type="button" class="x" data-i="${i}" aria-label="Remove ${esc(names.get(f) || f)}">×</button></li>`).join('') || '<li class="muted">None yet.</li>';
    };
    drawFavs();
    $('#favlist').onclick = e => { const b = e.target.closest('.x'); if (b) { favs.splice(+b.dataset.i, 1); drawFavs(); } };
    fetch('/api/directory').then(r => r.ok ? r.json() : null).then(d => {
      const list = (Array.isArray(d?.names) ? d.names : []).filter(x => typeof x === 'string');
      list.forEach(t => names.set(slugify(t), t));
      $('#favopts').innerHTML = list.slice(0, 2000).map(t => `<option value="${esc(t)}">`).join('');
      drawFavs();
    }).catch(() => {});
    const addFav = () => {
      const t = $('#favin').value.trim(); if (!t) return;
      const k = slugify(t);
      if (!k) return;
      if (favs.length >= 12) return say(fp, 'You can pick up to 12 favorites.');
      if (!favs.includes(k)) favs.push(k);
      if (!names.has(k)) names.set(k, t);
      $('#favin').value = ''; drawFavs();
    };
    $('#favadd').onclick = addFav;
    $('#favin').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addFav(); } };
    // Picture choices: only saved discoveries that may be reused (public domain or open license).
    sb.from('saves').select('discoveries(id, title, media_url, rights_status, status)').eq('user_id', user.id).limit(1000).then(({ data }) => {
      const ok = (data || []).map(r => r.discoveries).filter(d => d && d.media_url && d.status === 'published' && ['public_domain', 'open_license'].includes(d.rights_status));
      const opts = cur => '<option value="">None</option>' + ok.map(d => `<option value="${d.id}" ${d.id === cur ? 'selected' : ''}>${esc(d.title.slice(0, 80))}</option>`).join('')
        + (cur && !ok.some(d => d.id === cur) ? `<option value="${esc(cur)}" selected>(current picture)</option>` : '');
      fp.avatar_discovery.innerHTML = opts(p.avatar_discovery);
      fp.cover_discovery.innerHTML = opts(p.cover_discovery);
    });
    fp.username.addEventListener('input', () => { fp.username.value = fp.username.value.toLowerCase().replace(/\s+/g, '_'); });
    fp.onsubmit = async e => {
      e.preventDefault();
      const v = {
        username: fp.username.value.trim() || null, display_name: fp.display_name.value.trim() || null,
        bio: fp.bio.value.trim() || null, website: fp.website.value.trim() || null, is_public: fp.is_public.checked,
        favorite_aesthetics: favs, avatar_discovery: fp.avatar_discovery.value || null, cover_discovery: fp.cover_discovery.value || null
      };
      if (!v.username || !/^[a-z0-9_]{3,30}$/.test(v.username)) return say(fp, 'Use 3–30 lowercase letters, numbers or underscores.');
      if (v.website && !httpsUrl(v.website)) return say(fp, 'The website must start with https://');
      busy(fp, true);
      const { data: rows, error } = await sb.from('profiles').update(v).eq('id', user.id).select('id');
      busy(fp, false);
      if (error) return say(fp, explain(error));
      // An update that matches no row isn't an error to the database, so check: it means this
      // account has no profile row, and saying "Saved." would be untrue.
      if (!rows || !rows.length) return say(fp, 'Your profile couldn’t be saved: this account has no profile record yet. Please tell us through Feedback.');
      const first = !A.me?.username;
      await refreshMe(); nav(); say(fp, 'Saved.', 'ok');
      // First time a username is chosen: offer the optional welcome step.
      if (first && !A.me?.onboarded_at) { const o = fp.querySelector('.say'); o.innerHTML = 'Saved. Next, if you like: <a href="#welcome">pick your interests</a> so Discover fits you.'; }
    };

    const fpw = $('#fpw');
    fpw.onsubmit = async e => {
      e.preventDefault();
      if (fpw.password.value.length < 8) return say(fpw, 'Passwords need at least 8 characters.');
      if (fpw.password.value !== fpw.again.value) return say(fpw, 'The two passwords don’t match.');
      busy(fpw, true);
      const { error } = await sb.auth.updateUser({ password: fpw.password.value });
      busy(fpw, false);
      if (error) return say(fpw, explain(error));
      fpw.reset(); say(fpw, 'Password changed.', 'ok');
    };

    $('#out').onclick = async () => { await sb.auth.signOut(); A.session = null; A.me = null; nav(); location.hash = '#'; };
    $('#export').onclick = () => exportData(sb);
    const fdel = $('#fdel');
    fdel.onsubmit = async e => {
      e.preventDefault();
      if (fdel.confirm.value !== 'DELETE') return say(fdel, 'Type DELETE (in capitals) to confirm.');
      busy(fdel, true); say(fdel, 'Deleting…', 'info');
      const token = (await sb.auth.getSession()).data.session?.access_token;
      let out = {};
      try {
        const r = await fetch('/api/rh?action=delete-account', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ confirm: 'DELETE' }) });
        out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.error || 'Could not delete the account.');
      } catch (err) { busy(fdel, false); return say(fdel, explain(err)); }
      await sb.auth.signOut({ scope: 'local' }); A.session = null; A.me = null; nav();
      page('Account deleted', '<p class="lede">Your account and personal data have been removed. Thank you for exploring with us.</p><p><a class="btn" href="#">Back to Rabbit Hole</a></p>');
    };
    mfaPanel(sb);
    window.RH_DISCOVER?.settingsPanel($('#feedprefs'), sb);
    window.RH_PEOPLE?.settingsPanel($('#peopleprefs'), sb);
  }

  // Two-step sign-in with an authenticator app (free in Supabase).
  async function mfaPanel(sb) {
    const box = $('#mfa'); if (!box) return;
    const { data, error } = await sb.auth.mfa.listFactors();
    if (!box.isConnected) return;   // the page was redrawn meanwhile
    if (error) { box.innerHTML = ''; return; }
    const on = (data.totp || []).find(f => f.status === 'verified');
    if (on) {
      box.innerHTML = `<div class="aform"><h3>Two-step sign-in</h3><p>On. You’ll be asked for a code from your authenticator app when opening Studio.</p>
        <button class="btn quiet" type="button" id="mfaoff">Turn off two-step sign-in</button>${status}</div>`;
      box.querySelector('#mfaoff').onclick = async () => {
        const aal = (await sb.auth.mfa.getAuthenticatorAssuranceLevel()).data;
        if (aal?.currentLevel !== 'aal2') {
          const code = prompt('Enter the current code from your authenticator app to turn this off:');
          if (!code) return;
          const v = await sb.auth.mfa.challengeAndVerify({ factorId: on.id, code: code.trim() });
          if (v.error) return say(box, explain(v.error));
        }
        const { error: e2 } = await sb.auth.mfa.unenroll({ factorId: on.id });
        if (e2) return say(box, explain(e2));
        mfaPanel(sb);
      };
      return;
    }
    box.innerHTML = `<div class="aform"><h3>Two-step sign-in</h3><p>Add a code from an authenticator app (such as Google Authenticator, 1Password or Authy) when signing in to sensitive areas.${A.role?.role === 'admin' ? ' <b>Required to open Studio.</b>' : ''}</p>
      <button class="btn quiet" type="button" id="mfaon">Set up two-step sign-in</button>${status}</div>`;
    box.querySelector('#mfaon').onclick = async () => {
      // Clear any half-finished setup first.
      for (const f of (data.all || []).filter(f => f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id });
      const { data: en, error: e1 } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + new Date().toISOString().slice(0, 10) });
      if (e1) return say(box, explain(e1));
      const qr = String(en.totp.qr_code || '');
      box.innerHTML = `<form class="aform" id="fmfa" novalidate><h3>Two-step sign-in</h3>
        <p>1. Scan this with your authenticator app.</p>
        ${/^data:image\/svg\+xml/.test(qr) ? `<img class="qr" src="${esc(qr)}" alt="QR code for your authenticator app" width="180" height="180">` : ''}
        <p>Or type this key into the app: <code class="secret">${esc(en.totp.secret)}</code></p>
        <p>2. Enter the 6-digit code the app shows.</p>
        ${field('code', 'Code', 'text', 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required')}
        <button class="btn" type="submit">Turn on</button>${status}</form>`;
      const f = box.querySelector('#fmfa');
      f.onsubmit = async e => {
        e.preventDefault();
        busy(f, true);
        const { error: e2 } = await sb.auth.mfa.challengeAndVerify({ factorId: en.id, code: f.code.value.trim() });
        busy(f, false);
        if (e2) return say(f, explain(e2));
        mfaPanel(sb);
      };
    };
  }

  async function exportData(sb) {
    const user = A.session.user;
    const [p, r, f, sv, cs, mk, rx, sub, sg, mf, nt, rc, tr, th] = await Promise.all([
      sb.rpc('my_profile').maybeSingle(),
      sb.from('user_roles').select('role, restricted, suspended, updated_at').eq('user_id', user.id).maybeSingle(),
      sb.auth.mfa.listFactors(),
      sb.from('saves').select('*, discoveries(id, title, kind, creator, source_url, license, rights_status)').eq('user_id', user.id).limit(5000),
      sb.from('collections').select('id, title, description, is_public, created_at, updated_at, collection_items(discovery_id, position, note, added_at)').eq('owner', user.id),
      sb.from('aesthetic_marks').select('aesthetic, title, kind, created_at').eq('user_id', user.id),
      sb.from('reactions').select('kind, created_at, discoveries(id, title)').eq('user_id', user.id).limit(10000),
      sb.from('submissions').select('*').eq('user_id', user.id).limit(5000),
      sb.from('page_suggestions').select('*').eq('user_id', user.id).limit(5000),
      sb.from('member_follows').select('followee, created_at').eq('follower', user.id),
      sb.from('notifications').select('kind, title, body, link, created_at, read_at').eq('user_id', user.id),
      sb.from('recognitions').select('kind, aesthetic, aesthetic_title, reason, created_at').eq('user_id', user.id),
      sb.from('trails').select('title, note, steps, is_public, created_at, updated_at').eq('owner', user.id),
      sb.from('trail_history').select('steps, started_at, updated_at').eq('user_id', user.id)
    ]);
    const out = {
      exported_at: new Date().toISOString(),
      note: 'Everything Rabbit Hole stores about your account.',
      account: { id: user.id, email: user.email, created_at: user.created_at, email_confirmed_at: user.email_confirmed_at, last_sign_in_at: user.last_sign_in_at },
      profile: p.data, role: r.data, saves: sv.data || [], collections: cs.data || [],
      followed_and_hidden_aesthetics: mk.data || [],
      appreciated_and_new_to_me: rx.data || [], contributions: sub.data || [], suggested_edits: sg.data || [],
      people_you_follow: mf.data || [], notifications: nt.data || [], recognition: rc.data || [],
      trails: tr.data || [], path_history: th.data || [],
      two_step_sign_in: (f.data?.all || []).map(x => ({ type: x.factor_type, status: x.status, created_at: x.created_at }))
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'rabbit-hole-my-data.json' });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // ---------- #u-<username> ----------
  async function profilePage(name) {
    const sb = await needAccounts(); if (!sb) return;
    const { data: p } = await sb.from('profiles').select('id, username, display_name, bio, website, is_public, created_at, favorite_aesthetics, avatar_discovery, cover_discovery').eq('username', name.toLowerCase()).maybeSingle();
    if (!p) return page('Not found', '<p class="lede">There’s no public profile at this address.</p><p><a class="btn" href="#">Back to Rabbit Hole</a></p>');
    const mine = A.session?.user.id === p.id;
    const picIds = [p.avatar_discovery, p.cover_discovery].filter(Boolean);
    const [pics, cols] = await Promise.all([
      picIds.length ? sb.from('discoveries').select('id, title, media_url, creator, license').in('id', picIds) : { data: [] },
      sb.from('collections').select('id, title, is_public, cover_discovery, updated_at, collection_items(count)').eq('owner', p.id).order('updated_at', { ascending: false }).limit(60)
    ]);
    const pic = id => (pics.data || []).find(d => d.id === id);
    const img = d => (d && httpsUrl(d.media_url)) || '';
    const av = pic(p.avatar_discovery), cv = pic(p.cover_discovery);
    const site = httpsUrl(p.website);
    const title = p.display_name || '@' + p.username;
    const since = new Date(p.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const shown = (cols.data || []).filter(c => c.is_public || mine);
    const credit = (label, d) => d ? `<a href="#d-${d.id}">${label}: ${esc(d.title)}${d.creator ? ', ' + esc(d.creator) : ''}${d.license ? ' (' + esc(d.license) + ')' : ''}</a>` : '';
    const credits = [credit('Picture', av), credit('Cover', cv)].filter(Boolean).join(' · ');
    page(esc(title), `<p class="handle">@${esc(p.username)} · Exploring since ${esc(since)}${!p.is_public ? ' · <b>Private: only you can see this page</b>' : ''}</p>
      ${p.bio ? `<p class="bio">${esc(p.bio)}</p>` : ''}
      ${site ? `<p><a href="${esc(site)}" rel="noopener noreferrer nofollow" target="_blank">${esc(new URL(site).host + new URL(site).pathname.replace(/\/$/, ''))}</a></p>` : ''}
      ${(p.favorite_aesthetics || []).length ? `<section aria-labelledby="h-fav"><h2 id="h-fav">Favorite aesthetics</h2><ul class="chips plain">${p.favorite_aesthetics.map(f => { const t = f.replace(/-/g, ' '); return `<li><a href="#t-${esc(f)}" data-title="${esc(t)}">${esc(t)}</a></li>`; }).join('')}</ul></section>` : ''}
      <section aria-labelledby="h-pposts" id="pposts" class="pposts" hidden></section>
      <section aria-labelledby="h-cols"><h2 id="h-cols">${mine ? 'Your collections' : 'Collections'}</h2><ul class="ctiles" id="ptiles"></ul></section>
      <section aria-labelledby="h-contrib" id="pcontribs" hidden><h2 id="h-contrib">Contributions</h2><div id="pcontrib"></div></section>
      ${mine && A.me?.taken_down_at ? '<p class="say error">Your profile was made private after a report, so it can’t be made public again for now. Write to us if you think that’s a mistake.</p>' : ''}
      ${mine ? '<p><a class="btn quiet" href="#settings">Edit profile and settings</a> <a class="btn quiet" href="#library">Your library</a> <button class="btn quiet" type="button" id="pout">Sign out</button></p>' : p.is_public ? `<p>${window.RH_REPORTS?.thingButton('profile', p.id, title) || ''}</p>` : ''}
      ${credits ? `<p class="credits"><small>${credits}</small></p>` : ''}`, true);
    const box = $('#app .acct');
    if ($('#pout')) $('#pout').onclick = async () => { await sb.auth.signOut(); A.session = null; A.me = null; nav(); location.hash = '#'; };
    box.classList.add('profile');
    box.style.setProperty('--initial', JSON.stringify((p.display_name || p.username)[0].toUpperCase()));
    if (img(cv)) { const c = document.createElement('div'); c.className = 'pcover'; c.innerHTML = `<img src="${esc(img(cv))}" alt="" referrerpolicy="no-referrer">`; box.prepend(c); box.classList.add('has-cover'); }
    // The picture (or the first letter of the name) sits under the cover, before the name.
    let a;
    if (img(av)) { a = document.createElement('img'); a.src = img(av); a.alt = ''; a.referrerPolicy = 'no-referrer'; a.className = 'pavatar'; }
    else { a = document.createElement('span'); a.className = 'pavatar mono'; a.setAttribute('aria-hidden', 'true'); a.textContent = (p.display_name || p.username)[0].toUpperCase(); }
    box.querySelector('h1').before(a); box.classList.add('has-avatar');
    const ul = $('#ptiles');
    if (window.RH_LIBRARY && window.RH_APP) await window.RH_LIBRARY.drawTiles(ul, sb, shown, mine ? 'No collections yet. Save things from any rabbit hole to start one.' : 'No public collections yet.');
    // What this member shared that was published (Contribute, migration 0007).
    const { data: contrib } = await sb.from('discoveries').select('*').eq('discovered_by', p.id).eq('origin', 'community').eq('status', 'published').order('created_at', { ascending: false }).limit(48);
    if (contrib?.length && window.RH_LIBRARY && window.RH_APP) { $('#pcontribs').hidden = false; window.RH_APP.mountCards($('#pcontrib'), contrib.map(window.RH_LIBRARY.asCard)); }
    // Their posts: Takes, Edits, Finds, Originals and Manifestos (js/publications.js, migration 0021).
    await window.RH_PUBLICATIONS?.profile(p, box, sb, mine);
    // Recognition and the Follow button (js/people.js, migration 0012).
    await window.RH_PEOPLE?.profile(p, box, sb, mine);
    // Shared Rabbit Trails (js/trails.js, migration 0014).
    await window.RH_TRAILS?.profile(p, box, sb);
  }

  // ---------- routing (called by app.js) ----------
  const ROUTES = { signin: signinPage, join: joinPage, forgot: forgotPage, reset: resetPage, settings: settingsPage };
  const extra = () => window.RH_EXTRA_ROUTES;
  window.RH_ROUTES = {
    match: h => !!ROUTES[h.split('?')[0]] || /^u-[a-z0-9_]{3,30}$/i.test(h) || !!extra()?.match(h),
    render: h => {
      const k = h.split('?')[0];
      if (ROUTES[k]) return ROUTES[k]();
      if (/^u-[a-z0-9_]{3,30}$/i.test(h)) return profilePage(h.slice(2));
      return extra().render(h);
    }
  };
  // For js/library.js.
  window.RH_ACCOUNT = {
    ready: config(), client, page, say, busy, field, needSignIn, needAccounts, refreshMe, nav,
    get session() { return A.session; }, get me() { return A.me; }, get role() { return A.role; },
    get storageHost() { try { return A.cfg?.url ? new URL(A.cfg.url).hostname : ''; } catch { return ''; } }
  };

  // ---------- start ----------
  (async () => {
    const q = new URLSearchParams(location.search);
    const code = q.get('code'), welcome = q.has('welcome'), reset = q.has('reset');
    const cfg = await config();
    if (!cfg.enabled) { nav(); return; }
    nav();
    if (code || welcome || reset) {
      // Back from an email link: swap the one-time code for a session, then tidy the address bar.
      let ok = false;
      try { const sb = await client(); if (code) ok = !(await sb.auth.exchangeCodeForSession(code)).error; } catch {}
      history.replaceState(null, '', location.pathname + (reset ? '#reset' : '#settings'));
      if (!ok && welcome) history.replaceState(null, '', location.pathname + '#signin');
      if (ok && welcome) sessionStorage.setItem('rh-flash', 'Your email is confirmed. Welcome to Rabbit Hole!');
      dispatchEvent(new HashChangeEvent('hashchange'));
      if (!ok && welcome) setTimeout(() => { const f = $('#f'); if (f) say(f, 'Your email is confirmed. Please sign in.', 'ok'); }, 400);
      return;
    }
    if (hasSavedSession()) { try { await client(); nav(); window.RH_LIBRARY?.loadSaved(); window.RH_REACTIONS?.load(); } catch {} }
  })();
})();
