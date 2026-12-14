/* Rabbit Hole: Contribute (Phase 5, migration 0007; reorganised 2026-12-14).
 *
 *   #contribute               the Contribute page: every way to add something, sorted by what you have.
 *                             "Post it" (Takes, Edits, Finds, Originals, Manifestos: js/compose.js) or
 *                             "Add it to an aesthetic's page" (the form below), plus Open Archives.
 *   #contribute/add[/<kind>]  add a picture, a link or some knowledge to an aesthetic's page
 *   #contribute/<aesthetic>   the same, with that aesthetic already chosen
 *   #contribute/mine          your contributions, their status and the reviewer's messages
 *   #contribute/edit/<id>     change one that was sent back for changes
 *
 * The server (api/_contribute.js) screens everything before storing it, and nothing is
 * published until the founder approves it in Studio → Review. */
(() => {
  'use strict';
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const REL = [['historical_origin', 'Historical origin: where it comes from'], ['cultural_context', 'Cultural context: the world around it'], ['influence', 'Influence: something it shaped or was shaped by'],
    ['modern_interpretation', 'Modern take: a recent version of it'], ['personal_expression', 'Personal expression: how someone lives it'], ['adjacent_reference', 'Nearby: related, but not quite it']];
  const OWN = ['All rights reserved (shown on Rabbit Hole with my permission)', 'CC BY 4.0', 'CC BY-SA 4.0', 'CC0 1.0'];
  const OWN_HELP = { 'CC BY 4.0': 'Anyone may reuse it if they credit you.', 'CC BY-SA 4.0': 'Anyone may reuse it if they credit you and share alike.', 'CC0 1.0': 'You give up all rights: anyone may use it freely.', [OWN[0]]: 'Only Rabbit Hole may show it. It can’t be used as anyone’s profile picture.' };
  const STATUS = { pending: ['Waiting for review', 'info'], changes_requested: ['Changes requested', 'warn'], rejected: ['Not accepted', 'error'], published: ['Published', 'ok'], removed: ['Removed', 'error'], withdrawn: ['Withdrawn', 'muted'] };

  const api = async (action, body) => {
    const s = ACC()?.session;
    const r = await fetch('/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: 'Something went wrong' }));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { problems: j.problems || [j.error], status: r.status });
    return j;
  };

  async function switches(sb) {
    const { data } = await sb.from('site_settings').select('key, value').in('key', ['submissions_paused', 'uploads_paused', 'daily_submissions_new']);
    const v = Object.fromEntries((data || []).map(x => [x.key, x.value]));
    return { closed: v.submissions_paused !== false, uploadsClosed: v.uploads_paused !== false, daily: Number(v.daily_submissions_new) || 3 };
  }

  // A picture is made smaller in the browser before sending (at most 2,048 pixels on a side,
  // as JPEG). This also drops hidden photo data such as the location.
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP picture.');
    if (file.size > 25 * 1024 * 1024) throw new Error('That file is very large. Choose one under 25 MB.');
    const bmp = await createImageBitmap(file).catch(() => { throw new Error('That picture couldn’t be read.'); });
    const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
    const data = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
    return { data, type: 'image/jpeg', preview: 'data:image/jpeg;base64,' + data, w: c.width, h: c.height, kb: Math.round(blob.size / 1024) };
  }

  // Levels (migration 0011): they go up as a member's posts are published.
  const LEVEL = { member: ['New member', null], established: ['Established', 10], trusted: ['Trusted', 25], curator: ['Curator', 50], admin: ['Admin', null] };
  const levelLine = (role, daily) => {
    const [name, n] = LEVEL[role] || LEVEL.member;
    const limit = role === 'admin' ? 'There’s no daily limit for you' : `You can send up to ${n || daily} a day`;
    return `<p class="level"><span class="pill">${name}</span> ${limit}. ${role === 'admin' ? '' : role === 'trusted' || role === 'curator' ? 'Thank you for all you’ve shared.' : 'As more of your posts are published, you can send more.'}</p>`;
  };

  const tabs = (mode, n) => `<nav class="dtabs" aria-label="Create">${[['#contribute', 'Create', ['hub', 'new']], ['#archives', 'Open Archives', ['archives']], ['#my-posts', 'Your posts', ['posts']], ['#contribute/mine', 'Your contributions' + (n ? ` (${n})` : ''), ['mine']]]
    .map(([h, l, m]) => `<a href="${h}" ${m.includes(mode) ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;

  // ---------- #contribute: every way to add something, by what you have ----------
  const POSTS = [
    ['take', 'Take', 'Words', 'An opinion, observation or argument.', 'In defense of being overdressed'],
    ['edit', 'Edit', 'Pictures you put together', 'A collection of pictures that belong together, picked from Rabbit Hole’s picture search or your saves.', 'Objects that look like perfume bottles'],
    ['find', 'Find', 'A link', 'Something worth seeing: an article, a video, a shop, a place.', 'The Memphis Group'],
    ['original', 'Original', 'Your own picture', 'Something you made: a drawing, an outfit, a photo, a room, a collage.', 'My pink bedroom'],
    ['manifesto', 'Manifesto', 'Words', 'A new idea for an aesthetic, in your words.', 'Office Romanticism']
  ];
  const PAGE = [
    ['upload', 'A picture', 'A picture you found that shows an aesthetic: art, design, fashion, places, objects.'],
    ['link', 'A link', 'A song, video, article, website, book, film or font that belongs to an aesthetic.'],
    ['knowledge', 'Some knowledge', 'History, a fact or a correction, with sources.']
  ];
  async function hub() {
    const acc = ACC();
    let sw = { closed: true, uploadsClosed: true }, isAdmin = false, signedIn = false;
    try { const sb = await acc?.client(); if (sb) { sw = await switches(sb); signedIn = !!acc.session; if (signedIn && !acc.role) await acc.refreshMe?.(); isAdmin = acc.role?.role === 'admin'; } } catch {}
    const pagesClosed = sw.closed && !isAdmin, uploadsClosed = sw.uploadsClosed && !isAdmin;
    acc.page('Create', `${tabs('hub')}
      <p class="lede">What are you making today? Start with what you have: a thought, a few pictures, a link, something you made. An editor reads everything before it’s public, and it’s always credited to you.</p>
      ${signedIn ? '' : '<p class="say info">You’ll need to <a href="#signin">sign in</a> to create. Rabbit Hole is in an invite-only beta.</p>'}
      <section class="chub" aria-labelledby="h-post"><h2 id="h-post">Make a post</h2>
        <p>Your taste, your words, your work. Posts appear in For You, on the <a href="#posts">Posts page</a> and on your profile, under your name, and members can upvote them.</p>
        <ul class="pub-kinds">${POSTS.map(([k, l, media, line, eg]) => `<li><a class="pub-kindpick pk-${k}" href="#share/${k}"><small class="pk-media">${media}</small><b>${l}</b><span>${line}</span><span class="pk-eg">e.g. “${eg}”</span>${k === 'original' && uploadsClosed ? '<span class="pk-note">Opens when picture uploads are switched on.</span>' : ''}</a></li>`).join('')}</ul>
      </section>
      <section class="chub" aria-labelledby="h-page"><h2 id="h-page">Add to an aesthetic’s page</h2>
        <p>Help build the rabbit holes. It’s filed under an aesthetic, shown on that aesthetic’s page with its source, and credited to you.</p>
        ${pagesClosed ? '<p class="say info">Adding to pages isn’t open yet. The editors will open it soon.</p>' : ''}
        <ul class="pub-kinds">${PAGE.map(([k, l, line]) => `<li><a class="pub-kindpick pk-page" href="#contribute/add/${k}"><small class="pk-media">On a page</small><b>${l}</b><span>${line}</span>${k === 'upload' && uploadsClosed && !pagesClosed ? '<span class="pk-note">Picture uploads aren’t open yet: share a link instead.</span>' : ''}</a></li>`).join('')}
          <li><a class="pub-kindpick pk-page" href="#archives"><small class="pk-media">Requests</small><b>Open Archives</b><span>Answer a request for something an aesthetic’s page is missing.</span></a></li>
          <li><a class="pub-kindpick pk-page" href="#all"><small class="pk-media">Corrections</small><b>Fix a page</b><span>Spotted a mistake? Open the aesthetic and use “Suggest an edit”.</span></a></li></ul>
      </section>
      <section class="chub" aria-labelledby="h-which"><h2 id="h-which">Not sure which?</h2>
        <ul class="plainlist">
          <li><b>Your opinion, your collection or something you made:</b> make a post (Take, Edit or Original).</li>
          <li><b>One picture or link that shows what an aesthetic is:</b> add it to that aesthetic’s page.</li>
          <li><b>A picture you made</b> is an Original. <b>Pictures you found</b> make an Edit (several, your selection) or go on an aesthetic’s page (one at a time).</li>
          <li><b>A link</b> you want people to see, with your reason, is a Find. A link that documents an aesthetic goes on its page.</li>
        </ul></section>`, true);
  }

  // ---------- the form ----------
  async function form(prefill = '', edit = null, archiveId = null, kindPick = null) {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    // Answering an Open Archives request (migration 0013): its aesthetic and kind are filled in.
    const req = archiveId ? await window.RH_ARCHIVES?.request(archiveId) : null;
    if (archiveId && req?.status !== 'open') {
      return acc.page('Create', `${tabs('archives')}<p class="lede">${req ? 'That request has already been filled. Thank you for looking!' : 'That request wasn’t found. It may have been closed.'}</p><p><a class="btn" href="#archives">See open requests</a></p>`);
    }
    if (!acc.me || !acc.role) await acc.refreshMe?.();
    const isAdmin = acc.role?.role === 'admin';
    const sw = await switches(sb);
    const names = await APP().getDirectory();
    const pre = prefill ? names.find(n => slug(n) === prefill) : null;
    if (!acc.me?.username) {
      return acc.page('Create', `<p class="lede">Choose a username first, so your contributions can be credited to you.</p><p><a class="btn" href="#settings">Go to Settings</a></p>`);
    }
    if (sw.closed && !isAdmin) {
      return acc.page('Create', `${tabs('new')}<p class="lede">Adding to aesthetic pages isn’t open yet. You can still <a href="#contribute">post</a> a Take, Edit, Find or Manifesto. Soon you’ll be able to add pictures, links and knowledge to pages here, and see them credited to you once they’re reviewed.</p>`);
    }
    const v = edit || {};
    const kind = v.kind || (req && req.wants !== 'any' ? req.wants : kindPick || 'upload');
    const { data: colData } = await sb.from('collections').select('id, title').eq('owner', acc.session.user.id).order('updated_at', { ascending: false }).limit(200);
    const cols = colData || [];
    const chosen = (v.aesthetics || (req ? [req.aesthetic] : pre ? [slug(pre)] : [])).map(s => names.find(n => slug(n) === s) || s.replace(/-/g, ' '));
    acc.page(edit ? 'Change your contribution' : 'Add to an aesthetic’s page', `${edit ? '' : tabs('new')}
      ${sw.closed ? '<p class="say info">Contributions are still closed to members. As an admin you can try it out: your posts go to Studio → Review like everyone else’s.</p>' : ''}
      ${req ? `<div class="say info"><b>Answering an Open Archives request for ${esc(req.aesthetic_title)}:</b> ${esc(req.title)}${req.detail ? `<br><small>${esc(req.detail)}</small>` : ''}</div>` : ''}
      ${edit?.review_note ? `<div class="say warn"><b>The reviewer said:</b> ${esc(edit.review_note)}</div>` : ''}
      <p class="lede">Add a picture, a link or some knowledge to an aesthetic’s page. It’s checked automatically, then a person reviews it before it appears, credited to you. Want it under your own name in For You instead? <a href="#contribute">Post it</a>.</p>
      ${levelLine(acc.role?.role, sw.daily)}
      <form id="cf" class="cform" novalidate>
        <fieldset class="kinds" ${edit ? 'disabled' : ''}><legend>What are you sharing?</legend>
          ${[['upload', 'A picture', 'A picture that shows the aesthetic (found, or made by you).'], ['link', 'A link', 'A song, video, article, website, book, film or font.'], ['knowledge', 'Some knowledge', 'History, a fact or a correction, with sources.']].map(([k, t, d]) =>
            `<label class="kind"><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><b>${t}</b><small>${d}</small></label>`).join('')}
        </fieldset>
        ${sw.uploadsClosed && !isAdmin ? '<p class="muted only-upload">Picture uploads aren’t open yet.</p>' : ''}

        <div class="only-upload">
          <label class="field"><span>Picture ${edit?.file_path ? '(leave empty to keep the one you sent)' : ''}</span><input type="file" name="file" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG or WebP. It’s resized to at most 2,048 pixels, and hidden photo data (like where it was taken) is removed.</small></label>
          <div id="prev" class="cprev"></div>
          <fieldset><legend>Where is it from?</legend>
            ${[['found', 'I found it (online, in a book, anywhere)'], ['own_work', 'I made it (my own photo, drawing, design…)']].map(([k, t]) =>
              `<label class="opt"><input type="radio" name="rights_basis" value="${k}" ${k === (v.rights_basis === 'own_work' ? 'own_work' : 'found') ? 'checked' : ''}> ${t}</label>`).join('')}
          </fieldset>
          <label class="field only-own"><span>How may others use it?</span><select name="own_license">${OWN.map(l => `<option ${l === v.license ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><small id="ownhelp"></small></label>
        </div>

        <label class="field only-link only-found"><span class="lab-url">Link</span><input name="url" type="url" maxlength="1000" placeholder="https://…" value="${esc(v.url || '')}"><small class="only-link">YouTube and Spotify links play on the page. Other links open the original site. Please link to the original or an official source.</small><small class="only-found">Optional. Helps credit the person who made it. Any site is fine.</small></label>
        <label class="field"><span>Title</span><input name="title" required maxlength="200" value="${esc(v.title || '')}"></label>
        <label class="field"><span class="lab-note">Why it belongs here (optional)</span><textarea name="note" rows="4" maxlength="2000">${esc(v.note || '')}</textarea><small class="only-knowledge">At least a couple of sentences. Say what’s documented and what’s your reading.</small></label>
        <label class="field only-knowledge"><span>Sources (one link per line, up to 5)</span><textarea name="sources" rows="3" placeholder="https://…">${esc((v.sources || []).join('\n'))}</textarea></label>
        <div class="row2">
          <label class="field not-knowledge"><span class="lab-creator">Made by (optional)</span><input name="creator" maxlength="200" value="${esc(v.creator || '')}"></label>
          <label class="field"><span>Date or period (optional)</span><input name="date_label" maxlength="80" placeholder="e.g. 1972, or 1920s" value="${esc(v.date_label || '')}"></label>
        </div>
        <fieldset><legend>Which aesthetics does it belong to? (up to 5)</legend>
          <ul class="chips plain" id="chosen"></ul>
          <div class="addrow"><input id="aes" list="aeslist" placeholder="Type an aesthetic" autocomplete="off" aria-label="Add an aesthetic"><datalist id="aeslist">${names.slice(0, 3000).map(n => `<option value="${esc(n)}">`).join('')}</datalist><button type="button" class="btn quiet" id="aesadd">Add</button></div>
        </fieldset>
        <label class="field"><span>How does it relate?</span><select name="relationship">${REL.map(([k, t]) => `<option value="${k}" ${k === (v.relationship || 'personal_expression') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        ${cols.length ? `<label class="field"><span>Also add it to one of your collections (optional)</span><select name="collection_id"><option value="">No, thanks</option>${cols.map(c => `<option value="${esc(c.id)}" ${c.id === v.collection_id ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select><small>It’s added once it’s published.</small></label>` : ''}
        <label class="opt decl"><input type="checkbox" name="declaration"> <span class="only-upload">I’m not sharing anything hateful or illegal, and I’ve credited the creator if I know who it is.</span><span class="not-upload">I confirm this is accurate to the best of my knowledge, and links go to the original or an official source.</span></label>
        <div class="say" role="status" aria-live="polite"></div>
        <p><button class="btn" type="submit">${edit ? 'Send again for review' : 'Send for review'}</button></p>
      </form>`, true);

    const f = $('#cf');
    let file = null;
    const list = [...chosen];
    const drawChips = () => { $('#chosen').innerHTML = list.map((t, i) => `<li><span>${esc(t)}</span> <button type="button" class="x" data-i="${i}" aria-label="Remove ${esc(t)}">×</button></li>`).join('') || '<li class="muted">None yet.</li>'; };
    drawChips();
    const add = () => {
      const t = $('#aes').value.trim(); if (!t) return;
      const name = names.find(n => n.toLowerCase() === t.toLowerCase());
      if (!name) return sayIt(`“${t}” isn’t in the aesthetics list. Pick one of the suggestions.`, 'error');
      if (!list.includes(name) && list.length < 5) list.push(name);
      $('#aes').value = ''; drawChips(); sayIt('', '');
    };
    $('#aesadd').onclick = add;
    $('#aes').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#chosen').onclick = e => { const b = e.target.closest('.x'); if (b) { list.splice(+b.dataset.i, 1); drawChips(); } };
    const sayIt = (m, k) => { const o = f.querySelector('.say'); o.className = 'say ' + k; o.innerHTML = m; };

    // Show only the fields for this kind of contribution.
    const sync = () => {
      const k = f.kind.value, rb = f.rights_basis.value;
      f.dataset.kind = k; f.dataset.rights = rb;
      f.querySelector('.lab-url').textContent = k === 'upload' ? 'Where you found it (optional)' : 'Link';
      f.querySelector('.lab-note').textContent = k === 'knowledge' ? 'What you know' : 'Why it belongs here (optional)';
      f.querySelector('.lab-creator').textContent = k === 'upload' && rb !== 'own_work' ? 'Who made it (optional, if you know)' : 'Made by (optional)';
      $('#ownhelp').textContent = OWN_HELP[f.own_license.value] || '';
    };
    f.addEventListener('change', sync); sync();
    f.file.onchange = async () => {
      file = null; $('#prev').innerHTML = '';
      const x = f.file.files[0]; if (!x) return;
      try { file = await shrink(x); $('#prev').innerHTML = `<img src="${file.preview}" alt="Preview of your picture"><small>${file.w} × ${file.h} pixels, ${file.kb} KB</small>`; sayIt('', ''); }
      catch (e) { sayIt(esc(e.message), 'error'); f.file.value = ''; }
    };
    if (edit?.file_path) api('review-media', { id: edit.id }).then(j => { if (j.url && !file) $('#prev').innerHTML = `<img src="${esc(j.url)}" alt="The picture you sent">`; }).catch(() => {});

    f.onsubmit = async e => {
      e.preventDefault();
      if ($('#aes').value.trim()) add();
      const k = f.kind.value, rb = f.rights_basis.value;
      const body = {
        kind: k, title: f.title.value, note: f.note.value, url: f.url.value.trim(), creator: f.creator.value, date_label: f.date_label.value,
        aesthetics: list, relationship: f.relationship.value, declaration: f.declaration.checked, collection_id: f.collection_id?.value || null, archive_id: req?.id || null,
        sources: k === 'knowledge' ? f.sources.value.split('\n').map(s => s.trim()).filter(Boolean) : [],
        ...(k === 'upload' ? { rights_basis: rb, license: rb === 'own_work' ? f.own_license.value : '', file: file ? { data: file.data, type: file.type } : undefined } : {})
      };
      if (k === 'upload' && rb === 'own_work') body.url = '';
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      sayIt('Checking…', 'info');
      try {
        const j = edit ? await api('resubmit', { ...body, id: edit.id }) : await api('submit', body);
        sessionStorage.setItem('rh-contrib-flags', JSON.stringify({ id: j.id, status: j.status, flags: j.flags || [] }));
        location.hash = '#contribute/mine';
      } catch (err) {
        sayIt(`<b>Not sent yet:</b><ul>${(err.problems || [err.message]).map(p => `<li>${esc(p)}</li>`).join('')}</ul>`, 'error');
        btn.disabled = false;
      }
    };
  }

  // ---------- your contributions ----------
  async function mine() {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    const { data, error } = await sb.from('submissions').select('*').eq('user_id', acc.session.user.id).order('created_at', { ascending: false }).limit(200);
    if (error) return acc.page('Your contributions', `<p class="say error">Contributions aren’t set up yet (${esc(error.message)}).</p>`);
    let just = null; try { just = JSON.parse(sessionStorage.getItem('rh-contrib-flags')); } catch {} sessionStorage.removeItem('rh-contrib-flags');
    const live = data.filter(s => s.status !== 'withdrawn');
    acc.page('Your contributions', `${tabs('mine', live.length)}
      ${just ? `<div class="say ${just.status === 'published' ? 'ok' : 'info'}" role="status"><b>${just.status === 'published' ? 'Published.' : 'Sent for review. Thank you!'}</b> ${just.status === 'published' ? '' : 'You’ll see the decision here.'}${just.flags.length ? `<br>The automatic check noted, for the reviewer: <ul>${just.flags.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      <p class="muted">Only you (and the reviewer) can see this list. Published contributions show “Shared by @${esc(acc.me?.username || 'you')}” and appear on your profile.</p>
      <ul class="sublist">${live.map(s => {
        const [label, cls] = STATUS[s.status] || [s.status, ''];
        return `<li data-id="${esc(s.id)}"><div class="subthumb" data-pic="${s.file_path ? '1' : ''}"></div><div><b>${esc(s.title)}</b> <span class="pill ${cls}">${label}</span><br>
          <small class="muted">${{ upload: 'Picture', link: 'Link', knowledge: 'Knowledge' }[s.kind]} · ${(s.aesthetics || []).map(a => esc(a.replace(/-/g, ' '))).join(', ')} · sent ${new Date(s.created_at).toLocaleDateString()}</small>
          ${s.status === 'published' && s.discovery_id ? `<p class="impact" data-d="${esc(s.discovery_id)}" hidden></p>` : ''}
          ${s.archive_id ? '<p class="muted small">Answers an <a href="#archives">Open Archives</a> request.</p>' : ''}
          ${s.review_note ? `<p class="revnote"><b>Reviewer:</b> ${esc(s.review_note)}</p>` : ''}
          <p class="acts">${s.status === 'published' && s.discovery_id ? `<a class="btn quiet" href="#d-${esc(s.discovery_id)}">View it</a> ` : ''}${s.status === 'changes_requested' ? `<a class="btn quiet" href="#contribute/edit/${esc(s.id)}">Make changes</a> ` : ''}${['pending', 'changes_requested'].includes(s.status) ? '<button type="button" class="btn quiet wd">Withdraw</button>' : ''}${s.status === 'removed' && s.disputable ? '<button type="button" class="btn quiet dsp">Dispute this</button>' : ''}</p></div></li>`;
      }).join('') || '<li class="muted">Nothing yet. <a href="#contribute">Create something</a>.</li>'}</ul>
      ${await (window.RH_SUGGEST?.mineList(sb, acc.session.user.id) || '')}
      ${await (window.RH_CONNECTIONS?.mineList(sb, acc.session.user.id) || '')}`, true);
    window.RH_SUGGEST?.wire(mine);
    window.RH_CONNECTIONS?.wire(sb, mine);
    document.querySelectorAll('.sublist .wd').forEach(b => b.onclick = async () => {
      if (!confirm('Withdraw this contribution? It won’t be reviewed, and an uploaded picture is deleted.')) return;
      try { await api('withdraw', { id: b.closest('li').dataset.id }); mine(); } catch (e) { alert(e.message); }
    });
    // Private totals for your published posts (migration 0010): never who, only how many.
    sb.rpc('my_impact').then(({ data }) => {
      for (const r of data || []) {
        const el = document.querySelector(`.sublist .impact[data-d="${r.discovery_id}"]`); if (!el) continue;
        const bits = [[r.appreciations, 'appreciated it', 'appreciated it'], [r.new_to_me, 'person said it was new to them', 'people said it was new to them'], [r.saves, 'saved it', 'saved it']]
          .filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
        el.innerHTML = bits.length ? `<small>${bits.join(' · ')}. <span class="muted">Only you see this.</span></small>` : '<small class="muted">No reactions yet. Only you will see them when they come.</small>';
        el.hidden = false;
      }
    });
    // A copyright takedown can be disputed once (a "counter-notice").
    document.querySelectorAll('.sublist .dsp').forEach(b => b.onclick = () => {
      const li = b.closest('li'); b.remove();
      const f = document.createElement('form'); f.className = 'aform dispute';
      f.innerHTML = `<p class="muted small">If you believe this was taken down by mistake (for example, it’s your own work, you have permission, or it’s in the public domain), explain why. The founder will look again and may put it back. The person who sent the copyright notice may be told.</p>
        <label class="field"><span>Why it was a mistake</span><textarea name="statement" rows="3" maxlength="2000" required></textarea></label>
        <label class="field"><span>Your full name</span><input name="name" maxlength="200" autocomplete="name" required></label>
        <label class="opt"><input type="checkbox" name="good_faith"> <span>I believe in good faith that it was taken down by mistake.</span></label>
        <p class="say" role="status" aria-live="polite"></p><p><button type="submit" class="btn">Send dispute</button></p>`;
      li.querySelector('.acts').after(f);
      f.onsubmit = async e => {
        e.preventDefault();
        try { await api('dispute', { submission_id: li.dataset.id, statement: f.statement.value, name: f.name.value, good_faith: f.good_faith.checked }); f.outerHTML = '<p class="say ok">Dispute sent. The founder will look again.</p>'; }
        catch (err) { const o = f.querySelector('.say'); o.className = 'say error'; o.textContent = err.message; }
      };
    });
    document.querySelectorAll('.sublist li[data-id] .subthumb[data-pic="1"]').forEach(async el => {
      try { const j = await api('review-media', { id: el.closest('li').dataset.id }); if (j.url) el.innerHTML = `<img src="${esc(j.url)}" alt="">`; } catch {}
    });
  }

  async function editPage(id) {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    const { data } = await sb.from('submissions').select('*').eq('id', id).maybeSingle();
    if (!data || data.status !== 'changes_requested') return acc.page('Change your contribution', '<p class="lede">This one can’t be changed (only those sent back for changes can).</p><p><a class="btn" href="#contribute/mine">Your contributions</a></p>');
    return form('', data);
  }

  // ---------- routes and the Contribute link ----------
  const prev = window.RH_EXTRA_ROUTES;
  const mineRoute = h => h === 'contribute' || h === 'contribute/mine' || /^contribute\/add(\/(upload|link|knowledge))?$/.test(h) || /^contribute\/(edit|archive)\/[0-9a-f-]{36}$/.test(h) || /^contribute\/[a-z0-9-]{1,120}$/.test(h);
  window.RH_EXTRA_ROUTES = {
    match: h => mineRoute(h) || !!prev?.match(h),
    render: h => {
      if (!mineRoute(h)) return prev.render(h);
      if (h === 'contribute') return hub();
      if (h.startsWith('contribute/add')) return form('', null, null, h.split('/')[2] || null);
      if (h === 'contribute/mine') return mine();
      if (h.startsWith('contribute/edit/')) return editPage(h.slice(16));
      if (h.startsWith('contribute/archive/')) return form('', null, h.slice(19));
      return form(h.slice(11));
    }
  };
  ACC()?.ready?.then(cfg => { const a = $('#contribnav'); if (a && cfg?.enabled) a.hidden = false; });
  window.RH_CONTRIBUTE = { form, mine, tabs, hub };
})();
