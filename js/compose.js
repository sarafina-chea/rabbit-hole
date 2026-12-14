/* Rabbit Hole: sharing a post (docs/FORYOU-CREATIVE.md stage 4; migrations 0021 and 0022).
 *
 *   #share               "What do you have to share?": pick Take, Edit, Find, Original or Manifesto
 *   #share/<format>      write a new one
 *   #share/edit/<id>     change one of yours
 *   #my-posts            your posts: drafts, waiting for review, published, sent back
 *
 * The words are saved straight to the database, under its own rules (a member can only write
 * their own drafts and send them for review). Pictures go through the server
 * (api/_publish.js): ones from Rabbit Hole's picture search or your saved finds carry their
 * credit and licence with them; pictures you made wait in private storage until an editor
 * publishes the post. Nothing is public until an editor publishes it in Studio → Publications.
 */
(() => {
  'use strict';
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP, PUB = () => window.RH_PUBLICATIONS;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const OWN = ['All rights reserved (shown on Rabbit Hole with my permission)', 'CC BY 4.0', 'CC BY-SA 4.0', 'CC0 1.0'];

  // What each format asks for. "pics" is where its pictures come from.
  const KINDS = {
    take:      { label: 'Take',      line: 'An opinion, observation or argument.', pics: null,
                 body: 'What do you think?', bodyNeed: true, titleHint: 'Optional. A short line people see first.' },
    edit:      { label: 'Edit',      line: 'A collection of pictures that belong together.', pics: 'found', min: 2, upload: 'I took this picture myself (or I own it).',
                 body: 'What ties them together? (optional)', titleNeed: true, titleHint: 'e.g. Objects that look like perfume bottles' },
    find:      { label: 'Find',      line: 'Something worth seeing: an article, a video, a shop, a place.', pics: 'found', max: 1, link: true,
                 body: 'Why is it worth seeing? (optional)', titleHint: 'Optional. What is it?' },
    original:  { label: 'Original',  line: 'Something you made: a drawing, an outfit, a photo, a room.', pics: 'own', min: 1, max: 10, upload: 'I made this picture (or I own it), and it shows something I made.',
                 body: 'Tell people about it (optional)', titleHint: 'Optional. What did you make?' },
    manifesto: { label: 'Manifesto', line: 'A new idea for an aesthetic, in your words.', pics: 'found', max: 6, concept: true,
                 body: 'Describe it: what it is, what it isn’t, where you see it.', bodyNeed: true, titleHint: 'Optional. A subtitle.' }
  };
  const STATUS = { draft: ['Draft', 'muted'], pending: ['Waiting for review', 'info'], changes_requested: ['Changes requested', 'warn'], published: ['Published', 'ok'], rejected: ['Not accepted', 'error'], removed: ['Taken down', 'error'] };

  const api = (a, b) => PUB().api(a, b);
  const toast = m => window.RH_LIBRARY?.toast?.(m);

  // Pictures you made are made smaller in the browser (at most 2,048 pixels, JPEG), which also
  // drops hidden photo data such as the location.
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP picture.');
    if (file.size > 25 * 1024 * 1024) throw new Error('That file is very large. Choose one under 25 MB.');
    const bmp = await createImageBitmap(file).catch(() => { throw new Error('That picture couldn’t be read.'); });
    const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.86));
    const data = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
    return { data, preview: 'data:image/jpeg;base64,' + data };
  }

  async function ready() {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return null;
    if (!acc.me || !acc.role) await acc.refreshMe?.();
    if (!acc.me?.username) { acc.page('Create', '<p class="lede">Choose a username first, so your posts can be credited to you.</p><p><a class="btn" href="#settings">Go to Settings</a></p>'); return null; }
    if (acc.role?.restricted || acc.role?.suspended) { acc.page('Create', '<p class="lede">This account can’t post right now. Write to us if you think that’s a mistake.</p>'); return null; }
    return sb;
  }

  // ---------- #share: choose a format ----------
  async function chooser() {
    // #share is the Contribute page (js/contribute.js), where posts and page contributions sit side by side.
    if (window.RH_CONTRIBUTE?.hub) return window.RH_CONTRIBUTE.hub();
    if (!await ready()) return;
    ACC().page('What do you have to share?', `<p class="lede">Pick what kind of post it is. You can save it as a draft and come back to it. An editor looks at every post before it’s public.</p>
      <ul class="pub-kinds">${Object.entries(KINDS).map(([k, v]) => `<li><a class="pub-kindpick pk-${k}" href="#share/${k}"><b>${v.label}</b><span>${v.line}</span></a></li>`).join('')}</ul>
      <p><a href="#my-posts">Your posts</a> · <a href="#posts">Everyone’s posts</a></p>`);
  }

  // ---------- #my-posts ----------
  async function myPosts(msg) {
    const sb = await ready(); if (!sb) return;
    const me = ACC().session.user.id;
    const { data, error } = await sb.from('publications').select('id, format, title, concept, body, status, review_note, updated_at, published_at, author, publication_images(id)').eq('author', me).order('updated_at', { ascending: false }).limit(200);
    if (error) return ACC().page('Your posts', '<p class="lede">Posts aren’t switched on yet.</p>');
    await PUB().withVotes(data);
    const name = p => p.title || p.concept || PUB().excerpt(p.body, 60) || 'Untitled ' + KINDS[p.format].label;
    ACC().page('Your posts', `${window.RH_CONTRIBUTE?.tabs?.('posts') || ''}${msg ? `<p class="say ok" role="status">${esc(msg)}</p>` : '<p class="say" role="status" aria-live="polite"></p>'}
      ${data.length ? `<ul class="mylist">${data.map(p => { const [st, kind] = STATUS[p.status] || [p.status, 'muted']; return `<li data-id="${esc(p.id)}">
        <p><span class="pill">${KINDS[p.format].label}</span> <span class="pill ${kind}">${st}</span>${p.status === 'published' ? ` <span class="muted">${p._votes} ${p._votes === 1 ? 'upvote' : 'upvotes'}</span>` : ''}</p>
        <h2><a href="#p-${esc(p.id)}">${esc(name(p))}</a></h2>
        ${p.review_note && ['changes_requested', 'rejected', 'removed'].includes(p.status) ? `<p class="say warn"><b>The editors said:</b> ${esc(p.review_note)}</p>` : ''}
        <p class="row">${p.status !== 'removed' ? `<a class="btn quiet" href="#share/edit/${esc(p.id)}">Edit</a>` : ''}<a class="btn quiet" href="#p-${esc(p.id)}">View</a><button type="button" class="btn quiet danger-text" data-del>Delete</button></p></li>`; }).join('')}</ul>`
        : '<p class="muted">Nothing yet.</p>'}`);
    $('#app').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Delete this post for good? This can’t be undone.')) return;
      b.disabled = true;
      try { await api('pub-delete', { id: b.closest('[data-id]').dataset.id }); PUB().reset(); myPosts('Deleted.'); }
      catch (e) { b.disabled = false; ACC().say($('#app .acct'), e.message); }
    });
  }

  // ---------- the form ----------
  async function form(format, editId) {
    const sb = await ready(); if (!sb) return;
    const acc = ACC(), me = acc.session.user.id;
    let post = null;
    if (editId) {
      const { data } = await sb.from('publications').select('*, publication_images(*)').eq('id', editId).maybeSingle();
      if (!data || data.author !== me) return acc.page('Not found', '<p class="lede">That post isn’t yours, or it doesn’t exist.</p><p><a class="btn" href="#my-posts">Your posts</a></p>');
      if (data.status === 'removed') return acc.page('Taken down', '<p class="lede">This post was taken down, so it can’t be changed.</p>');
      post = data; format = data.format;
    }
    const K = KINDS[format]; if (!K) return chooser();
    const names = await APP().getDirectory();
    const { data: sw } = await sb.from('site_settings').select('value').eq('key', 'uploads_paused').maybeSingle();
    const uploadsOpen = sw?.value === false || acc.role?.role === 'admin';
    // The pictures, in order. Each: { keep: id } | { item } | { discovery } plus what's shown.
    const pics = (post?.publication_images || []).slice().sort((a, b) => a.position - b.position)
      .map(i => ({ keep: i.id, src: i.url, alt: i.alt, caption: i.caption || '', credit: [i.credit, i.license].filter(Boolean).join(' · '), own: i.own_work, waiting: !i.url }));
    let picsChanged = false;
    const chosen = (post?.aesthetic_titles || []).slice();
    const v = post || {};
    const link = (v.links || [])[0] || {};

    acc.page(post ? `Edit your ${K.label}` : `Share ${/^[AEIOU]/.test(K.label) ? 'an' : 'a'} ${K.label}`, `
      ${post?.review_note && ['changes_requested', 'rejected'].includes(post.status) ? `<p class="say warn"><b>The editors said:</b> ${esc(post.review_note)}</p>` : ''}
      ${post?.status === 'published' ? '<p class="say info">This post is published. If you change it, it goes back to the editors before the new version is shown.</p>' : ''}
      <p class="lede">${esc(K.line)} ${post ? '' : '<a href="#contribute">Choose a different kind</a>'}</p>
      <form id="pf" class="cform" novalidate>
        ${K.concept ? `<label class="field"><span>The idea’s name</span><input name="concept" required maxlength="120" value="${esc(v.concept || '')}" placeholder="e.g. Office Romanticism"><small>The aesthetic you’re proposing.</small></label>` : ''}
        <label class="field"><span>Title${K.titleNeed ? '' : ' (optional)'}</span><input name="title" maxlength="200" ${K.titleNeed ? 'required' : ''} value="${esc(v.title || '')}"><small>${esc(K.titleHint)}</small></label>
        ${K.link ? `<label class="field"><span>Link to what you found</span><input name="link" type="url" required maxlength="1000" placeholder="https://…" value="${esc(link.url || '')}"></label>
          <label class="field"><span>What the link is called (optional)</span><input name="linklabel" maxlength="200" value="${esc(link.label || '')}"></label>` : ''}
        <div class="field"><label for="pbody"><span>${esc(K.body)}</span></label>
          <div class="fmtbar" role="toolbar" aria-label="Text style" aria-controls="pbody">
            <button type="button" class="btn quiet" data-fmt="bold" aria-label="Bold"><b>B</b></button>
            <button type="button" class="btn quiet" data-fmt="italic" aria-label="Italic"><i>I</i></button>
            <button type="button" class="btn quiet" data-fmt="heading">Heading</button>
            <button type="button" class="btn quiet" data-fmt="quote">Quote</button>
            <button type="button" class="btn quiet" data-fmt="link">Link</button>
          </div>
          <textarea id="pbody" name="body" rows="${K.bodyNeed ? 10 : 5}" maxlength="40000" ${K.bodyNeed ? 'required' : ''}>${esc(v.body || '')}</textarea></div>

        ${K.pics ? `<fieldset class="ppics"><legend>${K.pics === 'own' ? 'Pictures of what you made' : 'Pictures'}${K.min ? ` (at least ${K.min})` : ' (optional)'}</legend>
          <ol class="ppicked" id="picked" aria-live="polite"></ol>
          ${K.pics === 'found' ? `
            <div class="psearch"><label class="field"><span>Search Rabbit Hole’s pictures</span><input id="pq" type="search" placeholder="e.g. perfume bottle, Art Deco, brutalism"></label><button type="button" class="btn" id="pqgo">Search</button></div>
            <p class="muted">Pictures from Wikipedia, Wikimedia Commons, museums and Openverse, each with its credit and licence. <button type="button" class="linkish" id="psaved">Or pick from your saved finds</button></p>
            <div id="presults" class="presults" aria-live="polite"></div>` : ''}
          ${K.upload ? (uploadsOpen ? `
            <div class="pupload">${K.pics === 'found' ? '<p class="field"><span>Or add a picture of your own</span></p>' : ''}
            <label class="field"><span>${K.pics === 'found' ? 'Your picture' : 'Add a picture'}</span><input type="file" id="upfile" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG or WebP. It’s made smaller and hidden photo data (like the location) is removed. Only you and the editors see it until the post is published.</small></label>
            <label class="field"><span>Describe it for people who can’t see it</span><input id="upalt" maxlength="300"></label>
            <label class="field"><span>How may others use it?</span><select id="uplic">${OWN.map(l => `<option>${esc(l)}</option>`).join('')}</select></label>
            <label class="opt"><input type="checkbox" id="upown"> ${esc(K.upload)}</label>
            <p><button type="button" class="btn quiet" id="upgo">Add this picture</button></p></div>`
            : K.pics === 'own' ? '<p class="muted">Picture uploads aren’t open yet, so Originals can’t be posted yet. The editors will open them soon.</p>'
            : '<p class="muted">Adding your own pictures opens soon. For now, pick from the search or your saved finds.</p>') : ''}
        </fieldset>` : ''}

        <fieldset><legend>Aesthetics it belongs to (optional, up to 5)</legend>
          <ul class="chips plain" id="chosen"></ul>
          <div class="addrow"><input id="aes" list="aeslist" placeholder="Type an aesthetic" autocomplete="off" aria-label="Add an aesthetic"><datalist id="aeslist">${names.slice(0, 3000).map(n => `<option value="${esc(n)}">`).join('')}</datalist><button type="button" class="btn quiet" id="aesadd">Add</button></div>
        </fieldset>
        <p class="say" role="status" aria-live="polite"></p>
        <div class="row">
          <button type="submit" name="go" value="review" class="btn">${post?.status === 'published' ? 'Send the changes for review' : 'Send for review'}</button>
          <button type="submit" name="go" value="draft" class="btn quiet">Save draft</button>
          ${post ? `<a class="btn quiet" href="#p-${esc(post.id)}">See it</a>` : ''}
        </div>
        <p class="muted">An editor reads every post before it’s public. You’ll get a notification when they decide.</p>
      </form>`, true);

    const f = $('#pf'), box = $('#app .acct');
    const say = (m, kind = 'error') => acc.say(box, m, kind);
    let id = post?.id || null, status = post?.status || 'draft';

    // ----- text style buttons: they add the marks the post page understands -----
    $('.fmtbar').onclick = e => {
      const b = e.target.closest('[data-fmt]'); if (!b) return;
      const ta = f.body, { selectionStart: a, selectionEnd: z, value: v } = ta, sel = v.slice(a, z), kind = b.dataset.fmt;
      let text, pickFrom, pickTo;
      if (kind === 'bold' || kind === 'italic') {
        const m = kind === 'bold' ? '**' : '*', words = sel || (kind === 'bold' ? 'bold words' : 'italic words');
        text = m + words + m; pickFrom = a + m.length; pickTo = pickFrom + words.length;
      } else if (kind === 'link') {
        const words = sel || 'words'; text = '[' + words + '](https://)';
        pickFrom = a + words.length + 3; pickTo = pickFrom + 8;                // "https://" selected, ready to paste over
      } else {
        // A heading or quotation is a whole line: start the line where the cursor is.
        const start = v.lastIndexOf('\n', a - 1) + 1, end = z > a && v[z - 1] === '\n' ? z - 1 : Math.max(z, (v.indexOf('\n', z) + 1 || v.length + 1) - 1);
        const lines = v.slice(start, end).split('\n').map(l => l.replace(/^(## |> )/, ''));
        const out = (kind === 'heading' ? lines.slice(0, 1).map(l => '## ' + (l || 'Heading')).concat(lines.slice(1)) : lines.map(l => '> ' + l)).join('\n');
        // It needs a blank line before and after it, or it stays part of the paragraph.
        const before = v.slice(0, start), after = v.slice(end);
        const pre = before && !before.endsWith('\n\n') ? '\n' : '', post = after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
        ta.setRangeText(pre + out + post, start, end, 'end');
        const caret = start + pre.length + out.length; ta.focus(); ta.setSelectionRange(caret, caret);
        ta.dispatchEvent(new Event('input', { bubbles: true })); return;
      }
      ta.setRangeText(text, a, z, 'end'); ta.focus(); ta.setSelectionRange(pickFrom, pickTo);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // ----- aesthetics -----
    const drawChips = () => { $('#chosen').innerHTML = chosen.map((t, i) => `<li>${esc(t)} <button type="button" class="x" data-i="${i}" aria-label="Remove ${esc(t)}">×</button></li>`).join(''); };
    drawChips();
    $('#chosen').onclick = e => { const b = e.target.closest('.x'); if (b) { chosen.splice(Number(b.dataset.i), 1); drawChips(); } };
    const addAes = () => {
      const t = $('#aes').value.trim(); if (!t) return;
      const n = names.find(x => x.toLowerCase() === t.toLowerCase());
      if (!n) return say(`“${t}” isn’t an aesthetic on Rabbit Hole yet. Pick one from the suggestions.`);
      if (chosen.length >= 5) return say('Up to five aesthetics.');
      if (!chosen.includes(n)) chosen.push(n);
      $('#aes').value = ''; drawChips(); say('', 'ok');
    };
    $('#aesadd').onclick = addAes;
    $('#aes').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addAes(); } };

    // ----- pictures -----
    const drawPics = () => {
      const ol = $('#picked'); if (!ol) return;
      ol.innerHTML = pics.map((p, i) => `<li>
        ${p.src ? `<img src="${esc(p.src)}" alt="" loading="lazy">` : `<span class="pnopic">${p.waiting ? 'Waiting for review' : ''}</span>`}
        <div class="pmeta"><label class="field"><span>Describe picture ${i + 1}</span><input data-alt="${i}" maxlength="300" value="${esc(p.alt)}"></label>
          <label class="field"><span>Caption (optional)</span><input data-cap="${i}" maxlength="600" value="${esc(p.caption)}"></label>
          ${p.credit ? `<p class="muted">${esc(p.credit)}</p>` : ''}
          <p class="row"><button type="button" class="btn quiet" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move picture ${i + 1} earlier">↑</button><button type="button" class="btn quiet" data-down="${i}" ${i === pics.length - 1 ? 'disabled' : ''} aria-label="Move picture ${i + 1} later">↓</button><button type="button" class="btn quiet" data-rm="${i}">Remove</button></p></div></li>`).join('');
    };
    drawPics();
    const picked = $('#picked');
    if (picked) {
      picked.oninput = e => { const t = e.target; if (t.dataset.alt) pics[t.dataset.alt].alt = t.value; if (t.dataset.cap) pics[t.dataset.cap].caption = t.value; picsChanged = true; };
      picked.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        const i = Number(b.dataset.up ?? b.dataset.down ?? b.dataset.rm);
        if (b.dataset.rm !== undefined) pics.splice(i, 1);
        else { const j = b.dataset.up !== undefined ? i - 1 : i + 1; [pics[i], pics[j]] = [pics[j], pics[i]]; }
        picsChanged = true; drawPics();
        (picked.querySelector(`[data-alt="${Math.min(i, pics.length - 1)}"]`) || f.title).focus();
      };
    }
    const full = () => K.max && pics.length >= K.max;
    const addPic = p => {
      if (full()) return say(K.max === 1 ? 'A Find can have one picture. Remove it to choose another.' : `Up to ${K.max} pictures.`);
      if (pics.length >= 30) return say('Up to 30 pictures.');
      const key = p.item ? p.item.url : p.discovery;
      if (pics.some(x => (x.item ? x.item.url : x.discovery) === key && key)) return say('That picture is already in.', 'info');
      pics.push(p); picsChanged = true; drawPics(); say(`Added. ${pics.length} ${pics.length === 1 ? 'picture' : 'pictures'}.`, 'ok');
    };
    const results = $('#presults');
    const showResults = (list, empty) => {
      results.innerHTML = list.length ? `<ul class="pgrid">${list.map((r, i) => `<li><button type="button" data-r="${i}" aria-label="Add: ${esc(r.alt)}"><img src="${esc(r.src)}" alt="" loading="lazy"><span>${esc(r.credit)}</span></button></li>`).join('')}</ul>` : `<p class="muted">${esc(empty)}</p>`;
      results.onclick = e => { const b = e.target.closest('[data-r]'); if (b) addPic({ ...list[Number(b.dataset.r)] }); };
      results.querySelectorAll('img').forEach(im => im.addEventListener('error', () => im.closest('li').remove(), { once: true }));
    };
    const search = async () => {
      const q = $('#pq').value.trim(); if (!q) return;
      results.innerHTML = '<p class="muted">Searching…</p>';
      try {
        const r = await fetch('/api/feed?topic=' + encodeURIComponent(q)); const j = await r.json();
        const list = (j.items || []).filter(it => it.kind === 'image' && it.sig && !it.wiki && it.license && !/unclear|unknown/i.test(it.license) && APP().safeUrl(it.url, APP().IMG_HOSTS))
          .map(it => ({ item: it, src: it.url, alt: APP().cleanTitle(it.title) || q, caption: '', credit: [it.artist, it.license, it.via].filter(Boolean).join(' · ') }));
        showResults(list, 'No openly licensed pictures found for that. Try other words.');
      } catch { results.innerHTML = '<p class="muted">The search didn’t work. Please try again.</p>'; }
    };
    if ($('#pqgo')) { $('#pqgo').onclick = search; $('#pq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); search(); } }; }
    if ($('#psaved')) $('#psaved').onclick = async () => {
      results.innerHTML = '<p class="muted">Loading your saved finds…</p>';
      const { data } = await sb.from('saves').select('discovery_id, discoveries(id, title, creator, media_url, license, rights_status, status)').eq('user_id', me).order('created_at', { ascending: false }).limit(300);
      const list = (data || []).map(x => x.discoveries).filter(d => d && d.status === 'published' && ['public_domain', 'open_license'].includes(d.rights_status) && APP().safeUrl(d.media_url, APP().IMG_HOSTS))
        .map(d => ({ discovery: d.id, src: d.media_url, alt: APP().cleanTitle(d.title) || 'A saved picture', caption: '', credit: [d.creator, d.license].filter(Boolean).join(' · ') }));
      showResults(list, 'None of your saved finds are openly licensed pictures yet. Save some from any rabbit hole, or use the search.');
    };

    // ----- saving -----
    const row = () => {
      const r = { title: f.title.value.trim() || null, body: f.body.value.trim() || null, aesthetics: chosen.map(slug), aesthetic_titles: chosen.slice() };
      if (K.concept) r.concept = f.concept.value.trim() || null;
      if (K.link) { const u = f.link.value.trim(); r.links = u ? [{ url: u, label: f.linklabel.value.trim() || null }] : []; }
      return r;
    };
    const check = sending => {
      const r = row();
      if (K.link && r.links.length && !/^https:\/\/[^\s]+\.[^\s]+$/.test(r.links[0].url)) return 'The link must be a full web address starting with https://';
      if (pics.some(p => !String(p.alt || '').trim())) return 'Describe every picture, for people who can’t see them.';
      if (!sending) return null;
      if (K.concept && !r.concept) return 'Give the idea a name.';
      if (K.titleNeed && !r.title) return `A${K.label === 'Edit' ? 'n' : ''} ${K.label} needs a title.`;
      if (K.bodyNeed && !r.body) return 'Write something first.';
      if (K.link && !r.links.length) return 'Add the link to what you found.';
      if (K.min && pics.length < K.min) return `Add at least ${K.min} ${K.min === 1 ? 'picture' : 'pictures'}.`;
      return null;
    };
    async function saveDraft() {
      const r = row();
      if (!id) {
        const { data, error } = await sb.from('publications').insert({ ...r, format, author: me, status: 'draft' }).select('id, status').single();
        if (error) throw new Error(friendly(error.message));
        id = data.id; status = data.status;
        history.replaceState(null, '', '#share/edit/' + id);
      } else {
        const { data, error } = await sb.from('publications').update(r).eq('id', id).select('status').single();
        if (error) throw new Error(friendly(error.message));
        status = data.status;
      }
      if (K.pics === 'found' && picsChanged) {
        const j = await api('pub-images', { id, images: pics.map(p => ({ ...(p.keep ? { keep: p.keep } : p.item ? { item: p.item } : { discovery: p.discovery }), alt: p.alt, caption: p.caption })) });
        pics.splice(0, pics.length, ...j.images.map(i => ({ keep: i.id, src: i.url, alt: i.alt, caption: i.caption || '', credit: [i.credit, i.license].filter(Boolean).join(' · '), own: i.own_work, waiting: !i.url })));
        status = j.status || status; picsChanged = false; drawPics();
      } else if (K.pics === 'own' && picsChanged) {
        // Your own pictures: only their order, descriptions and captions change here.
        const j = await api('pub-images', { id, images: pics.map(p => ({ keep: p.keep, alt: p.alt, caption: p.caption })) });
        status = j.status || status; picsChanged = false;
      }
      PUB().reset();
    }
    const friendly = m => /Only the editors can publish/.test(m) ? 'Only the editors can publish. Use “Send for review”.' : /30 a day/.test(m) ? m : /row-level security|permission/i.test(m) ? 'You can’t change this post.' : m;

    if ($('#upgo')) $('#upgo').onclick = async () => {
      const file = $('#upfile').files[0], alt = $('#upalt').value.trim();
      if (!file) return say('Choose a picture first.');
      if (!alt) return say('Describe the picture first.');
      if (!$('#upown').checked) return say('Tick the box to confirm the picture is yours.');
      if (full()) return say(`Up to ${K.max} pictures.`);
      const b = $('#upgo'); b.disabled = true; say('Uploading…', 'info');
      try {
        const sm = await shrink(file);
        if (!id || picsChanged) await saveDraft();
        const j = await api('pub-upload', { id, file: { data: sm.data }, alt, license: $('#uplic').value, own: true });
        pics.push({ keep: j.image.id, src: j.preview || sm.preview, alt, caption: '', credit: ['@' + acc.me.username, $('#uplic').value].join(' · '), own: true, waiting: true });
        drawPics(); $('#upfile').value = ''; $('#upalt').value = '';
        say('Added. Only you and the editors can see it until the post is published.', 'ok');
      } catch (e) { say(e.message); }
      b.disabled = false;
    };

    f.onsubmit = async e => {
      e.preventDefault();
      const sending = (e.submitter?.value || 'draft') === 'review';
      const problem = check(sending); if (problem) return say(problem);
      acc.busy(f, true); say('Saving…', 'info');
      try {
        await saveDraft();
        if (sending && status !== 'pending') {
          const { error } = await sb.from('publications').update({ status: 'pending' }).eq('id', id);
          if (error) throw new Error(friendly(error.message));
        }
        PUB().reset();
        acc.busy(f, false);
        if (sending) { location.hash = '#my-posts'; setTimeout(() => toast('Sent. An editor will look at it soon.'), 300); }
        else say(status === 'pending' ? 'Saved. Because it was published, the new version goes to the editors first.' : 'Draft saved. Only you can see it.', 'ok');
      } catch (x) { acc.busy(f, false); say(x.message); }
    };
  }

  const prev = window.RH_EXTRA_ROUTES;
  const mine = h => h === 'share' || h === 'my-posts' || /^share\/(take|edit|find|original|manifesto)$/.test(h) || (/^share\/edit\//.test(h) && UUID.test(h.slice(11)));
  window.RH_EXTRA_ROUTES = {
    match: h => mine(h) || !!prev?.match(h),
    render: h => !mine(h) ? prev.render(h) : h === 'share' ? chooser() : h === 'my-posts' ? myPosts() : h.startsWith('share/edit/') ? form(null, h.slice(11)) : form(h.slice(6))
  };
})();
