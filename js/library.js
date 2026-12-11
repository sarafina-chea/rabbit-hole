/* Rabbit Hole library: saving, collections and discovery pages.
 *
 * Pages: #library   #c-<collection id>   #d-<discovery id>
 *
 * A card from a feed is saved through the server (/api/rh?action=save), which checks the
 * feed's seal and stores the discovery once. Everything after that (saves, collections,
 * covers, order) is read and written directly in Supabase, where Row Level Security
 * decides who may see or change what. This file only draws it.
 *
 * Uses js/account.js (window.RH_ACCOUNT) for sign-in, and app.js (window.RH_APP) to draw
 * cards exactly the way the feeds do. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT;
  const APP = () => window.RH_APP;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const RELATION = { historical_origin: 'Historical origin', cultural_context: 'Cultural context', influence: 'Influence',
    modern_interpretation: 'Modern interpretation', personal_expression: 'Personal expression', adjacent_reference: 'Related reference' };
  const KIND = { image: 'Image', photograph: 'Photograph', historical_artwork: 'Historical artwork', music_track: 'Song', video: 'Video',
    playlist: 'Playlist', historical_fact: 'Fact', article: 'From the archive', illustration: 'Illustration' };

  // What this person has saved: by fingerprint (feed cards) and by id (stored discoveries).
  const saved = { fps: new Set(), ids: new Set(), loaded: false };
  const BOOKMARK = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z" fill="currentColor"/></svg>';

  // ---------- the Save button on every savable card ----------
  function decorate(el, it) {
    if (!it || (!it.sig && !it._discId)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'save';
    b.setAttribute('aria-label', 'Save “' + (it.title || it.heading || it.big || 'this') + '”');
    b.innerHTML = BOOKMARK + '<span>Save</span>';
    el.appendChild(b);
    if (it._discId) {
      const a = document.createElement('a');
      a.className = 'dlink'; a.href = '#d-' + it._discId; a.textContent = 'Details';
      a.setAttribute('aria-label', 'Details: ' + (it.title || it.heading || 'discovery'));
      el.appendChild(a);
    }
    mark(el);
  }
  const isSaved = it => !!((it._discId && saved.ids.has(it._discId)) || (it.fp && saved.fps.has(it.fp)));
  function mark(el) {
    const b = el.querySelector(':scope > .save'); if (!b) return;
    const on = isSaved(el._item || {});
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    b.querySelector('span').textContent = on ? 'Saved' : 'Save';
  }
  const markAll = () => document.querySelectorAll('.card').forEach(mark);

  async function loadSaved() {
    const sb = await ACC()?.client().catch(() => null);
    saved.fps.clear(); saved.ids.clear(); saved.loaded = false;
    if (!sb || !ACC().session) { markAll(); return; }
    const { data } = await sb.from('saves').select('discovery_id, discoveries(fingerprint)').limit(5000);
    for (const r of data || []) { saved.ids.add(r.discovery_id); if (r.discoveries?.fingerprint) saved.fps.add(r.discoveries.fingerprint); }
    saved.loaded = true; markAll();
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('.card > .save'); if (!b) return;
    e.preventDefault();
    const card = b.closest('.card'), it = card._item || {};
    const acc = ACC();
    const cfg = await acc.ready;
    if (!cfg.enabled) return;
    const sb = await acc.client();
    if (!acc.session) { sessionStorage.setItem('rh-back', location.hash || '#'); location.hash = '#signin'; return; }
    let id = it._discId || null;
    if (!isSaved(it)) {
      b.disabled = true; b.querySelector('span').textContent = 'Saving…';
      try { id = await saveItem(sb, it); } catch (err) { b.disabled = false; mark(card); toast(err.message); return; }
      b.disabled = false;
      saved.ids.add(id); if (it.fp) saved.fps.add(it.fp);
      if (!it._discId) it._discId = id;
      markAll();
    } else if (!id) {
      const { data } = await sb.from('discoveries').select('id').eq('fingerprint', it.fp).maybeSingle();
      id = data?.id;
    }
    if (id) openSaveBox(sb, id, it, b);
  });

  async function saveItem(sb, it) {
    if (it.sig) {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      const { _discId, ...item } = it;
      const r = await fetch('/api/rh?action=save', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ item }) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(out.error || 'Could not save. Please try again.');
      return out.id;
    }
    const { error } = await sb.from('saves').insert({ user_id: ACC().session.user.id, discovery_id: it._discId });
    if (error && !/duplicate/.test(error.message)) throw new Error(/up to/.test(error.message) ? error.message : 'Could not save. Please try again.');
    return it._discId;
  }

  function toast(msg) {
    let t = $('#rh-toast');
    if (!t) { t = document.createElement('p'); t.id = 'rh-toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 4000);
  }

  // ---------- "Saved to your Library" box: choose collections ----------
  async function openSaveBox(sb, id, it, opener) {
    let d = $('#savebox');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'savebox'; d.setAttribute('aria-labelledby', 'savebox-h');
      d.addEventListener('click', e => { if (e.target === d) d.close(); });
      document.body.appendChild(d);
    }
    d.onclose = () => opener?.focus();
    const me = ACC().session.user.id;
    const [cols, inn, sv] = await Promise.all([
      sb.from('collections').select('id, title, is_public').eq('owner', me).order('updated_at', { ascending: false }),
      sb.from('collection_items').select('collection_id').eq('discovery_id', id),
      sb.from('saves').select('*').eq('user_id', me).eq('discovery_id', id).maybeSingle()
    ]);
    const hasNotes = sv.data && 'note' in sv.data;     // migration 0010
    const inSet = new Set((inn.data || []).map(r => r.collection_id));
    const title = it.title || it.heading || it.big || 'Discovery';
    d.innerHTML = `<form method="dialog" class="sbox">
      <h2 id="savebox-h">Saved to your Library</h2><p class="what">${esc(title)}</p>
      <fieldset><legend>Add to collections</legend>
        <ul class="clist">${(cols.data || []).map(c => `<li><label class="check"><input type="checkbox" value="${c.id}" ${inSet.has(c.id) ? 'checked' : ''}> <span>${esc(c.title)}${c.is_public ? ' <small>public</small>' : ''}</span></label></li>`).join('') || '<li class="muted">No collections yet. Make your first one below.</li>'}</ul>
      </fieldset>
      ${hasNotes ? `<label class="field pnote"><span>Private note <small>(only you see it)</small></span><textarea name="pnote" rows="2" maxlength="2000" placeholder="Why you saved it, where you’d use it…">${esc(sv.data.note || '')}</textarea></label>` : ''}
      <div class="newc"><label class="field"><span>New collection</span><input name="newtitle" maxlength="120" placeholder="e.g. Moodboard for my zine"></label><button type="button" class="btn quiet" id="mk">Create and add</button></div>
      <p class="say" role="status" aria-live="polite"></p>
      <div class="row"><a href="#d-${id}" class="btn quiet" id="godetail">See its page</a><button type="button" class="btn quiet" id="unsave">Remove from Library</button><button class="btn" value="done">Done</button></div>
    </form>`;
    const say = (m, ok) => { const o = d.querySelector('.say'); o.textContent = m; o.className = 'say ' + (ok ? 'ok' : 'error'); };
    d.querySelectorAll('.clist input').forEach(cb => cb.onchange = async () => {
      const r = cb.checked
        ? await sb.from('collection_items').insert({ collection_id: cb.value, discovery_id: id, position: Math.floor(Date.now() / 1000) })
        : await sb.from('collection_items').delete().eq('collection_id', cb.value).eq('discovery_id', id);
      if (r.error && !/duplicate/.test(r.error.message)) { cb.checked = !cb.checked; return say(r.error.message); }
      say(cb.checked ? 'Added.' : 'Removed from that collection.', true);
    });
    d.querySelector('#mk').onclick = async () => {
      const t = d.querySelector('[name=newtitle]').value.trim();
      if (!t) return say('Give the collection a name first.');
      const { data: c, error } = await sb.from('collections').insert({ owner: me, title: t }).select('id').single();
      if (error) return say(error.message);
      await sb.from('collection_items').insert({ collection_id: c.id, discovery_id: id, position: Math.floor(Date.now() / 1000) });
      openSaveBox(sb, id, it, opener);
    };
    const pn = d.querySelector('[name=pnote]');
    if (pn) {
      let last = pn.value;
      const keep = async () => {
        if (pn.value === last) return;
        const { error } = await sb.from('saves').update({ note: pn.value.trim() || null }).eq('user_id', me).eq('discovery_id', id);
        if (error) return say('Couldn’t save your note.');
        last = pn.value; say('Note saved.', true);
      };
      pn.addEventListener('change', keep);
      d.addEventListener('close', keep, { once: true });
    }
    d.querySelector('#godetail').onclick = () => d.close();
    d.querySelector('#unsave').onclick = async () => {
      await sb.from('saves').delete().eq('user_id', me).eq('discovery_id', id);
      saved.ids.delete(id); if (it.fp) saved.fps.delete(it.fp);
      markAll(); d.close(); toast('Removed from your Library. It stays in any collections you added it to.');
      if (location.hash === '#library') render('library');
    };
    if (!d.open) d.showModal();
    d.querySelector('input, button').focus();
  }

  // ---------- shared drawing helpers ----------
  // A stored discovery drawn as a card. Videos and Spotify players keep their own id as mediaId,
  // because the card's id becomes the discovery's.
  // (Videos saved before this fix have no id stored: it's read back from their YouTube link.)
  const mediaIdOf = d => d.data?.mediaId || d.data?.id || (d.data?.kind === 'video' ? (String(d.data.source || d.source_url || '').match(/[?&]v=([\w-]{11})/) || [])[1] : null);
  const asCard = d => ({ ...(d.data || {}), ...(['video', 'embed'].includes(d.data?.kind) && mediaIdOf(d) ? { mediaId: mediaIdOf(d) } : {}),
    id: 'd-' + d.id, _discId: d.id, ...(d.data?.kind ? {} : { kind: 'text', body: d.note || d.title }) });
  function shelf(box, discoveries) {
    box.innerHTML = '';
    if (!discoveries.length) return [];
    return APP().mountCards(box, discoveries.map(asCard));
  }
  const coverOf = d => d && APP().safeUrl(d.media_url || d.data?.url || d.data?.art || d.data?.thumb, APP().IMG_HOSTS);
  const shell = (title, body) => ACC().page(title, body, true);

  // ---------- #library ----------
  async function libraryPage() {
    const sb = await ACC().needSignIn(); if (!sb) return;
    const me = ACC().session.user.id;
    shell('Your library', `<p class="lede">Everything you’ve saved, and the collections you make from it. Only you can see your saves. Collections stay private unless you make them public.</p>
      <p><a class="btn quiet" href="#trails">Your trails</a></p>
      <section class="panel" aria-labelledby="h-cols"><h2 id="h-cols">Collections</h2>
        <form class="row newcol" id="nc"><label class="field"><span>New collection</span><input name="t" maxlength="120" required placeholder="Name it"></label><button class="btn" type="submit">Create</button></form>
        <p class="say" role="status" aria-live="polite"></p>
        <ul class="ctiles" id="ctiles"><li class="muted">Loading…</li></ul></section>
      <section class="panel" aria-labelledby="h-saved"><h2 id="h-saved">Saved</h2>
        <div class="lfilter" role="group" aria-label="Show"><button type="button" data-show="saved" aria-pressed="true">Saved</button><button type="button" data-show="appreciate" aria-pressed="false">♥ Appreciated</button><button type="button" data-show="new_to_me" aria-pressed="false">✦ New to me</button></div>
        <label class="field search"><span>Search</span><input type="search" id="q" placeholder="Title, artist, source, your notes…"></label>
        <p class="muted" id="count" role="status" aria-live="polite"></p>
        <div class="shelfwrap"><div id="shelf"></div></div></section>`);
    $('#app .acct').classList.add('library');
    const [{ data: cols }, { data: saves }, reacts] = await Promise.all([
      sb.from('collections').select('id, title, is_public, cover_discovery, updated_at, collection_items(count)').eq('owner', me).order('updated_at', { ascending: false }),
      sb.from('saves').select('*, discoveries(*)').eq('user_id', me).order('created_at', { ascending: false }).limit(1000),
      sb.from('reactions').select('kind, created_at, discoveries(*)').eq('user_id', me).order('created_at', { ascending: false }).limit(2000)   // migration 0010
    ]);
    await drawTiles($('#ctiles'), sb, cols || [], 'Make one above, or press Save on anything in a rabbit hole and pick “Create and add”.');
    const notes = new Map((saves || []).map(s => [s.discovery_id, s.note || '']));
    const lists = {
      saved: (saves || []).map(s => s.discoveries).filter(Boolean),
      appreciate: (reacts.data || []).filter(r => r.kind === 'appreciate').map(r => r.discoveries).filter(Boolean),
      new_to_me: (reacts.data || []).filter(r => r.kind === 'new_to_me').map(r => r.discoveries).filter(Boolean)
    };
    if (reacts.error) $('#app .lfilter').hidden = true;     // before migration 0010
    let show = 'saved';
    const WORD = { saved: ['saved', 'saves', 'Nothing saved yet. Open any rabbit hole and press <b>Save</b> on a picture, song, video or fact.'],
      appreciate: ['appreciated', 'things you appreciated', 'Nothing appreciated yet. Press <b>♥ Appreciate</b> on anything you love.'],
      new_to_me: ['marked new to you', 'things new to you', 'Nothing marked yet. Press <b>✦ New to me</b> on things you’d never seen before.'] };
    const draw = () => {
      const all = lists[show], [w, many, empty] = WORD[show];
      const q = $('#q').value.trim().toLowerCase();
      const list = q ? all.filter(d => [d.title, d.creator, d.note, d.source_name, d.license, notes.get(d.id)].join(' ').toLowerCase().includes(q)) : all;
      $('#count').textContent = all.length ? (q ? `${list.length} of ${all.length} ${many} match.` : `${all.length} ${w}.`) : '';
      shelf($('#shelf'), list);
      if (!all.length) $('#shelf').innerHTML = `<p class="empty">${empty}</p>`;
      else if (!list.length) $('#shelf').innerHTML = '<p class="empty">Nothing matches that search.</p>';
    };
    $('#app .lfilter').onclick = e => {
      const b = e.target.closest('button[data-show]'); if (!b) return;
      show = b.dataset.show;
      $('#app .lfilter').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      $('#h-saved').textContent = { saved: 'Saved', appreciate: 'Appreciated', new_to_me: 'New to me' }[show];
      draw();
    };
    let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(draw, 150); };
    draw();
    $('#nc').onsubmit = async e => {
      e.preventDefault();
      const title = e.target.t.value.trim(); if (!title) return;
      const { data, error } = await sb.from('collections').insert({ owner: me, title }).select('id').single();
      if (error) return ACC().say($('#app .panel'), error.message);
      location.hash = '#c-' + data.id;
    };
  }

  async function drawTiles(ul, sb, cols, emptyText) {
    if (!cols.length) { ul.innerHTML = `<li class="muted">${emptyText}</li>`; return; }
    const coverIds = cols.map(c => c.cover_discovery).filter(Boolean);
    const covers = new Map();
    if (coverIds.length) { const { data } = await sb.from('discoveries').select('id, media_url, data').in('id', coverIds); (data || []).forEach(d => covers.set(d.id, d)); }
    // Collections without a chosen cover use their first picture.
    const bare = cols.filter(c => !c.cover_discovery).map(c => c.id);
    const firsts = new Map();
    if (bare.length) {
      const { data } = await sb.from('collection_items').select('collection_id, position, discoveries(id, media_url, data)').in('collection_id', bare).order('position').limit(400);
      for (const r of data || []) if (!firsts.has(r.collection_id) && coverOf(r.discoveries)) firsts.set(r.collection_id, r.discoveries);
    }
    ul.innerHTML = cols.map(c => {
      const img = coverOf(covers.get(c.cover_discovery) || firsts.get(c.id));
      const n = c.collection_items?.[0]?.count ?? null;
      return `<li><a class="ctile" href="#c-${c.id}"><span class="cpic">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="cpat" aria-hidden="true"></span>'}</span>
        <b>${esc(c.title)}</b><small>${n != null ? n + (n === 1 ? ' discovery' : ' discoveries') + ' · ' : ''}${c.is_public ? 'Public' : 'Private'}</small></a></li>`;
    }).join('');
  }

  // ---------- #c-<id> ----------
  async function collectionPage(id) {
    const sb = await ACC().needAccounts(); if (!sb) return;
    const { data: c } = await sb.from('collections').select('*').eq('id', id).maybeSingle();
    if (!c) return shell('Not found', '<p class="lede">This collection is private, or it doesn’t exist.</p><p><a class="btn" href="#">Back to Rabbit Hole</a></p>');
    const mine = ACC().session?.user.id === c.owner;
    const [{ data: items }, { data: owner }] = await Promise.all([
      sb.from('collection_items').select('discovery_id, position, note, discoveries(*)').eq('collection_id', id).order('position').order('added_at'),
      sb.from('profiles').select('username, display_name').eq('id', c.owner).maybeSingle()
    ]);
    const list = (items || []).filter(r => r.discoveries);
    const by = owner?.username ? `<a href="#u-${esc(owner.username)}">${esc(owner.display_name || '@' + owner.username)}</a>` : 'a Rabbit Hole member';
    shell(esc(c.title), `<p class="handle">A collection by ${by} · ${list.length} ${list.length === 1 ? 'discovery' : 'discoveries'}${mine ? ` · <b>${c.is_public ? 'Public' : 'Private: only you can see it'}</b>` : ''}</p>
      ${c.description ? `<p class="bio">${esc(c.description)}</p>` : ''}
      ${mine ? `<details class="panel edit"><summary>Edit collection</summary>
        <form class="aform" id="ce" novalidate>
          <label class="field"><span>Name</span><input name="title" maxlength="120" required value="${esc(c.title)}"></label>
          <label class="field"><span>Description</span><textarea name="description" maxlength="1000" rows="3">${esc(c.description || '')}</textarea></label>
          <label class="check"><input type="checkbox" name="is_public" ${c.is_public ? 'checked' : ''}> <span>Public: anyone with the link can see it, and it shows on your profile.</span></label>
          <button class="btn" type="submit">Save changes</button><p class="say" role="status" aria-live="polite"></p>
        </form>
        <h3>Arrange</h3><ol class="arrange" id="arr">${list.map((r, i) => {
          const d = r.discoveries, img = coverOf(d);
          return `<li data-id="${d.id}"><span class="th">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span><span class="t">${esc(d.title)}${c.cover_discovery === d.id ? ' <small>cover</small>' : ''}</span>
            <span class="ctl"><button type="button" class="btn quiet up" ${i === 0 ? 'disabled' : ''} aria-label="Move up: ${esc(d.title)}">↑</button><button type="button" class="btn quiet down" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move down: ${esc(d.title)}">↓</button>
            ${img ? `<button type="button" class="btn quiet cov" aria-label="Use as cover: ${esc(d.title)}">Cover</button>` : ''}<button type="button" class="btn quiet rm" aria-label="Remove from collection: ${esc(d.title)}">Remove</button></span></li>`;
        }).join('') || '<li class="muted">Nothing here yet. Press Save on anything in a rabbit hole and tick this collection.</li>'}</ol>
        <p><button type="button" class="btn danger" id="cdel">Delete this collection</button> <small class="muted">The discoveries stay in your Library.</small></p>
      </details>` : ''}
      ${mine && c.taken_down_at ? '<p class="say error">This collection was made private after a report, so it can’t be made public again for now. Write to us if you think that’s a mistake.</p>' : ''}
      ${c.is_public ? `<p><button type="button" class="btn quiet" id="share">Copy link to share</button>${!mine ? ' ' + (window.RH_REPORTS?.thingButton('collection', c.id, c.title) || '') : ''}</p>` : ''}
      <div class="shelfwrap"><div id="shelf"></div></div>
      ${!list.length ? '<p class="empty">This collection is empty.</p>' : ''}`);
    $('#app .acct').classList.add('library');
    shelf($('#shelf'), list.map(r => r.discoveries));
    $('#share')?.addEventListener('click', async () => {
      const link = location.origin + '/#c-' + id;
      try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { prompt('Copy this link:', link); }
    });
    if (!mine) return;
    const f = $('#ce');
    f.onsubmit = async e => {
      e.preventDefault();
      const v = { title: f.title.value.trim(), description: f.description.value.trim() || null, is_public: f.is_public.checked };
      if (!v.title) return ACC().say(f, 'Give it a name.');
      const { error } = await sb.from('collections').update(v).eq('id', id);
      if (error) return ACC().say(f, error.message);
      collectionPage(id);
    };
    const order = () => [...$('#arr').children].map(li => li.dataset.id).filter(Boolean);
    const saveOrder = async ids => {
      await Promise.all(ids.map((d, i) => sb.from('collection_items').update({ position: i }).eq('collection_id', id).eq('discovery_id', d)));
      await collectionPage(id); $('#app details.edit').open = true;
    };
    $('#arr').onclick = async e => {
      const li = e.target.closest('li[data-id]'); if (!li) return;
      const ids = order(), i = ids.indexOf(li.dataset.id);
      if (e.target.closest('.up') && i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await saveOrder(ids); $(`#arr li[data-id="${li.dataset.id}"] .up`)?.focus(); }
      else if (e.target.closest('.down') && i < ids.length - 1) { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; await saveOrder(ids); $(`#arr li[data-id="${li.dataset.id}"] .down`)?.focus(); }
      else if (e.target.closest('.cov')) { const { error } = await sb.from('collections').update({ cover_discovery: li.dataset.id }).eq('id', id); if (error) toast(error.message); else { await collectionPage(id); $('#app details.edit').open = true; toast('Cover updated.'); } }
      else if (e.target.closest('.rm')) { await sb.from('collection_items').delete().eq('collection_id', id).eq('discovery_id', li.dataset.id); await collectionPage(id); $('#app details.edit').open = true; }
    };
    $('#cdel').onclick = async () => {
      if (!confirm('Delete “' + c.title + '”? The discoveries stay in your Library.')) return;
      const { error } = await sb.from('collections').delete().eq('id', id);
      if (error) return toast(error.message);
      location.hash = '#library';
    };
  }

  // ---------- #d-<id> ----------
  async function discoveryPage(id) {
    const sb = await ACC().needAccounts(true); if (!sb) return;
    const { data: d } = await sb.from('discoveries').select('*').eq('id', id).maybeSingle();
    if (!d) return shell('Not available', '<p class="lede">This discovery doesn’t exist, or it has been taken down.</p><p><a class="btn" href="#">Back to Rabbit Hole</a></p>');
    const [{ data: links }, { data: inCols }] = await Promise.all([
      sb.from('discovery_aesthetics').select('aesthetic, relationship').eq('discovery_id', id),
      sb.from('collection_items').select('collections(id, title, is_public, owner)').eq('discovery_id', id).limit(50)
    ]);
    const publicCols = (inCols || []).map(r => r.collections).filter(c => c?.is_public);
    let owners = new Map();
    if (publicCols.length) { const { data } = await sb.from('profiles').select('id, username').in('id', [...new Set(publicCols.map(c => c.owner))]); (data || []).forEach(p => owners.set(p.id, p.username)); }
    let related = [];
    const aes = (links || []).map(l => l.aesthetic);
    if (aes.length) {
      const { data } = await sb.from('discovery_aesthetics').select('discovery_id, discoveries(*)').in('aesthetic', aes).neq('discovery_id', id).order('created_at', { ascending: false }).limit(24);
      const seen = new Set(); related = (data || []).map(r => r.discoveries).filter(x => x && !seen.has(x.id) && seen.add(x.id)).slice(0, 12);
    }
    let finder = '';
    if (d.discovered_by) { const { data: p } = await sb.from('profiles').select('username, display_name').eq('id', d.discovered_by).maybeSingle(); if (p?.username) finder = `<a href="#u-${esc(p.username)}">${esc(p.display_name || '@' + p.username)}</a>`; }
    const src = APP().safeUrl(d.source_url, [...APP().IMG_HOSTS, ...APP().LINK_HOSTS]);
    const lic = APP().safeUrl(d.license_url, ['creativecommons.org']);
    const rights = {
      public_domain: 'Public domain: free to use for any purpose. Crediting the source is still kind.',
      open_license: `Openly licensed: you may reuse it if you credit it as the license asks${/SA/.test(d.license || '') ? ' and share changes under the same license' : ''}.`,
      embed_only: 'Plays from the original service. Rabbit Hole doesn’t host or copy it.',
      link_only: 'Shown as a link to the original only.',
      unknown: 'Rights unclear: shown from its original source and not cleared for reuse.'
    }[d.rights_status];
    const when = new Date(d.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    shell(esc(d.title), `<p class="kind">${esc(KIND[d.kind] || d.kind.replace(/_/g, ' '))}${d.date_label ? ' · ' + esc(d.date_label) : ''}</p>
      <div class="dgrid"><div class="shelfwrap dmedia"><div id="main1"></div></div>
      <dl class="facts">
        ${d.creator ? `<dt>Created by</dt><dd>${esc(d.creator)}</dd>` : ''}
        <dt>Source</dt><dd>${src ? `<a href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(d.source_name || 'Original source')}</a>` : esc(d.source_name || 'Unknown')}</dd>
        <dt>License</dt><dd>${lic ? `<a href="${esc(lic)}" target="_blank" rel="noopener noreferrer">${esc(d.license || 'License')}</a>` : esc(d.license || 'Unknown')}</dd>
        <dt>Using it</dt><dd>${esc(rights)}${d.attribution ? `<br><small>Credit line: ${esc(d.attribution)}</small>` : ''}</dd>
        <dt>Discovered by</dt><dd>${finder || 'Found by Rabbit Hole'} · added ${esc(when)}</dd>
        ${aes.length ? `<dt>Aesthetics</dt><dd><ul class="chips plain">${links.map(l => `<li><a href="#t-${esc(l.aesthetic)}" data-title="${esc(l.aesthetic.replace(/-/g, ' '))}">${esc(l.aesthetic.replace(/-/g, ' '))}</a> <small>${esc(RELATION[l.relationship] || '')}</small></li>`).join('')}</ul></dd>` : ''}
        ${publicCols.length ? `<dt>In public collections</dt><dd><ul class="plain">${publicCols.map(c => `<li><a href="#c-${c.id}">${esc(c.title)}</a>${owners.get(c.owner) ? ` <small>by @${esc(owners.get(c.owner))}</small>` : ''}</li>`).join('')}</ul></dd>` : ''}
      </dl></div>
      ${related.length ? `<section class="panel"><h2>More from ${aes.length === 1 ? esc(aes[0].replace(/-/g, ' ')) : 'these aesthetics'}</h2><div class="shelfwrap"><div id="rel"></div></div></section>` : ''}`);
    $('#app .acct').classList.add('library', 'discovery');
    APP().mountCards($('#main1'), [asCard(d)], { cols: 1 });
    $('#main1 .dlink')?.remove();   // it would only link to this same page
    $('#main1 .react')?.remove();  // the page has its own Appreciate and New to me buttons
    if (window.RH_REACTIONS) $('#main1').after(window.RH_REACTIONS.bar({ _discId: d.id, title: d.title, fp: d.fingerprint }));
    if (ACC().session) {
      const { data: mySave } = await sb.from('saves').select('*').eq('user_id', ACC().session.user.id).eq('discovery_id', d.id).maybeSingle();
      if (mySave?.note) { const n = document.createElement('p'); n.className = 'mynote'; n.innerHTML = `<b>Your private note:</b> ${esc(mySave.note)}`; (document.querySelector('#app .dreact') || $('#main1')).after(n); }
    }
    const rep = document.createElement('p'); rep.className = 'dreport';
    rep.innerHTML = `<button type="button" class="btn quiet" id="dreport">Report</button> <a href="#copyright/${esc(d.id)}">Is this your work? Send a copyright notice</a>`;
    (document.querySelector('#app .mynote') || document.querySelector('#app .dreact') || $('#main1')).after(rep);
    $('#dreport').onclick = e => window.RH_REPORTS?.open({ _discId: d.id, title: d.title }, e.currentTarget);
    if (related.length) shelf($('#rel'), related);
  }

  async function render(h) {
    if (h === 'library') return libraryPage();
    if (h.startsWith('c-')) return collectionPage(h.slice(2));
    if (h.startsWith('d-')) return discoveryPage(h.slice(2));
  }

  window.RH_LIBRARY = { decorate, loadSaved, markAll, openSaveBox, drawTiles, asCard, toast };
  window.RH_EXTRA_ROUTES = {
    match: h => h === 'library' || (/^[cd]-/.test(h) && UUID.test(h.slice(2))),
    render
  };
})();
