// Rabbit Hole account and Studio actions that need the server.
//
//   GET  /api/rh?action=config          public Supabase address + publishable key (safe to share;
//                                        every table is protected by Row Level Security)
//   POST /api/rh?action=delete-account  deletes the signed-in person's account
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

const base = () => String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const publicKey = () => process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';

async function supa(path, { key, token, method = 'GET', body } = {}) {
  const r = await fetch(base() + path, {
    method,
    headers: {
      apikey: key,
      // New-style keys (sb_...) go only in apikey; legacy JWT keys and user tokens also as Bearer.
      ...(token || String(key).startsWith('eyJ') ? { Authorization: 'Bearer ' + (token || key) } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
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

    return res.status(404).json({ error: 'Unknown action' });
  } catch (e) {
    console.error('rh:', e.message);
    return res.status(502).json({ error: 'Something went wrong. Please try again.' });
  }
};
