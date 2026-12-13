// Rabbit Hole account and Studio actions that need the server.
//
//   GET  /api/rh?action=config          public Supabase address + publishable key (safe to share;
//                                        every table is protected by Row Level Security)
//   POST /api/rh?action=delete-account  deletes the signed-in person's account
//   POST /api/rh?action=save            stores a sealed feed card as a discovery (once) and saves it
//   POST /api/rh?action=store           stores a sealed feed card (once) and returns its id (for reactions)
//                                        to the signed-in person's library
//   GET  /api/rh?action=page&slug=x     the founder's corrections for an aesthetic page, and the
//                                        saved finds linked to it (featured first)
//   GET  /api/rh?action=editorial       recently featured finds, for Discover's editorial share
//   POST /api/rh?action=curate          admins: feature or hide a card on an aesthetic page
//   POST /api/rh?action=submit|resubmit|withdraw|review|review-media
//                                        contributions and their review (see api/_contribute.js)
//   POST ?action=report|copyright|dispute|resolve   reports and copyright takedowns (api/_reports.js)
//   POST ?action=suggest|suggest-withdraw|suggest-review   suggested edits to aesthetic pages (api/_suggest.js)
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
const contribute = require('./_contribute.js');
const reports = require('./_reports.js');
const suggest = require('./_suggest.js');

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

const SLUG = /^[a-z0-9-]{1,120}$/;
const bodyOf = req => typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
const DISC_FIELDS = 'id,kind,title,note,creator,source_url,source_name,media_url,width,height,date_label,period,license,license_url,attribution,rights_status,origin,discovered_by,data,created_at';

// Store a sealed feed card as a discovery once (keeping an existing record) and link it to its aesthetic.
async function storeDiscovery(item, secret) {
  const row = capture.toDiscovery(item);
  if (!row) return { status: 400, error: 'This card can’t be saved' };
  const ins = await supa('/rest/v1/discoveries?on_conflict=fingerprint', { key: secret, method: 'POST', body: row, prefer: 'resolution=ignore-duplicates,return=minimal' });
  if (!ins.ok) { console.error('store insert', ins.status, ins.data?.message); return { status: 502, error: 'Could not save. Please try again.' }; }
  const found = await supa('/rest/v1/discoveries?select=id,status&fingerprint=eq.' + encodeURIComponent(row.fingerprint), { key: secret });
  const d = found.data?.[0];
  if (!d) return { status: 502, error: 'Could not save. Please try again.' };
  if (d.status !== 'published') return { status: 410, error: 'This discovery has been taken down.' };
  await supa('/rest/v1/discovery_aesthetics?on_conflict=discovery_id,aesthetic', { key: secret, method: 'POST',
    body: { discovery_id: d.id, aesthetic: item.hole, relationship: capture.relationshipFor(item) }, prefer: 'resolution=ignore-duplicates,return=minimal' });
  return { d };
}

// Is this person an admin right now? Asks the database with their own sign-in, so the
// two-step requirement (is_admin() needs it) is checked too.
async function isAdmin(req) {
  const m = /^Bearer (\S{20,4096})$/.exec(String(req.headers.authorization || ''));
  if (!m) return false;
  const r = await supa('/rest/v1/rpc/is_admin', { key: publicKey(), token: m[1], method: 'POST', body: {} });
  return r.ok && r.data === true;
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
      const st = await storeDiscovery(item, secret);
      if (st.error) return res.status(st.status).json({ error: st.error });
      const d = st.d;
      const sv = await supa('/rest/v1/saves?on_conflict=user_id,discovery_id', { key: secret, method: 'POST',
        body: { user_id: user.id, discovery_id: d.id }, prefer: 'resolution=ignore-duplicates,return=minimal' });
      if (!sv.ok) console.error('save record', sv.status, sv.data?.message);
      if (!sv.ok) return res.status(sv.status === 400 ? 409 : 502).json({ error: /up to/.test(sv.data?.message || '') ? sv.data.message : 'Could not save. Please try again.' });
      return res.json({ id: d.id, saved: true });
    }

    // A sealed feed card stored as a discovery (once), so a member can Appreciate it or mark it
    // New to me. The reaction itself is written by the browser, under the database's own rules.
    if (action === 'store') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
      const user = await currentUser(req);
      if (!user) return res.status(401).json({ error: 'Please sign in again' });
      const item = bodyOf(req).item;
      if (!capture.verify(item) || !/^[a-z0-9-]{1,120}$/.test(item.hole || '')) return res.status(400).json({ error: 'This card can’t be stored. Reload the page and try again.' });
      if (await safety.blockedSlug(item.hole)) return res.status(451).json({ error: 'This aesthetic isn’t available on Rabbit Hole.' });
      const st = await storeDiscovery(item, secret);
      if (st.error) return res.status(st.status).json({ error: st.error });
      return res.json({ id: st.d.id });
    }

    // ---------- suggested edits to aesthetic pages ----------
    if (['suggest', 'suggest-withdraw', 'suggest-review'].includes(action)) {
      return await suggest.handle(action, req, res, { supa, currentUser, isAdmin, base, publicKey });
    }

    // ---------- reports and copyright notices ----------
    if (['report', 'copyright', 'dispute', 'resolve'].includes(action)) {
      return await reports.handle(action, req, res, { supa, currentUser, isAdmin, base, publicKey, storeDiscovery, capture });
    }

    // ---------- contributions ----------
    if (['submit', 'resubmit', 'withdraw', 'review', 'review-media'].includes(action)) {
      return await contribute.handle(action, req, res, { supa, currentUser, isAdmin, base, publicKey });
    }

    // ---------- aesthetic pages ----------
    if (action === 'page') {
      if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      const slug = String(req.query.slug || '');
      if (!SLUG.test(slug)) return res.status(400).json({ error: 'Unknown aesthetic' });
      if (!base() || !secret) return res.json({ page: null, items: [] });
      if (await safety.blockedSlug(slug)) return res.status(451).json({ error: 'This aesthetic isn’t available on Rabbit Hole.' });
      const PAGE_COLS = 'title,intro,intro_kind,intro_source,decade,facts,related,hidden_media,updated_at';
      const [pg0, links, gone, sugg, conn] = await Promise.all([
        supa(`/rest/v1/aesthetic_pages?select=${PAGE_COLS},dna&aesthetic=eq.` + slug, { key: secret }),
        supa(`/rest/v1/discovery_aesthetics?select=relationship,featured,featured_at,discoveries!inner(${DISC_FIELDS})&aesthetic=eq.${slug}&hidden=eq.false&discoveries.status=eq.published&order=featured.desc,featured_at.desc.nullslast,created_at.desc&limit=120`, { key: secret }),
        // Taken down after a report (or hidden while reports are looked at): live cards for them are dropped too.
        supa('/rest/v1/discoveries?select=fingerprint,media_url&status=in.(removed,quarantined)&order=created_at.desc&limit=2000', { key: secret }),
        // Members whose suggested edits were accepted (migration 0011), credited on the page.
        supa('/rest/v1/page_suggestions?select=user_id&status=eq.accepted&aesthetic=eq.' + slug + '&limit=500', { key: secret }),
        // Connections to other aesthetics (migration 0015).
        supa(`/rest/v1/aesthetic_connections?select=id,a,a_title,b,b_title,kind,explanation,basis,source,suggested_by&status=eq.published&or=(a.eq.${slug},b.eq.${slug})&order=created_at&limit=60`, { key: secret })
      ]);
      // Before migration 0015 there's no DNA column: ask again without it.
      const pg = pg0.ok ? pg0 : await supa(`/rest/v1/aesthetic_pages?select=${PAGE_COLS}&aesthetic=eq.` + slug, { key: secret });
      let credits = [];
      const connections = conn.ok ? conn.data : [];
      const who = [...new Set([...(sugg.ok ? sugg.data : []).map(x => x.user_id), ...connections.map(c => c.suggested_by).filter(Boolean)])].slice(0, 50);
      const names = new Map();
      if (who.length) {
        const pr = await supa('/rest/v1/profiles?select=id,username,is_public&username=not.is.null&id=in.(' + who.join(',') + ')', { key: secret });
        for (const x of pr.data || []) names.set(x.id, x);
        credits = (pr.data || []).map(x => x.username).filter(Boolean).sort();
      }
      // Before migration 0006 these columns don't exist: fall back to plain links.
      let rows = links.ok ? links.data : null;
      if (!rows) {
        const plain = await supa(`/rest/v1/discovery_aesthetics?select=relationship,discoveries!inner(${DISC_FIELDS})&aesthetic=eq.${slug}&discoveries.status=eq.published&order=created_at.desc&limit=120`, { key: secret });
        rows = plain.ok ? plain.data : [];
      }
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      return res.json({
        page: pg.ok ? pg.data?.[0] || null : null,
        credits,
        // Who suggested a connection is named only if their profile is public.
        connections: connections.map(({ suggested_by, ...c }) => ({ ...c, credit: names.get(suggested_by)?.is_public ? names.get(suggested_by).username : null })),
        removed: gone.ok ? { fps: gone.data.map(d => d.fingerprint).filter(Boolean), media: gone.data.map(d => d.media_url).filter(Boolean) } : { fps: [], media: [] },
        items: rows.map(r => ({ ...r.discoveries, relationship: r.relationship, featured: !!r.featured }))
      });
    }

    if (action === 'editorial') {
      if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      if (!base() || !secret) return res.json({ items: [] });
      const r = await supa(`/rest/v1/discovery_aesthetics?select=aesthetic,relationship,featured_at,discoveries!inner(${DISC_FIELDS})&featured=eq.true&hidden=eq.false&discoveries.status=eq.published&order=featured_at.desc&limit=80`, { key: secret });
      const rows = r.ok ? r.data : [];
      const blocked = new Set();
      for (const a of new Set(rows.map(x => x.aesthetic))) if (await safety.blockedSlug(a)) blocked.add(a);
      const items = rows.filter(x => !blocked.has(x.aesthetic))
        .map(x => ({ ...x.discoveries, aesthetic: x.aesthetic, relationship: x.relationship }));
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      return res.json({ items });
    }

    // Pictures approved for For You (migration 0020), newest first. Public: only published
    // discoveries, not hidden on that aesthetic, and never from a blocked aesthetic.
    if (action === 'foryou') {
      if (req.method !== 'GET') return res.status(405).json({ error: 'GET required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      if (!base() || !secret) return res.json({ items: [] });
      const r = await supa(`/rest/v1/discovery_aesthetics?select=aesthetic,for_you_title,for_you_at,discoveries!inner(${DISC_FIELDS})&for_you=eq.true&hidden=eq.false&discoveries.status=eq.published&order=for_you_at.desc&limit=600`, { key: secret });
      if (!r.ok) return res.json({ items: [], ready: false });     // migration 0020 not run yet
      const rows = r.data || [];
      const blocked = new Set();
      for (const a of new Set(rows.map(x => x.aesthetic))) if (await safety.blockedSlug(a)) blocked.add(a);
      const items = rows.filter(x => !blocked.has(x.aesthetic))
        .map(x => ({ ...x.discoveries, aesthetic: x.aesthetic, aesthetic_title: x.for_you_title || x.aesthetic }));
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
      return res.json({ items, ready: true });
    }

    if (action === 'curate') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
      const secret = process.env.SUPABASE_SECRET_KEY;
      if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
      const user = await currentUser(req);
      if (!user || !(await isAdmin(req))) return res.status(403).json({ error: 'Only administrators (signed in with two-step sign-in) can do this.' });
      const body = bodyOf(req);
      const op = String(body.op || ''), slug = String(body.hole || '');
      if (!SLUG.test(slug)) return res.status(400).json({ error: 'Unknown aesthetic' });
      const log = (action, target, details) => supa('/rest/v1/audit_log', { key: secret, method: 'POST', body: { actor: user.id, action, target_type: 'aesthetic', target_id: target, details } }).catch(() => {});

      if (op === 'feature' || op === 'unfeature' || op === 'hide-saved' || op === 'unhide-saved') {
        let id = typeof body.discovery_id === 'string' && /^[0-9a-f-]{36}$/.test(body.discovery_id) ? body.discovery_id : null;
        if (!id) {
          // A live feed card: store it first (it must carry the server's seal).
          if (!capture.verify(body.item) || body.item.hole !== slug) return res.status(400).json({ error: 'This card can’t be featured. Reload the page and try again.' });
          const st = await storeDiscovery(body.item, secret);
          if (st.error) return res.status(st.status).json({ error: st.error });
          id = st.d.id;
        }
        const patch = op === 'feature' ? { featured: true, featured_at: new Date().toISOString(), hidden: false } : op === 'unfeature' ? { featured: false, featured_at: null }
          : op === 'hide-saved' ? { hidden: true, featured: false, featured_at: null } : { hidden: false };
        const u = await supa(`/rest/v1/discovery_aesthetics?discovery_id=eq.${id}&aesthetic=eq.${slug}`, { key: secret, method: 'PATCH', body: patch, prefer: 'return=representation' });
        if (!u.ok || !u.data?.length) return res.status(u.ok ? 404 : 502).json({ error: u.ok ? 'That find isn’t linked to this aesthetic.' : 'Could not change it. Has migration 0006 been run?' });
        await log('discovery.' + op, slug, { discovery: id });
        return res.json({ ok: true, id });
      }

      // Approve a picture for For You: store the feed's signed card (or use a stored one) and mark it.
      if (op === 'foryou-approve') {
        const title = String(body.title || '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 200);
        if (!title) return res.status(400).json({ error: 'Which aesthetic is it for?' });
        let id = typeof body.discovery_id === 'string' && /^[0-9a-f-]{36}$/.test(body.discovery_id) ? body.discovery_id : null;
        if (!id) {
          if (!capture.verify(body.item) || body.item.hole !== slug || body.item.kind !== 'image') return res.status(400).json({ error: 'This picture can’t be approved. Reload and try again.' });
          if (await safety.blockedSlug(slug)) return res.status(451).json({ error: 'This aesthetic isn’t available on Rabbit Hole.' });
          const st = await storeDiscovery(body.item, secret);
          if (st.error) return res.status(st.status).json({ error: st.error });
          id = st.d.id;
        }
        const u = await supa(`/rest/v1/discovery_aesthetics?discovery_id=eq.${id}&aesthetic=eq.${slug}`, { key: secret, method: 'PATCH',
          body: { for_you: true, for_you_at: new Date().toISOString(), for_you_title: title, hidden: false }, prefer: 'return=representation' });
        if (!u.ok || !u.data?.length) return res.status(u.ok ? 404 : 502).json({ error: u.ok ? 'That picture isn’t linked to this aesthetic.' : 'Could not approve it. Has migration 0020 been run?' });
        await log('discovery.foryou-approve', slug, { discovery: id });
        return res.json({ ok: true, id });
      }

      if (op === 'hide-media' || op === 'unhide-media') {
        const url = String(body.url || '');
        if (!/^https:\/\//.test(url) || url.length > 1000) return res.status(400).json({ error: 'Unknown picture' });
        const title = String(body.title || slug).slice(0, 200);
        const cur = await supa('/rest/v1/aesthetic_pages?select=hidden_media&aesthetic=eq.' + slug, { key: secret });
        if (!cur.ok) return res.status(502).json({ error: 'Could not change it. Has migration 0006 been run?' });
        const list = new Set(cur.data?.[0]?.hidden_media || []);
        if (op === 'hide-media') list.add(url); else list.delete(url);
        const w = cur.data?.length
          ? await supa('/rest/v1/aesthetic_pages?aesthetic=eq.' + slug, { key: secret, method: 'PATCH', body: { hidden_media: [...list], updated_by: user.id } })
          : await supa('/rest/v1/aesthetic_pages', { key: secret, method: 'POST', body: { aesthetic: slug, title, hidden_media: [...list], updated_by: user.id } });
        if (!w.ok) return res.status(502).json({ error: 'Could not change it.' });
        return res.json({ ok: true, hidden: [...list] });
      }
      return res.status(400).json({ error: 'Unknown change' });
    }

    return res.status(404).json({ error: 'Unknown action' });
  } catch (e) {
    console.error('rh:', e.message);
    return res.status(502).json({ error: 'Something went wrong. Please try again.' });
  }
};
