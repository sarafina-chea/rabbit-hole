// Contributions (Phase 5, migration 0007): sending, screening, review and publishing.
// Called from api/rh.js:
//   POST ?action=submit        a member sends a picture, a link or knowledge
//   POST ?action=resubmit      the member edits one the founder sent back for changes
//   POST ?action=withdraw      the member takes back one that isn't published
//   POST ?action=review        admins: publish, ask for changes, reject or remove (+ internal note)
//   POST ?action=review-media  a short-lived link to a picture waiting for review (owner or admin)
//
// Screening happens here, on the server, before anything is stored. Problems stop the
// submission with a plain message; "flags" don't stop it but are shown to the reviewer.
// Nothing is published without a person pressing Publish in Studio (unless the founder
// turns on auto-publishing for trusted members, and then never for uploads).
const crypto = require('crypto');
const safety = require('./_safety.js');

const REL = ['historical_origin', 'cultural_context', 'influence', 'modern_interpretation', 'personal_expression', 'adjacent_reference'];
const OWN_LICENSES = ['CC BY 4.0', 'CC BY-SA 4.0', 'CC0 1.0', 'All rights reserved (shown on Rabbit Hole with my permission)'];
const LICENSE_URL = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/', 'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/' };
const SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly|shorturl\.at|tiny\.cc|lnkd\.in)$/i;
const SOCIAL = /(^|\.)(pinterest\.[a-z.]+|pin\.it|instagram\.com|tiktok\.com|facebook\.com|fb\.com|x\.com|twitter\.com|threads\.net|tumblr\.com)$/i;
const IMAGE_HOSTS = /(^|\.)(wikimedia\.org|wikipedia\.org|metmuseum\.org|artic\.edu|clevelandart\.org)$/i;
const NEVER = /\b(nsfw|porn\w*|nude|naked|topless|swastika|hitler)\b/i;
const LIMITS = { member: null, established: 10, trusted: 25, curator: 50, admin: Infinity };   // member: site setting
const PENDING = 'contrib-pending', PUBLIC = 'contrib-public';

const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '';
const slugOf = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- links ----------
// Only plain public https addresses: no passwords in links, no private or local machines,
// no shortened links that hide where they go. (Rabbit Hole never fetches these addresses.)
function checkUrl(raw, label, problems) {
  let u;
  try { u = new URL(raw); } catch { problems.push(`${label} isn’t a web address.`); return null; }
  if (u.protocol !== 'https:') { problems.push(`${label} must start with https://`); return null; }
  if (u.username || u.password) { problems.push(`${label} can’t contain a password.`); return null; }
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h)) { problems.push(`${label} must be a public website.`); return null; }
  if (SHORTENERS.test(h)) { problems.push(`${label} is a shortened link. Please paste the full address.`); return null; }
  return u;
}

// What a link becomes on the site, and what rights it carries.
function cardForLink(u, f) {
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  let m;
  if (/^(youtube\.com|m\.youtube\.com|music\.youtube\.com)$/.test(h) && (m = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1]) && /^[\w-]{11}$/.test(m)
      || h === 'youtu.be' && (m = u.pathname.slice(1, 12)) && /^[\w-]{11}$/.test(m)) {
    return { card: { kind: 'video', provider: 'youtube', id: m, title: f.title, channel: f.creator || '', thumb: `https://i.ytimg.com/vi/${m}/hqdefault.jpg`, source: `https://www.youtube.com/watch?v=${m}` }, dkind: 'video', rights: 'embed_only' };
  }
  if (h === 'open.spotify.com' && (m = u.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(track|album|playlist|episode)\/([A-Za-z0-9]{10,30})/))) {
    return { card: { kind: 'embed', provider: 'spotify', type: m[1], id: m[2], heading: f.title, source: u.href }, dkind: { track: 'music_track', album: 'album', playlist: 'playlist', episode: 'music_track' }[m[1]], rights: 'embed_only' };
  }
  if (IMAGE_HOSTS.test(h) && /\.(jpe?g|png|webp|gif)$/i.test(u.pathname) && ['public_domain', 'open_license'].includes(f.rights_basis)) {
    return { card: { kind: 'image', url: u.href, w: 4, h: 3, title: f.title, artist: f.creator || '', license: f.license || (f.rights_basis === 'public_domain' ? 'Public domain' : 'Open license'), source: u.href }, dkind: 'image', rights: f.rights_basis, media: u.href };
  }
  return { card: { kind: 'link', title: f.title, body: f.note || '', url: u.href, site: h }, dkind: /book|isbn/i.test(u.href + f.title) ? 'book' : 'website', rights: 'link_only' };
}

// ---------- pictures ----------
// Read the real file type and size from the file itself (not from what the browser says).
function inspectImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    for (let i = 2; i < buf.length - 9;) {
      if (buf[i] !== 0xff) return null;
      const mk = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return { type: 'image/jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return null;
  }
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR') return { type: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const c = buf.toString('ascii', 12, 16);
    if (c === 'VP8 ') return { type: 'image/webp', w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (c === 'VP8L') { const b = buf.readUInt32LE(21); return { type: 'image/webp', w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
    if (c === 'VP8X') return { type: 'image/webp', w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  }
  return null;
}
// Take hidden photo data (camera, date, often the exact location) out of JPEG files.
function stripJpegMetadata(buf) {
  const parts = [buf.subarray(0, 2)]; let i = 2, removed = false;
  while (i < buf.length - 4 && buf[i] === 0xff) {
    const mk = buf[i + 1];
    if (mk === 0xda) break;                                   // the picture itself starts here
    const len = buf.readUInt16BE(i + 2);
    if (mk === 0xe1 || mk === 0xed || mk === 0xfe) removed = true;   // EXIF/XMP, IPTC, comments
    else parts.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  parts.push(buf.subarray(i));
  return { buf: removed ? Buffer.concat(parts) : buf, removed };
}

// ---------- storage (Supabase Storage, with the secret key; the browser never touches the private bucket) ----------
function storage(base, secret) {
  const h = (extra = {}) => ({ apikey: secret, ...(String(secret).startsWith('eyJ') ? { Authorization: 'Bearer ' + secret } : {}), ...extra });
  const at = p => base + '/storage/v1' + p;
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  return {
    async put(bucket, path, buf, type) {
      const r = await fetch(at(`/object/${bucket}/${enc(path)}`), { method: 'POST', headers: h({ 'Content-Type': type, 'x-upsert': 'false', 'cache-control': '31536000' }), body: buf, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw Error('storage put ' + r.status + ' ' + (await r.text()).slice(0, 200));
    },
    async get(bucket, path) {
      const r = await fetch(at(`/object/authenticated/${bucket}/${enc(path)}`), { headers: h(), signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw Error('storage get ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    },
    async sign(bucket, path, seconds) {
      const r = await fetch(at(`/object/sign/${bucket}/${enc(path)}`), { method: 'POST', headers: h({ 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: seconds }), signal: AbortSignal.timeout(8000) });
      const j = await r.json().catch(() => ({}));
      const u = j.signedURL || j.signedUrl;
      if (!r.ok || !u) throw Error('storage sign ' + r.status);
      return /^https?:/.test(u) ? u : base + '/storage/v1' + (u.startsWith('/') ? u : '/' + u);
    },
    async remove(bucket, paths) {
      await fetch(at(`/object/${bucket}`), { method: 'DELETE', headers: h({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: paths }), signal: AbortSignal.timeout(8000) }).catch(() => {});
    },
    // STORAGE_PUBLIC_URL is only for local tests (the real site uses SUPABASE_URL, always https).
    publicUrl: (bucket, path) => (process.env.STORAGE_PUBLIC_URL || base) + `/storage/v1/object/public/${bucket}/${enc(path)}`
  };
}

// ---------- screening ----------
async function screen(f, ctx, { existing } = {}) {
  const { supa, secret, user, role, settings, names } = ctx;
  const problems = [], flags = [];

  // Fields
  const kind = ['upload', 'link', 'knowledge'].includes(f.kind) ? f.kind : null;
  if (!kind) problems.push('Choose what you’re sharing: a picture, a link or some knowledge.');
  const out = {
    kind, title: clean(f.title, 200), note: clean(f.note, 2000), url: clean(f.url, 1000) || null, creator: clean(f.creator, 200) || null,
    date_label: clean(f.date_label, 80) || null, relationship: REL.includes(f.relationship) ? f.relationship : null,
    rights_basis: ['own_work', 'found', 'public_domain', 'open_license', 'link_only'].includes(f.rights_basis) ? f.rights_basis : null,
    license: clean(f.license, 120) || null, attribution: clean(f.attribution, 600) || null,
    sources: [...new Set((Array.isArray(f.sources) ? f.sources : []).map(s => clean(s, 1000)).filter(Boolean))].slice(0, 5)
  };
  if (out.title.length < 2) problems.push('Give it a title.');
  if (!out.relationship) problems.push('Say how it relates to the aesthetic.');
  if (f.declaration !== true) problems.push('Please tick the box at the bottom first.');

  // Aesthetics: real ones from the directory, never blocked ones.
  const wanted = [...new Set((Array.isArray(f.aesthetics) ? f.aesthetics : []).map(a => clean(a, 200)).filter(Boolean))].slice(0, 5);
  const bySlug = new Map(names.map(n => [slugOf(n), n]));
  out.aesthetics = [];
  for (const a of wanted) {
    const title = bySlug.get(slugOf(a)) || names.find(n => n.toLowerCase() === a.toLowerCase());
    if (!title) { problems.push(`We couldn’t find the aesthetic “${a}”. Pick one from the list.`); continue; }
    if (await safety.blockedSlug(slugOf(title))) { problems.push(`“${title}” isn’t available on Rabbit Hole.`); continue; }
    out.aesthetics.push(slugOf(title));
  }
  if (!wanted.length) problems.push('Choose at least one aesthetic it belongs to.');

  // What the text says
  const text = [out.title, out.note, out.creator, out.attribution].filter(Boolean).join('. ');
  const verdict = safety.classify(out.title, text);
  if (verdict.level === 'blocked') problems.push('This goes against Rabbit Hole’s rules (hate, extremism, glorifying violence, sexualising minors or hate movements), so it can’t be shared.');
  else if (verdict.level === 'sensitive') flags.push(`Sensitive subject (${verdict.reason}): check it needs a content note or belongs here.`);
  if (NEVER.test(text)) flags.push('Mentions nudity or hate symbols: check carefully (art history can be fine).');
  if ((out.note.match(/https?:\/\//g) || []).length > 2) flags.push('Many links in the description: possible spam.');
  if (/(\S)\1{9,}/.test(text) || (out.title.length > 12 && out.title === out.title.toUpperCase() && /[A-Z]/.test(out.title))) flags.push('Looks shouty or repetitive: possible spam.');

  // Links and sources
  const srcUrls = [];
  out.sources.forEach((s, i) => { const u = checkUrl(s, `Source ${i + 1}`, problems); if (u) srcUrls.push(u.href); });
  out.sources = srcUrls;
  let linkInfo = null, u = null;
  if (out.url) u = checkUrl(out.url, 'The link', problems);
  if (u) out.url = u.href;
  if (u && SOCIAL.test(u.hostname)) flags.push('Social media link (Pinterest, Instagram, TikTok…): shown as a link only.');

  if (kind === 'link') {
    if (!out.url) problems.push('Paste the link you want to share.');
    if (u) {
      if (!out.rights_basis) out.rights_basis = 'link_only';
      linkInfo = cardForLink(u, out);
      if (linkInfo.card.kind === 'link' && SOCIAL.test(u.hostname)) linkInfo.dkind = 'website';
    }
  }
  if (kind === 'knowledge') {
    if (out.note.length < 40) problems.push('Write at least a couple of sentences.');
    if (!out.sources.length) problems.push('Add at least one source (a web page that backs this up). History and corrections need sources.');
    out.rights_basis = 'link_only';
  }
  if (kind === 'upload') {
    // Like other sharing sites, members don't have to prove rights. Credit is welcome but optional;
    // copyright owners get a takedown route instead (still to build).
    if (!out.rights_basis || out.rights_basis === 'link_only') out.rights_basis = 'found';
    if (out.rights_basis === 'own_work') {
      if (!OWN_LICENSES.includes(out.license)) problems.push('Choose how others may use your picture.');
    } else if (out.rights_basis === 'found') out.license = null;
  }

  // Duplicates
  if (out.url && kind !== 'upload') {
    const d = await supa(`/rest/v1/discoveries?select=id&status=eq.published&source_url=eq.${encodeURIComponent(out.url)}&limit=1`, { key: secret });
    if (d.data?.length) problems.push('This is already on Rabbit Hole.');
    const s = await supa(`/rest/v1/submissions?select=id,user_id&url=eq.${encodeURIComponent(out.url)}&status=in.(pending,changes_requested,published)&limit=5`, { key: secret });
    if ((s.data || []).some(x => x.id !== existing?.id)) problems.push((s.data || []).some(x => x.user_id === user.id && x.id !== existing?.id) ? 'You already sent this one; it’s waiting for review.' : 'Someone already sent this; it’s waiting for review.');
  }

  // The picture file
  let file = null;
  if (kind === 'upload') {
    if (f.file && typeof f.file.data === 'string') {
      const maxMb = Math.min(4, Number(settings.max_upload_mb) || 4);
      const raw = Buffer.from(f.file.data, 'base64');
      const info = inspectImage(raw);
      if (raw.length > maxMb * 1024 * 1024) problems.push(`The picture is too big (largest ${maxMb} MB).`);
      else if (!info) problems.push('That file isn’t a JPEG, PNG or WebP picture.');
      else if (info.w < 200 || info.h < 200) problems.push('The picture is too small (at least 200 × 200 pixels).');
      else if (info.w > 12000 || info.h > 12000) problems.push('The picture is too large in pixels (at most 12,000 on a side).');
      else {
        let buf = raw, stripped = false;
        if (info.type === 'image/jpeg') ({ buf, removed: stripped } = stripJpegMetadata(raw));
        const hash = crypto.createHash('sha256').update(buf).digest('hex');
        const dup = await supa(`/rest/v1/submissions?select=id&file_hash=eq.${hash}&status=in.(pending,changes_requested,published)&limit=2`, { key: secret });
        if ((dup.data || []).some(x => x.id !== existing?.id)) problems.push('This exact picture was already sent.');
        file = { buf, type: info.type, w: info.w, h: info.h, hash, size: buf.length };
        if (stripped) flags.push('Hidden photo data (camera, date, location) was removed for privacy.');
      }
    } else if (!existing?.file_path) problems.push('Choose a picture to upload.');
    flags.push('Uploaded picture: look at it before publishing (there’s no automatic image scanning on the free plan).');
  }
  return { problems, flags, out, linkInfo, file };
}

// ---------- handler ----------
async function handle(action, req, res, h) {
  const { supa, currentUser, isAdmin, base, publicKey } = h;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
  if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in again' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const store = storage(base(), secret);
  const log = (act, target, details) => supa('/rest/v1/audit_log', { key: secret, method: 'POST', body: { actor: user.id, action: act, target_type: 'submission', target_id: target, details } }).catch(() => {});

  const [roleR, profR, setR] = await Promise.all([
    supa('/rest/v1/user_roles?select=role,restricted,suspended&user_id=eq.' + user.id, { key: secret }),
    supa('/rest/v1/profiles?select=username&id=eq.' + user.id, { key: secret }),
    supa('/rest/v1/site_settings?select=key,value', { key: secret })
  ]);
  const role = roleR.data?.[0] || { role: 'member' };
  const username = profR.data?.[0]?.username || null;
  const settings = Object.fromEntries((setR.data || []).map(s => [s.key, s.value]));
  if (role.suspended) return res.status(403).json({ error: 'This account is suspended' });
  const admin = await isAdmin(req);

  const getSub = async id => {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return null;
    const r = await supa('/rest/v1/submissions?select=*&id=eq.' + id, { key: secret });
    return r.data?.[0] || null;
  };

  // ----- review-media: a 10-minute link to a picture waiting for review -----
  if (action === 'review-media') {
    const s = await getSub(body.id);
    if (!s || (s.user_id !== user.id && !admin)) return res.status(404).json({ error: 'Not found' });
    if (!s.file_path) return res.status(404).json({ error: 'No picture' });
    if (s.status === 'published') return res.json({ url: s.card?.url || null });
    try { return res.json({ url: await store.sign(PENDING, s.file_path, 600) }); }
    catch (e) { console.error(e.message); return res.status(502).json({ error: 'Couldn’t load the picture' }); }
  }

  // ----- withdraw -----
  if (action === 'withdraw') {
    const s = await getSub(body.id);
    if (!s || s.user_id !== user.id) return res.status(404).json({ error: 'Not found' });
    if (!['pending', 'changes_requested'].includes(s.status)) return res.status(409).json({ error: 'Only submissions that aren’t published can be withdrawn.' });
    if (s.file_path) await store.remove(PENDING, [s.file_path]);
    await supa('/rest/v1/submissions?id=eq.' + s.id, { key: secret, method: 'PATCH', body: { status: 'withdrawn', file_path: null } });
    return res.json({ ok: true });
  }

  // ----- submit / resubmit -----
  if (action === 'submit' || action === 'resubmit') {
    let existing = null;
    if (action === 'resubmit') {
      existing = await getSub(body.id);
      if (!existing || existing.user_id !== user.id) return res.status(404).json({ error: 'Not found' });
      if (existing.status !== 'changes_requested') return res.status(409).json({ error: 'Only submissions sent back for changes can be edited.' });
      body.kind = existing.kind;
    }
    const fail = (status, error, problems) => res.status(status).json({ error, problems: problems || [error] });
    if (role.restricted) return fail(403, 'Your account can’t contribute right now. Contact the founder if you think this is a mistake.');
    if (!user.email_confirmed_at && !user.confirmed_at) return fail(403, 'Please confirm your email address first.');
    if (!username) return fail(403, 'Choose a username first (in Settings), so your contributions can be credited.');
    // Posting isn't a privileged action: the admin role may post while contributions are closed,
    // even without two-step sign-in. Reviewing still needs it.
    const poster = admin || role.role === 'admin';
    if (!poster && settings.submissions_paused !== false) return fail(403, 'Contributions aren’t open yet. The founder will open them soon.');
    if (!poster && body.kind === 'upload' && settings.uploads_paused !== false) return fail(403, 'Picture uploads aren’t open yet. You can share a link or some knowledge instead.');
    if (!existing) {
      const limit = role.role === 'member' || !LIMITS[role.role] ? Number(settings.daily_submissions_new) || 3 : LIMITS[role.role];
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const c = await supa(`/rest/v1/submissions?select=id&user_id=eq.${user.id}&created_at=gte.${since}`, { key: secret });
      if (!poster && (c.data || []).length >= limit) return fail(429, `You can send ${limit} contribution${limit > 1 ? 's' : ''} a day for now. Try again tomorrow.`);
    }

    let names = [];
    try { names = await require('./cards.js')._test.directory(); } catch { return fail(502, 'Couldn’t check the aesthetics list. Please try again.'); }
    const sc = await screen(body, { supa, secret, user, role, settings, names }, { existing });
    if (sc.problems.length) {
      if (sc.problems.some(p => /against Rabbit Hole’s rules/.test(p))) await log('submission.refused', user.id, { reason: 'rules' });
      return fail(400, sc.problems[0], sc.problems);
    }
    const o = sc.out;
    // Optionally, one of the member's own collections to add it to once it's published.
    let collectionId = null;
    if (typeof body.collection_id === 'string' && /^[0-9a-f-]{36}$/.test(body.collection_id)) {
      const c = await supa(`/rest/v1/collections?select=id&id=eq.${body.collection_id}&owner=eq.${user.id}`, { key: secret });
      if (!c.data?.length) return fail(400, 'That collection wasn’t found.');
      collectionId = body.collection_id;
    }
    // Optionally, the Open Archives request it answers (migration 0013). It must be open, and the
    // contribution must belong to that request's aesthetic. Kept as it was when changes are sent again.
    let archiveId = null;
    if (!existing && typeof body.archive_id === 'string' && body.archive_id) {
      if (!/^[0-9a-f-]{36}$/.test(body.archive_id)) return fail(400, 'That Open Archives request wasn’t found.');
      const r = await supa(`/rest/v1/open_archive_requests?select=id,aesthetic,aesthetic_title,status&id=eq.${body.archive_id}`, { key: secret });
      const req = r.data?.[0];
      if (!req) return fail(400, 'That Open Archives request wasn’t found.');
      if (req.status !== 'open') return fail(400, 'That Open Archives request has already been closed or filled.');
      if (!o.aesthetics.includes(req.aesthetic)) return fail(400, `Keep ${req.aesthetic_title} in the aesthetics: that’s the one this request is for.`);
      archiveId = req.id;
    }
    const id = existing?.id || crypto.randomUUID();
    let filePath = existing?.file_path || null, fileMeta = {};
    if (sc.file) {
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[sc.file.type];
      const newPath = `${user.id}/${id}-${Date.now().toString(36)}.${ext}`;
      try { await store.put(PENDING, newPath, sc.file.buf, sc.file.type); }
      catch (e) { console.error(e.message); return fail(502, 'Couldn’t store the picture. Please try again.'); }
      if (filePath) await store.remove(PENDING, [filePath]);
      filePath = newPath;
      fileMeta = { file_type: sc.file.type, file_size: sc.file.size, file_hash: sc.file.hash, width: sc.file.w, height: sc.file.h };
    }
    const row = {
      kind: o.kind, title: o.title, note: o.note || null, url: o.url, creator: o.creator, date_label: o.date_label,
      aesthetics: o.aesthetics, relationship: o.relationship, rights_basis: o.rights_basis, license: o.license, attribution: o.attribution,
      sources: o.sources, file_path: filePath, ...fileMeta, ...(collectionId || !existing ? { collection_id: collectionId } : {}),
      card: sc.linkInfo ? { ...sc.linkInfo.card, _dkind: sc.linkInfo.dkind, _rights: sc.linkInfo.rights, _media: sc.linkInfo.media || null } : {},
      screening: { checked_at: new Date().toISOString(), flags: sc.flags, passed: true }, status: 'pending'
    };
    const w = existing
      ? await supa('/rest/v1/submissions?id=eq.' + id, { key: secret, method: 'PATCH', body: { ...row, review_note: null } })
      : await supa('/rest/v1/submissions', { key: secret, method: 'POST', body: { id, user_id: user.id, ...row, ...(archiveId ? { archive_id: archiveId } : {}) } });
    if (!w.ok) { console.error('submission write', w.status, w.data?.message); if (sc.file) await store.remove(PENDING, [filePath]); return fail(502, 'Couldn’t send it. Please try again.'); }
    if (!existing) await log('submission.sent', id, { kind: o.kind });

    // Trusted members' links and knowledge may publish straight away, if the founder allows it.
    const auto = settings.auto_publish_paused === false && ['trusted', 'curator'].includes(role.role) && !sc.flags.length && o.kind !== 'upload';
    if (auto) {
      const p = await publish(await getSub(id), { supa, secret, store, reviewer: null, username: await nameOf(supa, secret, user.id) });
      if (!p.error) return res.json({ id, status: 'published', flags: sc.flags });
    }
    return res.json({ id, status: 'pending', flags: sc.flags });
  }

  // ----- review (admins) -----
  if (action === 'review') {
    if (!admin) return res.status(403).json({ error: 'Only administrators (signed in with two-step sign-in) can review.' });
    const s = await getSub(body.id);
    if (!s) return res.status(404).json({ error: 'Not found' });
    const message = clean(body.message, 1000), note = clean(body.note, 2000);
    if (note) await supa('/rest/v1/submission_notes', { key: secret, method: 'POST', body: { submission_id: s.id, author: user.id, note } });
    const decision = String(body.decision || '');
    const patch = extra => supa('/rest/v1/submissions?id=eq.' + s.id, { key: secret, method: 'PATCH', body: { reviewed_by: user.id, reviewed_at: new Date().toISOString(), ...extra } });
    if (decision === 'note') return res.json({ ok: true });
    if (decision === 'publish') {
      if (!['pending', 'changes_requested'].includes(s.status)) return res.status(409).json({ error: 'Only waiting submissions can be published.' });
      const p = await publish(s, { supa, secret, store, reviewer: user.id, username: await nameOf(supa, secret, s.user_id), message });
      if (p.error) return res.status(502).json({ error: p.error });
      return res.json({ ok: true, discovery_id: p.discovery_id });
    }
    if (decision === 'changes' || decision === 'reject') {
      if (!['pending', 'changes_requested'].includes(s.status)) return res.status(409).json({ error: 'This one isn’t waiting for review.' });
      if (message.length < 5) return res.status(400).json({ error: 'Write a short message for the contributor, so they know why.' });
      if (decision === 'reject' && s.file_path) await store.remove(PENDING, [s.file_path]);
      await patch({ status: decision === 'reject' ? 'rejected' : 'changes_requested', review_note: message, ...(decision === 'reject' ? { file_path: null } : {}) });
      return res.json({ ok: true });
    }
    if (decision === 'remove') {
      if (s.status !== 'published') return res.status(409).json({ error: 'Only published contributions can be removed.' });
      if (s.discovery_id) await supa('/rest/v1/discoveries?id=eq.' + s.discovery_id, { key: secret, method: 'PATCH', body: { status: 'removed' } });
      await patch({ status: 'removed', review_note: message || null });
      await refreshTrust(supa, secret, s.user_id);
      return res.json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown decision' });
  }
  return res.status(404).json({ error: 'Unknown action' });
}

// Trust levels (migration 0011): the database works out the member's level from their record.
async function refreshTrust(supa, secret, userId) {
  const r = await supa('/rest/v1/rpc/refresh_trust', { key: secret, method: 'POST', body: { target: userId } });
  if (!r.ok && r.status !== 404) console.error('refresh_trust', r.status, r.data?.message);
}

async function nameOf(supa, secret, id) {
  const r = await supa('/rest/v1/profiles?select=username&id=eq.' + id, { key: secret });
  return r.data?.[0]?.username || null;
}

// Turn an approved submission into a discovery, linked to its aesthetics and credited to its contributor.
async function publish(s, { supa, secret, store, reviewer, username, message }) {
  const by = username ? { by: username } : {};
  let card, dkind, rights, media = null, license = s.license, licenseUrl = null, filePath = s.file_path;
  if (s.kind === 'upload') {
    if (!s.file_path) return { error: 'The picture is missing.' };
    const pub = s.file_path;
    try {
      const buf = await store.get(PENDING, s.file_path);
      await store.put(PUBLIC, pub, buf, s.file_type);
    } catch (e) { console.error(e.message); return { error: 'Couldn’t move the picture to public storage.' }; }
    media = store.publicUrl(PUBLIC, pub);
    rights = s.rights_basis === 'found' ? 'unknown' : s.rights_basis === 'own_work' ? (/All rights reserved/.test(s.license || '') ? 'contributor_permission' : s.license === 'CC0 1.0' ? 'public_domain' : 'open_license') : s.rights_basis;
    licenseUrl = LICENSE_URL[s.license] || null;
    if (s.rights_basis === 'public_domain' && !license) license = 'Public domain';
    card = { kind: 'image', url: media, w: s.width, h: s.height, title: s.title, artist: s.creator || (s.rights_basis === 'own_work' ? username : ''), license: license || '', ...(s.url ? { source: s.url } : {}) };
    dkind = s.rights_basis === 'own_work' ? 'original_work' : 'image';
    store.remove(PENDING, [s.file_path]);
  } else if (s.kind === 'knowledge') {
    card = { kind: 'knowledge', heading: s.title, body: s.note, sources: s.sources };
    dkind = 'historical_fact'; rights = 'link_only';
  } else {
    const { _dkind, _rights, _media, ...c } = s.card || {};
    card = c; dkind = _dkind || 'website'; rights = _rights || 'link_only'; media = _media || null;
  }
  card = { ...card, ...by };
  const disc = {
    kind: dkind, title: s.title, note: s.note, creator: s.creator || (s.rights_basis === 'own_work' ? username : null),
    source_url: s.url || s.sources?.[0] || null, source_name: username ? ('Shared by @' + username).slice(0, 120) : 'Shared by a member',
    media_url: media, width: s.width || null, height: s.height || null, date_label: s.date_label, license, license_url: licenseUrl,
    attribution: s.attribution, rights_status: rights, verification: 'source_declared', origin: 'community', status: 'published',
    fingerprint: 'sub:' + s.id, discovered_by: s.user_id, captured_from: 'submission', data: card
  };
  const ins = await supa('/rest/v1/discoveries?on_conflict=fingerprint', { key: secret, method: 'POST', body: disc, prefer: 'resolution=merge-duplicates,return=representation' });
  const d = ins.data?.[0];
  if (!ins.ok || !d) { console.error('publish', ins.status, ins.data?.message); return { error: 'Couldn’t publish it. Please try again.' }; }
  await supa('/rest/v1/discovery_aesthetics?on_conflict=discovery_id,aesthetic', { key: secret, method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
    body: s.aesthetics.map(a => ({ discovery_id: d.id, aesthetic: a, relationship: s.relationship, linked_by: s.user_id })) });
  await supa('/rest/v1/submissions?id=eq.' + s.id, { key: secret, method: 'PATCH',
    body: { status: 'published', discovery_id: d.id, reviewed_by: reviewer, reviewed_at: new Date().toISOString(), review_note: message || null, file_path: filePath, card } });
  // Added to the collection the member chose when sending it (if it's still theirs).
  if (s.collection_id) {
    const c = await supa(`/rest/v1/collections?select=id&id=eq.${s.collection_id}&owner=eq.${s.user_id}`, { key: secret });
    if (c.data?.length) await supa('/rest/v1/collection_items?on_conflict=collection_id,discovery_id', { key: secret, method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
      body: { collection_id: s.collection_id, discovery_id: d.id, position: Math.floor(Date.now() / 1000) } });
  }
  await refreshTrust(supa, secret, s.user_id);
  return { discovery_id: d.id };
}

module.exports = { handle, storage, clean, refreshTrust, checkUrl, slugOf, LIMITS, PENDING, PUBLIC, OWN_LICENSES, _test: { inspectImage, stripJpegMetadata, checkUrl, cardForLink } };
