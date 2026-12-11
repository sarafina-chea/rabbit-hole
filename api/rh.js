// Rabbit Hole account and Studio actions that need the server.
//
//   GET  /api/rh?action=config          public Supabase address + publishable key (safe to share;
//                                        every table is protected by Row Level Security)
//   POST /api/rh?action=delete-account  deletes the signed-in person's account
//   POST /api/rh?action=save            stores a sealed feed card as a discovery (once) and saves it
//                                        to the signed-in person's library
//
// Everything else (profiles, settings, Studio) talks to Supabase directly from the browser
// and is protected by the database's own rules. This function exists only for things that
// need the secret key, and it checks who is asking before using it.
//
// Vercel environment variables:
//   SUPABASE_URL               (already set)
//   SUPABASE_SECRET_KEY        (already set; never sent to the browser)
//   SUPABASE_PUBLISHABLE_KEY   the "publishable" (or legacy "anon") key; accounts stay
//                              switched off on the site until this is set

const capture = require('./_capture.js');
const safety = require('./_safety.js');

const base = () => String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const publicKey = () => process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';

async function supa(path, { key, token, method = 'GET', body, prefer } = {}) {
  const r = await fetch(base() + path, {
    method,
    headers: {
      apikey: key,
      // New-style keys (sb_...) go only in apikey; legacy JWT keys and user tokens also as Bearer.
      ...(token || String(key).startsWith('eyJ') ? { Authorization: 'Bearer ' + (token || key) } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(prefer ? { Prefer: prefer } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000)
  });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch {}
  return { ok: r.ok, status: r.status, data };
}

// Who is asking? Supabase checks the sign-in token itself.
async function currentUser(req) {
  const m = /^Bearer (\S{20,4096})$/.exec(String(req.headers.authorization || ''));
  if (!m) return null;
  const r = await supa('/auth/v1/user', { key: publicKey(), token: m[1] });
  return r.ok && r.data?.id ? r.data : null;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const action = String(req.query.action || '');
  try {
    if (action === 'config') {
      if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
      if (!base() || !publicKey()) return res.json({ enabled: false });
      res.setHeader('Cache-Control', 'public, s-maxage=300');
      return res.json({ enabled: true, url: base(), key: publicKey() });
    }

    if (action === 'delete-account') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      if (body.confirm !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm' });
      const user = await currentUser(req);
      if (!user) return res.status(401).json({ error: 'Please sign in again' });
      // Delete first; profile, role and everything private cascade away with the account.
      const del = await supa('/auth/v1/admin/users/' + encodeURIComponent(user.id), { key: secret, method: 'DELETE' });
      if (!del.ok) { console.error('delete-account', del.status); return res.status(502).json({ error: 'Could not delete the account. Nothing was removed.' }); }
      // The log keeps only the account id, no personal details.
      await supa('/rest/v1/audit_log', { key: secret, method: 'POST',
        body: { action: 'account.deleted', target_type: 'user', target_id: user.id, details: {} } }).catch(() => {});
      return res.json({ deleted: true });
    }

    if (action === 'save') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const user = await currentUser(req);
      if (!user) return res.status(401).json({ error: 'Please sign in again' });
      const item = body.item;
      if (!capture.verify(item)) return res.status(400).json({ error: 'This card can’t be saved. Reload the page and try again.' });
      if (!/^[a-z0-9-]{1,120}$/.test(item.hole || '')) return res.status(400).json({ error: 'Unknown aesthetic' });
      if (await safety.blockedSlug(item.hole)) return res.status(451).json({ error: 'This aesthetic isn’t available on Rabbit Hole.' });
      const role = await supa('/rest/v1/user_roles?select=suspended&user_id=eq.' + user.id, { key: secret });
      if (role.data?.[0]?.suspended) return res.status(403).json({ error: 'This account is suspended' });

      // Store the discovery once: if it already exists, keep the existing record.
      const row = capture.toDiscovery(item);
      if (!row) return res.status(400).json({ error: 'This card can’t be saved' });
      const ins = await supa('/rest/v1/discoveries?on_conflict=fingerprint', { key: secret, method: 'POST', body: row, prefer: 'resolution=ignore-duplicates,return=minimal' });
      if (!ins.ok) { console.error('save insert', ins.status, ins.data?.message); return res.status(502).json({ error: 'Could not save. Please try again.' }); }
      const found = await supa('/rest/v1/discoveries?select=id,status&fingerprint=eq.' + encodeURIComponent(row.fingerprint), { key: secret });
      const d = found.data?.[0];
      if (!d) return res.status(502).json({ error: 'Could not save. Please try again.' });
      if (d.status !== 'published') return res.status(410).json({ error: 'This discovery has been taken down.' });
      await supa('/rest/v1/discovery_aesthetics?on_conflict=discovery_id,aesthetic', { key: secret, method: 'POST',
        body: { discovery_id: d.id, aesthetic: item.hole, relationship: capture.relationshipFor(item) }, prefer: 'resolution=ignore-duplicates,return=minimal' });
      const sv = await supa('/rest/v1/saves?on_conflict=user_id,discovery_id', { key: secret, method: 'POST',
        body: { user_id: user.id, discovery_id: d.id }, prefer: 'resolution=ignore-duplicates,return=minimal' });
      if (!sv.ok) console.error('save record', sv.status, sv.data?.message);
      if (!sv.ok) return res.status(sv.status === 400 ? 409 : 502).json({ error: /up to/.test(sv.data?.message || '') ? sv.data.message : 'Could not save. Please try again.' });
      return res.json({ id: d.id, saved: true });
    }

    return res.status(404).json({ error: 'Unknown action' });
  } catch (e) {
    console.error('rh:', e.message);
    return res.status(502).json({ error: 'Something went wrong. Please try again.' });
  }
};
