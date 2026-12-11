/* Rabbit Hole: people and notifications (migration 0012).
 *
 * - Follow a contributor from their profile. Private: nobody sees who follows them, and
 *   there are no follower counts. Their new posts show on Discover → Following.
 * - Recognition chosen by the founder: "founding contributor" and "featured contributor"
 *   for an aesthetic, each with a public reason. Shown on profiles and aesthetic pages.
 * - Notifications (#notifications): real events only, written by the database. Members
 *   choose the kinds in Settings. The bell in the top bar shows how many are unread.
 */
(() => {
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeLink = l => /^#[A-Za-z0-9/_-]{0,160}$/.test(l || '') ? l : '';
  const KINDS = {
    reviews: ['Your contributions', 'When something you shared goes live, is sent back for a change, isn’t published or is taken down.'],
    edits: ['Your suggested edits', 'When a suggested edit is accepted or declined.'],
    impact: ['When your posts find people', 'Once a day per post: how many people saved it or reacted to it. Never who.'],
    recognition: ['Recognition', 'When the founder names you a founding or featured contributor, or your contribution fills an Open Archives request.']
  };
  const signedIn = () => !!ACC()?.session;
  const client = async () => { const acc = ACC(); const cfg = await acc?.ready; if (!cfg?.enabled || !acc.session) return null; return acc.client().catch(() => null); };

  // ---------- the bell ----------
  let unread = 0;
  async function nav() {
    const a = $('#notifnav'); if (!a) return;
    const sb = await client();
    if (!sb) { a.hidden = true; return; }
    const { count, error } = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
    if (error) { a.hidden = true; return; }           // migration 0012 not run yet
    unread = count || 0;
    a.hidden = false;
    a.querySelector('.nbadge').textContent = unread > 99 ? '99+' : String(unread);
    a.querySelector('.nbadge').hidden = !unread;
    a.setAttribute('aria-label', unread ? `Notifications, ${unread} new` : 'Notifications');
  }
  addEventListener('hashchange', () => { if (location.hash !== '#notifications') nav(); });
  setInterval(() => { if (document.visibilityState === 'visible' && signedIn()) nav(); }, 120000);

  // ---------- #notifications ----------
  const when = t => {
    const d = new Date(t), days = Math.floor((Date.now() - d) / 864e5);
    return days < 1 ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : days < 7 ? d.toLocaleDateString(undefined, { weekday: 'long' }) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  };
  async function notificationsPage() {
    const acc = ACC();
    const sb = await acc.needSignIn?.(); if (!sb) return;
    const { data, error } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(60);
    if (error) return acc.page('Notifications', '<p class="lede">Notifications aren’t switched on yet.</p>');
    const list = data || [];
    acc.page('Notifications', `<p class="lede">What happened with the things you shared. Who saved or reacted to your posts always stays private.</p>
      ${list.length ? `<ul class="nlist">${list.map(n => {
        const l = safeLink(n.link);
        return `<li class="${n.read_at ? '' : 'new'}">${n.read_at ? '' : '<span class="pill">New</span> '}<b>${l ? `<a href="${esc(l)}">${esc(n.title)}</a>` : esc(n.title)}</b>
          ${n.body ? `<p>${esc(n.body)}</p>` : ''}<small class="muted"><time datetime="${esc(n.created_at)}">${esc(when(n.created_at))}</time></small></li>`;
      }).join('')}</ul>
      <p><button type="button" class="btn quiet" id="nclear">Clear all</button></p>`
      : '<p class="empty">Nothing yet. When something you shared goes live, or people save it, you’ll hear about it here.</p>'}
      <p class="muted">Choose which notifications you get in <a href="#settings">Settings</a>.</p><p class="say" role="status" aria-live="polite"></p>`, true);
    // Opening the page counts as reading them (they stay marked "New" until you leave).
    if (list.some(n => !n.read_at)) {
      await sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
      unread = 0; const b = $('#notifnav .nbadge'); if (b) b.hidden = true; $('#notifnav')?.setAttribute('aria-label', 'Notifications');
    }
    const c = $('#nclear');
    if (c) c.onclick = async () => {
      if (!confirm('Clear all your notifications?')) return;
      const { error: e } = await sb.from('notifications').delete().eq('user_id', acc.session.user.id);
      if (e) return acc.say($('#app .acct'), e.message);
      notificationsPage();
    };
  }

  // ---------- Settings: people you follow and notifications ----------
  async function settingsPanel(box, sb) {
    if (!box) return;
    const acc = ACC(), me = acc.session.user.id;
    const [p, f] = await Promise.all([
      sb.from('profiles').select('notify').eq('id', me).maybeSingle(),
      sb.from('member_follows').select('followee, created_at').order('created_at', { ascending: false })
    ]);
    if (p.error || f.error) { box.hidden = true; return; }
    const ids = (f.data || []).map(x => x.followee);
    const people = ids.length ? (await sb.from('profiles').select('id, username, display_name').in('id', ids)).data || [] : [];
    const prefs = { reviews: true, edits: true, impact: true, recognition: true, ...(p.data?.notify || {}) };
    box.innerHTML = `<h2 id="h-people">People and notifications</h2>
      <h3>People you follow</h3>${people.length ? `<ul class="chips plain" id="sppl">${people.map(u => `<li><a href="#u-${esc(u.username)}">${esc(u.display_name || '@' + u.username)}</a> <button type="button" class="x" data-id="${esc(u.id)}" aria-label="Stop following ${esc(u.display_name || u.username)}">×</button></li>`).join('')}</ul>`
        : '<p class="muted">Nobody yet. Follow a contributor from their profile and their new posts show on Discover → Following. Nobody sees who follows them.</p>'}
      <fieldset class="nprefs"><legend>Notify me about</legend>${Object.entries(KINDS).map(([k, [l, h]]) => `<label class="check"><input type="checkbox" name="${k}" ${prefs[k] ? 'checked' : ''}> <span><b>${l}</b><br><small class="muted">${h}</small></span></label>`).join('')}</fieldset>
      <p class="muted"><small>Notifications appear on this site only (the bell at the top). Rabbit Hole doesn’t email them.</small></p>
      <p class="say" role="status" aria-live="polite"></p>`;
    box.querySelectorAll('.nprefs input').forEach(i => i.onchange = async () => {
      prefs[i.name] = i.checked;
      const { error } = await sb.from('profiles').update({ notify: prefs }).eq('id', me);
      acc.say(box, error ? error.message : 'Saved.', error ? 'error' : 'ok');
    });
    box.querySelectorAll('#sppl .x').forEach(b => b.onclick = async () => {
      const { error } = await sb.from('member_follows').delete().eq('follower', me).eq('followee', b.dataset.id);
      if (error) return acc.say(box, error.message);
      b.closest('li').remove(); acc.say(box, 'Stopped following.', 'ok');
    });
  }

  // ---------- profiles: recognition and Follow ----------
  const badge = r => r.kind === 'founding'
    ? `<li class="rec founding"><b>Founding contributor</b><span>${esc(r.reason)}</span></li>`
    : r.kind === 'archive'
    ? `<li class="rec archive"><b>Filled an Open Archives request · <a href="#t-${esc(r.aesthetic)}" data-title="${esc(r.aesthetic_title)}">${esc(r.aesthetic_title)}</a></b><span>${esc(r.reason)}</span></li>`
    : `<li class="rec"><b>Featured contributor · <a href="#t-${esc(r.aesthetic)}" data-title="${esc(r.aesthetic_title)}">${esc(r.aesthetic_title)}</a></b><span>${esc(r.reason)}</span></li>`;
  async function profile(p, box, sb, mine) {
    const anchor = box.querySelector('.handle');
    const { data: recs } = await sb.rpc('profile_recognitions', { target: p.id });
    if (recs?.length && anchor) anchor.insertAdjacentHTML('afterend', `<ul class="recs" aria-label="Recognition">${recs.map(badge).join('')}</ul>`);
    if (mine || !p.is_public || !anchor) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn follow-person';
    const draw = on => { b.textContent = on ? 'Following ✓' : 'Follow'; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('quiet', on); };
    const p2 = document.createElement('p'); p2.className = 'pfollow'; p2.append(b);
    const note = document.createElement('small'); note.className = 'muted'; note.textContent = ' Their new posts show on Discover → Following. They won’t see that you follow them.';
    p2.append(note);
    (box.querySelector('.recs') || anchor).after(p2);
    if (!signedIn()) { draw(false); b.onclick = () => { sessionStorage.setItem('rh-back', location.hash); location.hash = '#signin'; }; return; }
    const me = ACC().session.user.id;
    const { data: f, error } = await sb.from('member_follows').select('followee').eq('follower', me).eq('followee', p.id).maybeSingle();
    if (error) { p2.remove(); return; }
    let on = !!f; draw(on);
    b.onclick = async () => {
      b.disabled = true;
      const r = on ? await sb.from('member_follows').delete().eq('follower', me).eq('followee', p.id)
                   : await sb.from('member_follows').insert({ follower: me, followee: p.id });
      b.disabled = false;
      if (r.error) return window.RH_LIBRARY?.toast?.(r.error.message);
      on = !on; draw(on);
      window.RH_LIBRARY?.toast?.(on ? `Following @${p.username}.` : `Stopped following @${p.username}.`);
    };
  }

  // ---------- aesthetic pages: featured contributors ----------
  async function featured(hero, slug) {
    if (!hero) return;
    const acc = ACC(); const cfg = await acc?.ready; if (!cfg?.enabled) return;
    const sb = await acc.client().catch(() => null); if (!sb) return;
    const { data } = await sb.rpc('featured_contributors', { slug });
    if (!data?.length || !hero.isConnected) return;
    const p = document.createElement('p'); p.className = 'pfeatured';
    p.innerHTML = 'Featured contributors: ' + data.map(u => `<a href="#u-${esc(u.username)}" title="${esc(u.reason)}">${esc(u.display_name || '@' + u.username)}</a>`).join(', ');
    hero.append(p);
  }

  // ---------- Discover → Following: new posts from people you follow ----------
  async function followingStrip(before) {
    const sb = await client(); if (!sb || !before?.isConnected) return 0;
    const { data: f, error } = await sb.from('member_follows').select('followee');
    if (error || !f?.length) return 0;
    const { data } = await sb.from('discoveries').select('*').in('discovered_by', f.map(x => x.followee)).eq('origin', 'community').eq('status', 'published').order('created_at', { ascending: false }).limit(12);
    if (!data?.length || !before.isConnected) return f.length;
    const sec = document.createElement('section'); sec.className = 'fpeople'; sec.setAttribute('aria-labelledby', 'h-fpeople');
    sec.innerHTML = '<h2 id="h-fpeople" class="subh">New from people you follow</h2><div class="shelfwrap"><div class="pfeed"></div></div>';
    before.before(sec);
    APP().mountCards(sec.querySelector('.pfeed'), data.map(window.RH_LIBRARY.asCard));
    return f.length;
  }

  // ---------- routing ----------
  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => h === 'notifications' || !!prev?.match(h),
    render: h => h === 'notifications' ? notificationsPage() : prev.render(h)
  };
  window.RH_PEOPLE = { nav, settingsPanel, profile, featured, followingStrip };
})();
