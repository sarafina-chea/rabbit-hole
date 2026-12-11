/* Rabbit Hole: Rabbit Trails (migration 0014).
 *
 *   #trails          your saved trails and your recent paths (private), with the switch to stop
 *                    recording and a button to clear your history
 *   #trail-<id>      one trail: walk it step by step. Shared trails open for anyone with the link.
 *
 * The path bar at the top of an aesthetic (app.js) calls onPath() each time the path changes.
 * While signed in, and only if recording is on, the path is kept in your private history.
 * "Save trail" turns the current path into a named trail. Trails are private until shared. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const clean = steps => steps.map(x => ({ slug: x.slug, title: String(x.title || x.slug).slice(0, 200) })).slice(-60);
  const client = async () => { const acc = ACC(); const cfg = await acc?.ready; if (!cfg?.enabled || !acc.session) return null; return acc.client().catch(() => null); };
  const toast = m => window.RH_LIBRARY?.toast?.(m);
  const chain = (steps, linkTo) => `<ol class="tchain">${steps.map((x, i) => `<li>${linkTo ? `<a href="#t-${esc(x.slug)}" data-walk="${i}">${esc(x.title)}</a>` : esc(x.title)}</li>`).join('')}</ol>`;

  // ---------- recording the current path ----------
  let current = { id: null, first: null }, timer = null, lastPath = [];
  function onPath(path) {
    lastPath = clean(path || []);
    drawSave();
    clearTimeout(timer);
    if (lastPath.length < 2) return;
    timer = setTimeout(record, 800);   // wait until the page settles, so the titles are right
  }
  async function record() {
    const steps = lastPath; if (steps.length < 2) return;
    const acc = ACC(); const sb = await client(); if (!sb) return;
    if (!acc.me) await acc.refreshMe?.();
    if (acc.me?.record_trails === false) return;
    if (current.id && current.first === steps[0].slug) {
      const { error } = await sb.from('trail_history').update({ steps }).eq('id', current.id);
      if (!error) return;
    }
    const { data, error } = await sb.from('trail_history').insert({ user_id: acc.session.user.id, steps }).select('id').single();
    if (!error) current = { id: data.id, first: steps[0].slug };
  }

  // The "Save trail" button at the end of the path bar.
  function drawSave() {
    const bar = $('#trail'); if (!bar) return;
    bar.querySelector('.tsave')?.remove();
    if (lastPath.length < 2 || !ACC()?.session) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tsave'; b.textContent = 'Save trail';
    b.onclick = () => saveDialog(lastPath);
    bar.append(b);
  }

  // A small dialog to name a trail before saving it.
  function saveDialog(steps, done) {
    let d = $('#tsavedlg');
    if (!d) { d = document.createElement('dialog'); d.id = 'tsavedlg'; d.className = 'tdlg'; d.setAttribute('aria-labelledby', 'tsaveh'); document.body.append(d); }
    const suggested = `${steps[0].title} to ${steps[steps.length - 1].title}`.slice(0, 120);
    d.innerHTML = `<form method="dialog" class="aform"><h2 id="tsaveh">Save this trail</h2>${chain(steps)}
      <label class="field"><span>Name</span><input name="title" maxlength="120" required value="${esc(suggested)}"></label>
      <label class="field"><span>Note (optional)</span><textarea name="note" rows="2" maxlength="600"></textarea></label>
      <p class="muted small">Only you can see it unless you share it.</p>
      <p class="say" role="status" aria-live="polite"></p>
      <p class="acts"><button class="btn" value="save">Save</button> <button class="btn quiet" value="cancel" formnovalidate>Cancel</button></p></form>`;
    const f = d.querySelector('form');
    f.onsubmit = async e => {
      if (e.submitter?.value !== 'save') return;
      e.preventDefault();
      const sb = await client(); if (!sb) return;
      const { error } = await sb.from('trails').insert({ owner: ACC().session.user.id, title: f.title.value.trim(), note: f.note.value.trim() || null, steps: clean(steps) });
      if (error) { const o = f.querySelector('.say'); o.className = 'say error'; o.textContent = error.message; return; }
      d.close(); toast('Trail saved. Find it in your library, under Trails.'); done?.();
    };
    d.showModal(); f.title.select();
  }

  // ---------- #trails ----------
  async function trailsPage(msg = '') {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    if (!acc.me) await acc.refreshMe?.();
    const me = acc.session.user.id;
    const [t, h] = await Promise.all([
      sb.from('trails').select('*').eq('owner', me).order('updated_at', { ascending: false }).limit(300),
      sb.from('trail_history').select('*').eq('user_id', me).order('updated_at', { ascending: false }).limit(100)
    ]);
    if (t.error) return acc.page('Trails', '<p class="lede">Trails aren’t set up yet.</p>');
    const recording = acc.me?.record_trails !== false;
    acc.page('Trails', `<p class="lede">A trail is the path you take from one aesthetic to the next by following links inside a rabbit hole. Save the ones worth keeping, name them, and walk them again. Only you can see your trails unless you share one.</p>
      <p><a href="#library">← Your library</a></p>
      <p class="say ${msg ? 'ok' : ''}" role="status" aria-live="polite">${esc(msg)}</p>
      <section class="panel" aria-labelledby="h-tsaved"><h2 id="h-tsaved">Saved trails</h2>
        ${t.data.length ? `<ul class="tlist">${t.data.map(x => `<li data-id="${esc(x.id)}">
          <h3><a href="#trail-${esc(x.id)}">${esc(x.title)}</a> ${x.is_public ? '<span class="pill ok">Shared</span>' : x.taken_down_at ? '<span class="pill warn">Made private after a report</span>' : '<span class="pill info">Private</span>'}</h3>
          ${x.note ? `<p>${esc(x.note)}</p>` : ''}${chain(x.steps)}
          <p class="acts"><button type="button" class="btn quiet" data-act="rename">Rename</button> <button type="button" class="btn quiet" data-act="share" aria-pressed="${x.is_public}" ${x.taken_down_at ? 'disabled' : ''}>${x.is_public ? 'Stop sharing' : 'Share'}</button>
          ${x.is_public ? `<button type="button" class="btn quiet" data-act="copy">Copy link</button>` : ''} <button type="button" class="btn danger" data-act="delete">Delete</button></p></li>`).join('')}</ul>`
          : '<p class="muted">No saved trails yet. Follow links from one aesthetic to another, then press <b>Save trail</b> on the path bar at the top.</p>'}
      </section>
      <section class="panel" aria-labelledby="h-thist"><h2 id="h-thist">Recent paths</h2>
        <p class="muted">Private. Never shown on your profile. Rabbit Hole keeps your newest 100.</p>
        <label class="check"><input type="checkbox" id="trec" ${recording ? 'checked' : ''}> <span>Keep a history of my paths</span></label>
        ${(h.data || []).length ? `<ul class="tlist hist">${h.data.map(x => `<li data-h="${esc(x.id)}">${chain(x.steps, true)}<p class="acts"><small class="muted">${esc(new Date(x.updated_at).toLocaleString())}</small> <button type="button" class="btn quiet" data-act="keep">Save as a trail</button></p></li>`).join('')}</ul>
          <p><button type="button" class="btn quiet" id="tclear">Clear history</button></p>`
          : `<p class="muted">${recording ? 'Nothing yet.' : 'History is off.'}</p>`}
      </section>`, true);
    $('#app .acct').classList.add('library');
    const box = $('#app .acct');
    const byId = id => t.data.find(x => x.id === id);
    box.querySelectorAll('.tlist:not(.hist) [data-act]').forEach(b => b.onclick = async () => {
      const id = b.closest('li').dataset.id, x = byId(id);
      if (b.dataset.act === 'rename') {
        const name = prompt('Rename this trail:', x.title); if (name === null || !name.trim()) return;
        const { error } = await sb.from('trails').update({ title: name.trim().slice(0, 120) }).eq('id', id);
        return error ? toast(error.message) : trailsPage('Renamed.');
      }
      if (b.dataset.act === 'share') {
        const { error } = await sb.from('trails').update({ is_public: !x.is_public }).eq('id', id);
        return error ? toast(error.message) : trailsPage(x.is_public ? 'It’s private again.' : 'Shared. Anyone with the link can open it' + (acc.me?.is_public ? ', and it’s listed on your profile.' : '. Your profile is private, so it doesn’t say who made it.'));
      }
      if (b.dataset.act === 'copy') {
        const url = location.origin + location.pathname + '#trail-' + id;
        try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { prompt('Copy this link:', url); }
        return;
      }
      if (b.dataset.act === 'delete') {
        if (!confirm('Delete “' + x.title + '”?')) return;
        const { error } = await sb.from('trails').delete().eq('id', id);
        return error ? toast(error.message) : trailsPage('Deleted.');
      }
    });
    box.querySelectorAll('.tlist.hist [data-act="keep"]').forEach(b => b.onclick = () => {
      const x = h.data.find(y => String(y.id) === b.closest('li').dataset.h);
      saveDialog(x.steps, () => trailsPage('Saved.'));
    });
    box.querySelectorAll('.tlist.hist [data-walk]').forEach(a => a.onclick = e => { e.preventDefault(); walk(h.data.find(y => String(y.id) === a.closest('li').dataset.h).steps, +a.dataset.walk); });
    $('#trec').onchange = async e => {
      const on = e.target.checked;
      const { error } = await sb.from('profiles').update({ record_trails: on }).eq('id', me);
      if (error) { e.target.checked = !on; return toast(error.message); }
      acc.me.record_trails = on; current = { id: null, first: null };
      toast(on ? 'Your paths will be kept again.' : 'Your paths won’t be kept. Your history so far is still here until you clear it.');
    };
    $('#tclear')?.addEventListener('click', async () => {
      if (!confirm('Clear your whole path history? Saved trails stay.')) return;
      const { error } = await sb.from('trail_history').delete().eq('user_id', me);
      current = { id: null, first: null };
      error ? toast(error.message) : trailsPage('History cleared.');
    });
  }

  // Walk a trail: open step i with the path up to it already in place, so "Path" shows it.
  function walk(steps, i) { APP()?.walk?.(clean(steps), i); }

  // ---------- #trail-<id> ----------
  async function trailPage(id) {
    const acc = ACC(); const cfg = await acc?.ready;
    const sb = cfg?.enabled ? await acc.client().catch(() => null) : null;
    if (!sb) return acc.page('Trail', '<p class="lede">Trails aren’t available right now.</p>');
    const { data } = await sb.rpc('shared_trail', { trail: id });
    const x = data?.[0];
    if (!x) return acc.page('Trail', '<p class="lede">This trail isn’t shared, or it was deleted.</p><p><a class="btn" href="#">Back to the lobby</a></p>');
    acc.page(x.title, `<p class="muted">${x.steps.length} steps${x.username ? ` · a trail by <a href="#u-${esc(x.username)}">${esc(x.display_name || '@' + x.username)}</a>` : ''}${x.mine ? ' · yours' : ''}</p>
      ${x.note ? `<p class="lede">${esc(x.note)}</p>` : ''}
      ${chain(x.steps, true)}
      <p><a class="btn" href="#t-${esc(x.steps[0].slug)}" data-walk="0" id="twalk">Start walking</a> ${x.mine ? '<a class="btn quiet" href="#trails">Your trails</a>' : window.RH_REPORTS?.thingButton('trail', x.id, x.title) || ''}</p>`, true);
    $('#app .acct').classList.add('library');
    document.querySelectorAll('#app [data-walk]').forEach(a => a.onclick = e => { e.preventDefault(); walk(x.steps, +a.dataset.walk); });
  }

  // Shared trails on a public profile.
  async function profile(p, box, sb) {
    const { data } = await sb.rpc('profile_trails', { target: p.id });
    if (!data?.length || !box.isConnected) return;
    const sec = document.createElement('section'); sec.className = 'panel ptrails'; sec.setAttribute('aria-labelledby', 'h-ptrails');
    sec.innerHTML = `<h2 id="h-ptrails">Trails</h2><ul class="tlist">${data.map(x => `<li><h3><a href="#trail-${esc(x.id)}">${esc(x.title)}</a></h3>${chain(x.steps)}</li>`).join('')}</ul>`;
    box.append(sec);
  }

  const prev = window.RH_EXTRA_ROUTES;
  const mine = h => h === 'trails' || (h.startsWith('trail-') && UUID.test(h.slice(6)));
  window.RH_EXTRA_ROUTES = {
    match: h => mine(h) || !!prev?.match(h),
    render: h => !mine(h) ? prev.render(h) : h === 'trails' ? trailsPage() : trailPage(h.slice(6))
  };
  window.RH_TRAILS = { onPath, profile, saveDialog };
})();
