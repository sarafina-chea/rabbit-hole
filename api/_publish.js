// Members' posts (migration 0021 + 0022): the parts that need the server.
// Called from api/rh.js:
//   POST ?action=pub-images   set a post's pictures: ones kept, ones picked from Rabbit Hole's
//                             picture search (sealed feed cards) or from the member's saved finds
//   POST ?action=pub-upload   add a picture the member made (waits in private storage)
//   POST ?action=pub-media    short-lived links to a post's pictures that are still private
//   POST ?action=pub-delete   delete a post and its private pictures
//   POST ?action=pub-review   admins: publish, ask for changes, don't accept, take down, back to draft
//
// The words of a post are written by the browser, under the database's own rules (migration
// 0021's publication_guard). Pictures are written only here, after checking where they come
// from and what licence they carry, so every picture on a post is credited and allowed.
const crypto = require('crypto');
const capture = require('./_capture.js');
const { storage, clean, PENDING, PUBLIC, OWN_LICENSES, _test: { inspectImage, stripJpegMetadata } } = require('./_contribute.js');

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IMG_HOST = /(^|\.)(wikimedia\.org|wikipedia\.org|api\.openverse\.org|artic\.edu|clevelandart\.org|metmuseum\.org|supabase\.co)$/i;
const RIGHTS_UNCLEAR = /unclear|unknown|fair use|all rights reserved/i;
const MAX_PICS = 30, DAILY_UPLOADS = 20;
const EDITABLE = ['draft', 'pending', 'changes_requested', 'rejected', 'published'];

const httpsImg = u => { try { const x = new URL(u); return x.protocol === 'https:' && IMG_HOST.test(x.hostname) ? x.href : null; } catch { return null; } };
const httpsUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };
const dim = n => Number.isInteger(n) && n >= 1 && n <= 20000 ? n : null;

async function handle(action, req, res, h) {
  const { supa, currentUser, isAdmin, base, publicKey } = h;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
  if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in again' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const db = (path, o = {}) => supa(path, { key: secret, ...o });
  const store = storage(base(), secret);
  const log = (act, id, details) => db('/rest/v1/audit_log', { method: 'POST', body: { actor: user.id, action: act, target_type: 'publication', target_id: id, details } }).catch(() => {});

  const [roleR, profR, setR] = await Promise.all([
    db('/rest/v1/user_roles?select=role,restricted,suspended&user_id=eq.' + user.id),
    db('/rest/v1/profiles?select=username&id=eq.' + user.id),
    db('/rest/v1/site_settings?select=key,value')
  ]);
  const role = roleR.data?.[0] || { role: 'member' };
  const username = profR.data?.[0]?.username || null;
  const settings = Object.fromEntries((setR.data || []).map(s => [s.key, s.value]));
  if (role.suspended) return res.status(403).json({ error: 'This account is suspended' });
  const admin = await isAdmin(req);

  const getPost = async id => {
    if (typeof id !== 'string' || !ID.test(id)) return null;
    return (await db('/rest/v1/publications?select=id,author,origin,format,status,title&id=eq.' + id)).data?.[0] || null;
  };
  const getPics = async id => (await db('/rest/v1/publication_images?select=*&publication_id=eq.' + id + '&order=position')).data || [];
  // Changing a published post's pictures sends it back for review, like changing its words.
  const backToReview = async p => {
    if (p.status !== 'published' || admin) return;
    const r = await db('/rest/v1/publications?id=eq.' + p.id, { method: 'PATCH', body: { status: 'pending' } });
    if (!r.ok) console.error('back to review', r.status, r.data?.message);
  };
  const ownPost = async () => {
    const p = await getPost(body.id);
    if (!p || (p.author !== user.id && !admin)) return { err: [404, 'Not found'] };
    if (!EDITABLE.includes(p.status)) return { err: [409, 'This post was taken down, so it can’t be changed.'] };
    if (p.author === user.id && role.restricted) return { err: [403, 'This account can’t post right now.'] };
    return { p };
  };

  // ----- pub-media: 10-minute links to pictures still waiting in private storage -----
  if (action === 'pub-media') {
    const p = await getPost(body.id);
    if (!p || (p.author !== user.id && !admin)) return res.status(404).json({ error: 'Not found' });
    const out = {};
    for (const i of await getPics(p.id)) {
      if (i.url || !i.file_path) continue;
      try { out[i.id] = await store.sign(PENDING, i.file_path, 600); } catch (e) { console.error(e.message); }
    }
    return res.json({ urls: out });
  }

  // ----- pub-delete -----
  if (action === 'pub-delete') {
    const p = await getPost(body.id);
    if (!p || (p.author !== user.id && !admin)) return res.status(404).json({ error: 'Not found' });
    const files = (await getPics(p.id)).filter(i => i.file_path).map(i => i.file_path);
    const r = await db('/rest/v1/publications?id=eq.' + p.id, { method: 'DELETE', prefer: 'return=minimal' });
    if (!r.ok) return res.status(502).json({ error: 'Couldn’t delete it. Please try again.' });
    if (files.length) await store.remove(PENDING, files);
    await log('publication.deleted', p.id, { by: admin && p.author !== user.id ? 'admin' : 'author', format: p.format });
    return res.json({ ok: true });
  }

  // ----- pub-images: the post's pictures, in order -----
  if (action === 'pub-images') {
    const { p, err } = await ownPost(); if (err) return res.status(err[0]).json({ error: err[1] });
    const list = Array.isArray(body.images) ? body.images.slice(0, MAX_PICS + 1) : null;
    if (!list) return res.status(400).json({ error: 'No pictures sent.' });
    if (list.length > MAX_PICS) return res.status(400).json({ error: `A post can hold up to ${MAX_PICS} pictures.` });
    const have = await getPics(p.id), byId = new Map(have.map(i => [i.id, i]));
    const rows = [], problems = [], seen = new Set();
    for (const [n, e] of list.entries()) {
      const alt = clean(e?.alt, 300), caption = clean(e?.caption, 600) || null, which = `Picture ${n + 1}`;
      let row = null;
      if (typeof e?.keep === 'string' && byId.has(e.keep)) {
        const k = byId.get(e.keep);
        row = { url: k.url, file_path: k.file_path, file_type: k.file_type, credit: k.credit, license: k.license, source_url: k.source_url, width: k.width, height: k.height, own_work: k.own_work, alt: alt || k.alt };
      } else if (e?.item) {
        // From Rabbit Hole's picture search: the server's seal proves the credit and licence are real.
        const it = e.item;
        if (!capture.verify(it) || it.kind !== 'image') { problems.push(`${which} can’t be used. Search again and pick it again.`); continue; }
        if (it.wiki || RIGHTS_UNCLEAR.test(it.license || '') || !it.license || !httpsUrl(it.source)) { problems.push(`${which} doesn’t have a clear open licence, so it can’t be used.`); continue; }
        const url = httpsImg(it.url);
        if (!url) { problems.push(`${which} comes from a site Rabbit Hole can’t show pictures from.`); continue; }
        row = { url, credit: clean([it.artist, it.via].filter(Boolean).join(' · '), 300) || null, license: clean(it.license, 120), source_url: httpsUrl(it.source), width: dim(it.w), height: dim(it.h),
                alt: alt || clean(String(it.title || '').replace(/^File:/, '').replace(/\.[a-z]{3,4}$/i, ''), 300) };
      } else if (typeof e?.discovery === 'string' && ID.test(e.discovery)) {
        // From the member's saved finds: only openly licensed pictures that are still published.
        const d = (await db('/rest/v1/discoveries?select=id,kind,title,creator,source_url,source_name,media_url,width,height,license,rights_status,status&id=eq.' + e.discovery)).data?.[0];
        const url = d && httpsImg(d.media_url);
        if (!d || d.status !== 'published') { problems.push(`${which} isn’t available any more.`); continue; }
        if (!['public_domain', 'open_license'].includes(d.rights_status) || !url) { problems.push(`${which} doesn’t have a clear open licence, so it can’t be used.`); continue; }
        row = { url, credit: clean([d.creator, d.source_name].filter(Boolean).join(' · '), 300) || null, license: clean(d.license, 120) || (d.rights_status === 'public_domain' ? 'Public domain' : 'Open licence'),
                source_url: httpsUrl(d.source_url), width: dim(d.width), height: dim(d.height), alt: alt || clean(d.title, 300) };
      } else { problems.push(`${which} can’t be used.`); continue; }
      if (!row.alt) { problems.push(`Describe ${which.toLowerCase()} for people who can’t see it.`); continue; }
      const key = row.file_path || row.url;
      if (seen.has(key)) continue; seen.add(key);
      // Every row carries the same fields (the database insert needs that when sending several at once).
      rows.push({ url: null, file_path: null, file_type: null, credit: null, license: null, source_url: null, width: null, height: null, own_work: false, ...row, caption, position: rows.length, publication_id: p.id });
    }
    if (problems.length) return res.status(400).json({ error: problems[0], problems });
    // Replace the set: remove what's gone (and its private file), then write the new order.
    const kept = new Set(rows.map(r => r.file_path).filter(Boolean));
    const dropped = have.filter(i => i.file_path && !kept.has(i.file_path)).map(i => i.file_path);
    const del = await db('/rest/v1/publication_images?publication_id=eq.' + p.id, { method: 'DELETE', prefer: 'return=minimal' });
    if (!del.ok) return res.status(502).json({ error: 'Couldn’t save the pictures. Please try again.' });
    if (rows.length) {
      const ins = await db('/rest/v1/publication_images', { method: 'POST', body: rows, prefer: 'return=minimal' });
      if (!ins.ok) {
        console.error('pub-images', ins.status, ins.data?.message);
        // Put the old set back so nothing is lost.
        if (have.length) await db('/rest/v1/publication_images', { method: 'POST', body: have.map(({ id, created_at, ...r }) => r), prefer: 'return=minimal' });
        return res.status(502).json({ error: 'Couldn’t save the pictures. Please try again.' });
      }
    }
    if (dropped.length) await store.remove(PENDING, dropped);
    const changed = JSON.stringify(have.map(i => [i.url, i.file_path, i.alt, i.caption])) !== JSON.stringify(rows.map(i => [i.url, i.file_path || null, i.alt, i.caption]));
    if (changed) await backToReview(p);
    return res.json({ ok: true, images: await getPics(p.id), status: changed && p.status === 'published' && !admin ? 'pending' : p.status });
  }

  // ----- pub-upload: a picture the member made -----
  if (action === 'pub-upload') {
    const { p, err } = await ownPost(); if (err) return res.status(err[0]).json({ error: err[1] });
    const fail = e => res.status(400).json({ error: e });
    const poster = admin || role.role === 'admin';
    if (!poster && settings.uploads_paused !== false) return res.status(403).json({ error: 'Picture uploads aren’t open yet. You can pick pictures from Rabbit Hole’s picture search instead.' });
    if (!user.email_confirmed_at && !user.confirmed_at) return res.status(403).json({ error: 'Please confirm your email address first.' });
    if (!username) return res.status(403).json({ error: 'Choose a username first (in Settings), so your work can be credited.' });
    if (body.own !== true) return fail('Tick the box to say you made this picture (or own it).');
    const license = OWN_LICENSES.includes(body.license) ? body.license : null;
    if (!license) return fail('Choose how others may use your picture.');
    const alt = clean(body.alt, 300);
    if (!alt) return fail('Describe the picture for people who can’t see it.');
    const have = await getPics(p.id);
    if (have.length >= MAX_PICS) return fail(`A post can hold up to ${MAX_PICS} pictures.`);
    if (!poster) {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const mine = await db(`/rest/v1/publication_images?select=id,publications!inner(author)&own_work=is.true&created_at=gte.${since}&publications.author=eq.${user.id}`);
      if ((mine.data || []).length >= DAILY_UPLOADS) return res.status(429).json({ error: `You can upload up to ${DAILY_UPLOADS} pictures a day. Try again tomorrow.` });
    }
    if (typeof body.file?.data !== 'string') return fail('Choose a picture to upload.');
    const maxMb = Math.min(4, Number(settings.max_upload_mb) || 4);
    const raw = Buffer.from(body.file.data, 'base64');
    const info = inspectImage(raw);
    if (raw.length > maxMb * 1024 * 1024) return fail(`The picture is too big (largest ${maxMb} MB).`);
    if (!info) return fail('That file isn’t a JPEG, PNG or WebP picture.');
    if (info.w < 200 || info.h < 200) return fail('The picture is too small (at least 200 × 200 pixels).');
    if (info.w > 12000 || info.h > 12000) return fail('The picture is too large in pixels (at most 12,000 on a side).');
    let buf = raw;
    if (info.type === 'image/jpeg') ({ buf } = stripJpegMetadata(raw));   // camera, date and location data out
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[info.type];
    const path = `pub/${p.id}/${crypto.randomUUID()}.${ext}`;
    try { await store.put(PENDING, path, buf, info.type); }
    catch (e) { console.error(e.message); return res.status(502).json({ error: 'Couldn’t upload the picture. Please try again.' }); }
    const row = { publication_id: p.id, position: have.length ? Math.max(...have.map(i => i.position)) + 1 : 0, file_path: path, file_type: info.type,
                  alt, caption: clean(body.caption, 600) || null, credit: '@' + username, license, own_work: true, width: info.w, height: info.h };
    const ins = await db('/rest/v1/publication_images', { method: 'POST', body: row, prefer: 'return=representation' });
    if (!ins.ok) { await store.remove(PENDING, [path]); console.error('pub-upload', ins.status, ins.data?.message); return res.status(502).json({ error: 'Couldn’t save the picture. Please try again.' }); }
    await backToReview(p);
    let preview = null; try { preview = await store.sign(PENDING, path, 600); } catch {}
    return res.json({ ok: true, image: ins.data?.[0], preview });
  }

  // ----- pub-review: admins decide -----
  if (action === 'pub-review') {
    if (!admin) return res.status(403).json({ error: 'Only the editors can do this (with two-step sign-in).' });
    const p = await getPost(body.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const decision = String(body.decision || '');
    const STATUS = { publish: 'published', changes: 'changes_requested', reject: 'rejected', remove: 'removed', draft: 'draft' };
    if (!STATUS[decision]) return res.status(400).json({ error: 'Unknown decision' });
    const note = clean(body.note, 1000);
    if (['changes', 'reject'].includes(decision) && note.length < 3) return res.status(400).json({ error: 'Write a short note for the author: it’s what they’ll see.' });
    // Publishing: move pictures the member made into public storage first.
    if (decision === 'publish') {
      for (const i of (await getPics(p.id)).filter(i => i.file_path && !i.url)) {
        try {
          const buf = await store.get(PENDING, i.file_path);
          await store.put(PUBLIC, i.file_path, buf, i.file_type || 'image/jpeg');
          const u = await db('/rest/v1/publication_images?id=eq.' + i.id, { method: 'PATCH', body: { url: store.publicUrl(PUBLIC, i.file_path), file_path: null } });
          if (!u.ok) throw Error('image row ' + u.status);
          await store.remove(PENDING, [i.file_path]);
        } catch (e) { console.error('publish picture', e.message); return res.status(502).json({ error: 'Couldn’t move a picture to public storage. Nothing was published. Please try again.' }); }
      }
    }
    const patch = { status: STATUS[decision], reviewed_by: user.id };
    if (['changes', 'reject', 'remove'].includes(decision)) patch.review_note = note || null;
    if (decision === 'publish') patch.review_note = null;
    const r = await db('/rest/v1/publications?id=eq.' + p.id, { method: 'PATCH', body: patch, prefer: 'return=minimal' });
    if (!r.ok) return res.status(400).json({ error: r.data?.message || 'Couldn’t save the decision.' });
    if (p.origin === 'member' && p.author !== user.id && decision !== 'draft') {
      const title = { publish: 'Your post is published', changes: 'Your post needs a few changes', reject: 'Your post wasn’t accepted', remove: 'Your post was taken down' }[decision];
      await db('/rest/v1/notifications', { method: 'POST', prefer: 'return=minimal', body: {
        user_id: p.author, kind: 'reviews', title, body: [p.title, note].filter(Boolean).join(' · ').slice(0, 1000) || null, link: '#p-' + p.id } }).catch(() => {});
    }
    return res.json({ ok: true, status: STATUS[decision] });
  }

  return res.status(404).json({ error: 'Unknown action' });
}

module.exports = { handle };
