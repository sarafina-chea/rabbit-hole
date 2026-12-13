// Reports and copyright takedowns (Phase 5, migration 0009). Called from api/rh.js:
//   POST ?action=report     a signed-in member reports something (hate, spam, wrong information…)
//   POST ?action=copyright  anyone (no account needed) sends a copyright notice: "this is my work"
//   POST ?action=dispute    a contributor disputes a copyright takedown of their post, once
//   POST ?action=resolve    admins: take it down, keep it, or put it back
//
// Members can also report members' own public things: a shared trail, a public collection or a
// public profile (migration 0017). Taking one of those down makes it private and locks it until
// the founder puts it back; the owner gets a notification (from the database).
//
// Otherwise what's reported is a stored discovery. A live feed card is stored first (it must
// carry the server's seal, so nobody can report made-up cards). Taking something down sets
// the discovery's status to "removed", which hides it everywhere at once (migration 0003);
// a contributed picture also leaves the public storage bucket.
const crypto = require('crypto');
const { storage, clean, refreshTrust, PENDING, PUBLIC } = require('./_contribute.js');

const MEMBER_REASONS = ['hate', 'harassment', 'sexual', 'violence', 'self_harm', 'spam', 'misinformation', 'wrong_aesthetic', 'other'];
const REASON_TEXT = { copyright: 'a copyright notice from its owner', hate: 'hate or extremism', harassment: 'harassment', sexual: 'sexual content', violence: 'violence or gore', self_harm: 'self-harm', spam: 'spam', misinformation: 'wrong information', wrong_aesthetic: 'being in the wrong aesthetic', other: 'a report' };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@<>()",;:]{1,64}@[a-z0-9.-]{1,250}\.[a-z]{2,24}$/i;
const HIDE_AFTER = 3;          // different members reporting the same thing hides it until reviewed
const MEMBER_DAILY = 20, NOTICE_DAILY = 5;

async function handle(action, req, res, h) {
  const { supa, currentUser, isAdmin, base, publicKey, storeDiscovery, capture } = h;
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
  const body = (req.body && typeof req.body === 'object') ? req.body : (() => { try { return JSON.parse(req.body || '{}'); } catch { return {}; } })();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const db = (path, o = {}) => supa(path, { key: secret, ...o });

  // The thing reported: a stored discovery, or a sealed live card to store first.
  async function target() {
    if (typeof body.discovery_id === 'string' && ID.test(body.discovery_id)) {
      const r = await db('/rest/v1/discoveries?select=id,status,origin,discovered_by,fingerprint&id=eq.' + body.discovery_id);
      return r.data?.[0] || null;
    }
    if (body.item && capture.verify(body.item)) {
      const st = await storeDiscovery(body.item, secret);
      if (st.error) return null;
      const r = await db('/rest/v1/discoveries?select=id,status,origin,discovered_by,fingerprint&id=eq.' + st.d.id);
      return r.data?.[0] || null;
    }
    return null;
  }
  // A member's own public thing: which one, and who owns it.
  const MEMBER_THINGS = {
    trail: { col: 'trail_id', table: 'trails', sel: 'id,owner,is_public,taken_down_at', owner: t => t.owner, label: 'trail' },
    collection: { col: 'collection_id', table: 'collections', sel: 'id,owner,is_public,taken_down_at', owner: t => t.owner, label: 'collection' },
    profile: { col: 'profile_id', table: 'profiles', sel: 'id,username,is_public,taken_down_at', owner: t => t.id, label: 'profile' },
    // A post (migration 0022): "taken down" is its status "removed".
    publication: { col: 'publication_id', table: 'publications', sel: 'id,author,status,preview_only', owner: t => t.author, label: 'post' }
  };
  const subjectOf = () => Object.keys(MEMBER_THINGS).find(k => typeof body[MEMBER_THINGS[k].col] === 'string' && ID.test(body[MEMBER_THINGS[k].col]));
  async function memberThing(kind, id) {
    const m = MEMBER_THINGS[kind];
    const t = (await db(`/rest/v1/${m.table}?select=${m.sel}&id=eq.${id}`)).data?.[0] || null;
    if (t && kind === 'publication') { t.is_public = t.status === 'published' && !t.preview_only; t.taken_down_at = t.status === 'removed' ? true : null; }
    return t;
  }
  const lockThing = (kind, id, down) => kind === 'publication'
    ? db(`/rest/v1/publications?id=eq.${id}`, { method: 'PATCH', body: { status: down ? 'removed' : 'published' } })
    : db(`/rest/v1/${MEMBER_THINGS[kind].table}?id=eq.${id}`, { method: 'PATCH',
      body: down ? { taken_down_at: new Date().toISOString(), is_public: false } : { taken_down_at: null, is_public: true } });

  const hole = typeof body.hole === 'string' && /^[a-z0-9-]{1,120}$/.test(body.hole) ? body.hole : null;

  // ----- a member's report -----
  if (action === 'report') {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to report something.' });
    const role = (await db('/rest/v1/user_roles?select=suspended&user_id=eq.' + user.id)).data?.[0];
    if (role?.suspended) return res.status(403).json({ error: 'This account is suspended' });
    const reason = MEMBER_REASONS.includes(body.reason) ? body.reason : null;
    if (!reason) return res.status(400).json({ error: 'Choose what’s wrong with it.' });
    const details = clean(body.details, 2000);
    if (['other', 'misinformation'].includes(reason) && details.length < 5) return res.status(400).json({ error: 'Please say a little about what’s wrong.' });
    const today = await db(`/rest/v1/reports?select=id&reporter_id=eq.${user.id}&created_at=gte.${since}`);
    if ((today.data || []).length >= MEMBER_DAILY) return res.status(429).json({ error: 'You’ve sent a lot of reports today. Please try again tomorrow.' });
    const kind = subjectOf();
    if (kind) {
      const m = MEMBER_THINGS[kind], id = body[m.col];
      const t = await memberThing(kind, id);
      if (!t || (!t.is_public && !t.taken_down_at) || (kind === 'profile' && !t.username)) return res.status(400).json({ error: 'This can’t be reported. Reload the page and try again.' });
      if (m.owner(t) === user.id) return res.status(400).json({ error: `You can’t report your own ${m.label}.` });
      if (t.taken_down_at) return res.json({ ok: true, already: 'removed' });
      if (['wrong_aesthetic'].includes(reason)) return res.status(400).json({ error: 'Choose what’s wrong with it.' });
      const mine = await db(`/rest/v1/reports?select=id&${m.col}=eq.${id}&reporter_id=eq.${user.id}&status=eq.open`);
      if ((mine.data || []).length) return res.status(409).json({ error: 'You’ve already reported this. Thank you, it’s waiting for review.' });
      const ins = await db('/rest/v1/reports', { method: 'POST', prefer: 'return=minimal', body: { kind: 'report', subject: kind, [m.col]: id, reason, details: details || null, reporter_id: user.id, target_user: m.owner(t) } });
      if (!ins.ok) { console.error('report', ins.status, ins.data?.message); return res.status(502).json({ error: 'Couldn’t send the report. Please try again.' }); }
      const open = await db(`/rest/v1/reports?select=reporter_id&${m.col}=eq.${id}&status=eq.open`);
      let hidden = false;
      if (new Set((open.data || []).map(r => r.reporter_id).filter(Boolean)).size >= HIDE_AFTER) { await lockThing(kind, id, true); hidden = true; }
      return res.json({ ok: true, hidden });
    }
    const d = await target();
    if (!d) return res.status(400).json({ error: 'This can’t be reported. Reload the page and try again.' });
    if (d.status === 'removed') return res.json({ ok: true, already: 'removed' });
    const mine = await db(`/rest/v1/reports?select=id&discovery_id=eq.${d.id}&reporter_id=eq.${user.id}&status=eq.open`);
    if ((mine.data || []).length) return res.status(409).json({ error: 'You’ve already reported this. Thank you, it’s waiting for review.' });
    const ins = await db('/rest/v1/reports', { method: 'POST', prefer: 'return=minimal', body: { kind: 'report', reason, details: details || null, discovery_id: d.id, hole, reporter_id: user.id, target_user: d.origin === 'community' ? d.discovered_by : null } });
    if (!ins.ok) { console.error('report', ins.status, ins.data?.message); return res.status(502).json({ error: 'Couldn’t send the report. Please try again.' }); }
    // Several different people reporting it: hide it until the founder decides.
    let hidden = false;
    if (d.status === 'published') {
      const open = await db(`/rest/v1/reports?select=reporter_id&discovery_id=eq.${d.id}&kind=eq.report&status=eq.open`);
      if (new Set((open.data || []).map(r => r.reporter_id).filter(Boolean)).size >= HIDE_AFTER) {
        await db('/rest/v1/discoveries?id=eq.' + d.id, { method: 'PATCH', body: { status: 'quarantined' } });
        hidden = true;
      }
    }
    return res.json({ ok: true, hidden });
  }

  // ----- a copyright notice (anyone) -----
  if (action === 'copyright') {
    const f = {
      name: clean(body.name, 200), email: clean(body.email, 320), work: clean(body.work, 2000),
      original: clean(body.original_url, 1000), signature: clean(body.signature, 200)
    };
    const problems = [];
    if (f.name.length < 2) problems.push('Give your full name.');
    if (!EMAIL.test(f.email)) problems.push('Give an email address we can reach you at.');
    if (f.work.length < 10) problems.push('Describe your work, and how this copies it.');
    if (f.original && !/^https?:\/\/\S+$/i.test(f.original)) problems.push('The link to your original should start with https://');
    if (body.good_faith !== true) problems.push('Tick the box saying you believe in good faith the use isn’t authorised.');
    if (body.accurate !== true) problems.push('Tick the box saying the notice is accurate and you’re the owner or allowed to act for them.');
    if (f.signature.length < 2) problems.push('Type your full name as your signature.');
    if (problems.length) return res.status(400).json({ error: problems[0], problems });
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
    const ipHash = crypto.createHmac('sha256', secret).update('rh-notice:' + ip).digest('hex');
    const today = await db(`/rest/v1/reports?select=id&kind=eq.copyright&ip_hash=eq.${ipHash}&created_at=gte.${since}`);
    if ((today.data || []).length >= NOTICE_DAILY) return res.status(429).json({ error: 'Too many notices from here today. Please try again tomorrow, or write to us.' });
    const d = await target();
    if (!d) return res.status(400).json({ error: 'We couldn’t tell which item you mean. Open it on Rabbit Hole and use “Report” on it.' });
    const user = await currentUser(req).catch(() => null);
    const ins = await db('/rest/v1/reports', { method: 'POST', prefer: 'return=minimal', body: {
      kind: 'copyright', reason: 'copyright', details: f.work, discovery_id: d.id, hole, reporter_id: user?.id || null,
      target_user: d.origin === 'community' ? d.discovered_by : null,
      claimant_name: f.name, claimant_email: f.email, original_url: f.original || null, signature: f.signature, ip_hash: ipHash } });
    if (!ins.ok) { console.error('copyright', ins.status, ins.data?.message); return res.status(502).json({ error: 'Couldn’t send the notice. Please try again.' }); }
    return res.json({ ok: true });
  }

  // ----- a contributor disputes a copyright takedown -----
  if (action === 'dispute') {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    const id = typeof body.submission_id === 'string' && ID.test(body.submission_id) ? body.submission_id : null;
    const s = id && (await db('/rest/v1/submissions?select=id,user_id,status,disputable,discovery_id&id=eq.' + id)).data?.[0];
    if (!s || s.user_id !== user.id) return res.status(404).json({ error: 'Not found' });
    if (!s.disputable || s.status !== 'removed') return res.status(409).json({ error: 'This one can’t be disputed.' });
    const statement = clean(body.statement, 2000), name = clean(body.name, 200);
    if (statement.length < 20) return res.status(400).json({ error: 'Explain why you believe it was taken down by mistake (for example: it’s your own work, or you have permission).' });
    if (name.length < 2) return res.status(400).json({ error: 'Type your full name.' });
    if (body.good_faith !== true) return res.status(400).json({ error: 'Tick the box to confirm you believe in good faith it was a mistake.' });
    const rep = (await db(`/rest/v1/reports?select=id&discovery_id=eq.${s.discovery_id}&kind=eq.copyright&status=eq.removed&order=resolved_at.desc&limit=1`)).data?.[0];
    if (!rep) return res.status(409).json({ error: 'This one can’t be disputed.' });
    await db('/rest/v1/reports?id=eq.' + rep.id, { method: 'PATCH', body: { status: 'disputed', counter_statement: statement, counter_name: name, counter_at: new Date().toISOString() } });
    await db('/rest/v1/submissions?id=eq.' + s.id, { method: 'PATCH', body: { disputable: false } });
    return res.json({ ok: true });
  }

  // ----- the founder decides -----
  if (action === 'resolve') {
    const user = await currentUser(req);
    if (!user || !(await isAdmin(req))) return res.status(403).json({ error: 'Only administrators (signed in with two-step sign-in) can do this.' });
    const id = typeof body.id === 'string' && ID.test(body.id) ? body.id : null;
    const rep = id && (await db('/rest/v1/reports?select=*&id=eq.' + id)).data?.[0];
    if (!rep) return res.status(404).json({ error: 'Not found' });
    const decision = String(body.decision || ''), note = clean(body.note, 1000) || null, message = clean(body.message, 1000);
    if (rep.subject && rep.subject !== 'discovery') {
      const m = MEMBER_THINGS[rep.subject], id = rep[m.col];
      const t = await memberThing(rep.subject, id);
      if (!t) return res.status(404).json({ error: 'The reported item no longer exists.' });
      const closeAll = (status, filter) => db(`/rest/v1/reports?${m.col}=eq.${id}&status=in.(${filter})`, { method: 'PATCH', body: { status, decision_note: note, resolved_by: user.id, resolved_at: new Date().toISOString() } });
      if (decision === 'remove') {
        if (rep.status !== 'open') return res.status(409).json({ error: 'This report was already decided.' });
        if (!t.taken_down_at) await lockThing(rep.subject, id, true);
        await closeAll('removed', 'open');
        return res.json({ ok: true });
      }
      if (decision === 'keep') {
        if (rep.status !== 'open') return res.status(409).json({ error: 'This report was already decided.' });
        await closeAll('kept', 'open');
        if (t.taken_down_at) await lockThing(rep.subject, id, false);
        return res.json({ ok: true });
      }
      if (decision === 'restore') {
        if (rep.status !== 'removed') return res.status(409).json({ error: 'Only taken-down items can be put back.' });
        await lockThing(rep.subject, id, false);
        await closeAll('restored', 'removed');
        return res.json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown decision' });
    }
    const d = (await db('/rest/v1/discoveries?select=id,status,origin,discovered_by,fingerprint&id=eq.' + rep.discovery_id)).data?.[0];
    if (!d) return res.status(404).json({ error: 'The reported item no longer exists.' });
    const sub = /^sub:/.test(d.fingerprint || '') ? (await db('/rest/v1/submissions?select=id,user_id,status,file_path,file_type,kind&discovery_id=eq.' + d.id)).data?.[0] : null;
    const store = storage(base(), secret);
    const now = new Date().toISOString();
    const close = (status, filter) => db(`/rest/v1/reports?discovery_id=eq.${d.id}&status=in.(${filter})`, { method: 'PATCH', body: { status, decision_note: note, resolved_by: user.id, resolved_at: now } });
    const move = async (from, to) => {    // a contributed picture between the public and private buckets
      if (!sub?.file_path) return;
      try { await store.put(to, sub.file_path, await store.get(from, sub.file_path), sub.file_type || 'image/jpeg'); await store.remove(from, [sub.file_path]); }
      catch (e) { console.error('report move', e.message); }
    };

    if (decision === 'remove') {
      if (!['open', 'disputed'].includes(rep.status)) return res.status(409).json({ error: 'This report was already decided.' });
      await db('/rest/v1/discoveries?id=eq.' + d.id, { method: 'PATCH', body: { status: 'removed' } });
      const copyright = rep.kind === 'copyright';
      await close('removed', 'open,disputed');
      if (sub && ['published', 'removed'].includes(sub.status)) {
        await db('/rest/v1/submissions?id=eq.' + sub.id, { method: 'PATCH', body: { status: 'removed', reviewed_by: user.id, reviewed_at: now,
          review_note: message || `Taken down after ${REASON_TEXT[rep.reason] || 'a report'}.`, disputable: copyright && rep.status !== 'disputed' } });
        await move(PUBLIC, PENDING);
        await refreshTrust(supa, secret, sub.user_id);
      }
      // Copyright strikes: at the limit, the member can no longer contribute.
      let restricted = false;
      if (copyright && rep.target_user) {
        const strikes = (await db(`/rest/v1/reports?select=discovery_id&kind=eq.copyright&status=eq.removed&target_user=eq.${rep.target_user}`)).data || [];
        const limit = Number((await db('/rest/v1/site_settings?select=value&key=eq.strike_limit')).data?.[0]?.value) || 3;
        const role = (await db('/rest/v1/user_roles?select=role,restricted&user_id=eq.' + rep.target_user)).data?.[0];
        if (new Set(strikes.map(s => s.discovery_id)).size >= limit && role && role.role !== 'admin' && !role.restricted) {
          const upd = await db('/rest/v1/user_roles?user_id=eq.' + rep.target_user, { method: 'PATCH', body: { restricted: true }, prefer: 'return=representation' });
          if (!upd.ok || !upd.data?.[0]?.restricted) { console.error('restrict', upd.status, upd.data?.message); return res.json({ ok: true, restricted: false, warning: 'Taken down, but the member couldn’t be restricted automatically. Restrict them in Members.' }); }
          await db('/rest/v1/audit_log', { method: 'POST', body: { actor: user.id, action: 'member.restricted', target_type: 'user', target_id: rep.target_user, details: { why: 'copyright strikes', strikes: limit } } });
          restricted = true;
        }
      }
      return res.json({ ok: true, restricted });
    }
    if (decision === 'keep') {
      if (!['open', 'disputed'].includes(rep.status)) return res.status(409).json({ error: 'This report was already decided.' });
      if (rep.status === 'disputed') return res.status(409).json({ error: 'It’s already down. Choose “Put it back” or leave it down.' });
      // Keeping it closes every open report on the same item, and shows it again if
      // it was hidden because several people reported it.
      await close('kept', 'open');
      if (d.status === 'quarantined') await db('/rest/v1/discoveries?id=eq.' + d.id, { method: 'PATCH', body: { status: 'published' } });
      return res.json({ ok: true });
    }
    if (decision === 'restore') {
      if (!['removed', 'disputed'].includes(rep.status)) return res.status(409).json({ error: 'Only taken-down items can be put back.' });
      await db('/rest/v1/discoveries?id=eq.' + d.id, { method: 'PATCH', body: { status: 'published' } });
      await close('restored', 'removed,disputed');
      if (sub?.status === 'removed') {
        await move(PENDING, PUBLIC);
        await db('/rest/v1/submissions?id=eq.' + sub.id, { method: 'PATCH', body: { status: 'published', disputable: false, reviewed_by: user.id, reviewed_at: now, review_note: message || 'Put back after review.' } });
        await refreshTrust(supa, secret, sub.user_id);
      }
      return res.json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown decision' });
  }
  return res.status(404).json({ error: 'Unknown action' });
}

module.exports = { handle, REASON_TEXT };
