// Suggested edits to aesthetic pages (Phase 5, migration 0011). Called from api/rh.js:
//   POST ?action=suggest           a member suggests a change to one aesthetic page
//   POST ?action=suggest-withdraw  the member takes back one that's still waiting
//   POST ?action=suggest-review    admins: accept (applied to the page, credited) or decline
//
// Kinds: add_fact, correct_fact, related, decade, intro. Documented facts need a source.
// Nothing changes on the page until the founder accepts; every change keeps the version
// before it (aesthetic_page_revisions), and earlier credit on a fact is kept.
const safety = require('./_safety.js');
const { clean, checkUrl, slugOf, LIMITS } = require('./_contribute.js');

const KINDS = ['add_fact', 'correct_fact', 'related', 'decade', 'intro'];
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function handle(action, req, res, h) {
  const { supa, currentUser, isAdmin, base, publicKey } = h;
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST required' });
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!base() || !publicKey() || !secret) return res.status(503).json({ error: 'Accounts are not set up' });
  const body = (req.body && typeof req.body === 'object') ? req.body : (() => { try { return JSON.parse(req.body || '{}'); } catch { return {}; } })();
  const db = (path, o = {}) => supa(path, { key: secret, ...o });
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in.' });
  const fail = (status, error, problems) => res.status(status).json({ error, problems: problems || [error] });

  let names = null;
  const directory = async () => (names ||= await require('./cards.js')._test.directory());
  const pageOf = async slug => (await db('/rest/v1/aesthetic_pages?select=*&aesthetic=eq.' + slug)).data?.[0] || null;

  // ----- a member suggests a change -----
  if (action === 'suggest') {
    const [roleR, profR, setR] = await Promise.all([
      db('/rest/v1/user_roles?select=role,restricted,suspended&user_id=eq.' + user.id),
      db('/rest/v1/profiles?select=username&id=eq.' + user.id),
      db('/rest/v1/site_settings?select=key,value')
    ]);
    const role = roleR.data?.[0] || { role: 'member' };
    const settings = Object.fromEntries((setR.data || []).map(s => [s.key, s.value]));
    if (role.suspended) return fail(403, 'This account is suspended');
    if (role.restricted) return fail(403, 'Your account can’t suggest changes right now. Contact the founder if you think this is a mistake.');
    if (!user.email_confirmed_at && !user.confirmed_at) return fail(403, 'Please confirm your email address first.');
    if (!profR.data?.[0]?.username) return fail(403, 'Choose a username first (in Settings), so your improvements can be credited.');
    const admin = role.role === 'admin';
    if (!admin && settings.submissions_paused !== false) return fail(403, 'Suggested edits aren’t open yet. The founder will open them soon.');
    if (!admin) {
      const limit = role.role === 'member' || !LIMITS[role.role] ? 5 : LIMITS[role.role];
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const c = await db(`/rest/v1/page_suggestions?select=id&user_id=eq.${user.id}&created_at=gte.${since}`);
      if ((c.data || []).length >= limit) return fail(429, `You can suggest ${limit} changes a day for now. Try again tomorrow.`);
    }

    const problems = [];
    const kind = KINDS.includes(body.kind) ? body.kind : null;
    if (!kind) return fail(400, 'Choose what kind of change you’re suggesting.');
    let all;
    try { all = await directory(); } catch { return fail(502, 'Couldn’t check the aesthetics list. Please try again.'); }
    const find = v => { const t = clean(v, 200); return all.find(n => slugOf(n) === slugOf(t)) || null; };
    const title = find(body.aesthetic);
    if (!title || await safety.blockedSlug(slugOf(title))) return fail(400, 'That aesthetic wasn’t found.');
    const slug = slugOf(title);
    const page = await pageOf(slug);
    const facts = page?.facts || [];
    const row = { user_id: user.id, aesthetic: slug, kind, note: clean(body.note, 1000) || null };
    const text = clean(body.text, 1200);
    const source = clean(body.source, 500);
    if (source) { const u = checkUrl(source, 'The source', problems); if (u) row.source = u.href; }
    const factKind = ['documented', 'interpretation'].includes(body.fact_kind) ? body.fact_kind : null;

    if (kind === 'add_fact' || kind === 'correct_fact') {
      if (kind === 'correct_fact') {
        const i = Number.isInteger(body.fact_index) ? body.fact_index : -1;
        if (!facts[i]) return fail(400, 'Choose which fact to correct.');
        row.fact_index = i; row.original = facts[i].text;
        if (text === facts[i].text) problems.push('Change the wording, or say what’s wrong in the note.');
      }
      if (text.length < 10 || text.length > 600) problems.push('Write the fact in a sentence or two (10 to 600 characters).');
      row.fact_kind = factKind || (kind === 'correct_fact' ? facts[row.fact_index]?.kind : null);
      if (!row.fact_kind) problems.push('Say whether it’s documented (a fact with a source) or an interpretation (a reading or opinion).');
      if (row.fact_kind === 'documented' && !row.source && !(kind === 'correct_fact' && facts[row.fact_index]?.source)) problems.push('Documented facts need a source: a link to a page that backs it up.');
      row.text = text;
    } else if (kind === 'related') {
      const other = find(body.related);
      if (!other) problems.push('Choose a related aesthetic from the list.');
      else if (slugOf(other) === slug) problems.push('Choose a different aesthetic.');
      else if (await safety.blockedSlug(slugOf(other))) problems.push(`“${other}” isn’t available on Rabbit Hole.`);
      else if ((page?.related || []).some(r => slugOf(r) === slugOf(other))) problems.push(`“${other}” is already listed as related.`);
      else { row.related_slug = slugOf(other); row.text = other; }
      if (!row.note) problems.push('Say briefly how they’re related.');
    } else if (kind === 'decade') {
      if (text.length < 3 || text.length > 40) problems.push('Write the decade or period, for example “1970s” or “1920s–1930s”.');
      row.original = page?.decade || null; row.text = text;
    } else if (kind === 'intro') {
      if (text.length < 40) problems.push('Write at least a couple of sentences for the introduction.');
      row.original = page?.intro || null; row.text = text;
      row.fact_kind = row.source ? 'documented' : 'interpretation';
    }
    const verdict = safety.classify(title, [row.text, row.note].filter(Boolean).join('. '));
    if (verdict.level === 'blocked') problems.push('This goes against Rabbit Hole’s rules (hate, extremism, glorifying violence, sexualising minors or hate movements), so it can’t be suggested.');
    if (problems.length) return fail(400, problems[0], problems);
    const dup = await db(`/rest/v1/page_suggestions?select=id,text&user_id=eq.${user.id}&aesthetic=eq.${slug}&kind=eq.${kind}&status=eq.pending`);
    if ((dup.data || []).some(d => d.text === row.text)) return fail(409, 'You already suggested this; it’s waiting for review.');
    const ins = await db('/rest/v1/page_suggestions', { method: 'POST', body: row, prefer: 'return=representation' });
    if (!ins.ok) { console.error('suggest', ins.status, ins.data?.message); return fail(502, 'Couldn’t send it. Please try again.'); }
    return res.json({ id: ins.data[0].id, status: 'pending' });
  }

  // ----- the member takes it back -----
  if (action === 'suggest-withdraw') {
    const id = typeof body.id === 'string' && ID.test(body.id) ? body.id : null;
    const s = id && (await db('/rest/v1/page_suggestions?select=id,user_id,status&id=eq.' + id)).data?.[0];
    if (!s || s.user_id !== user.id) return res.status(404).json({ error: 'Not found' });
    if (s.status !== 'pending') return res.status(409).json({ error: 'Only suggestions still waiting can be withdrawn.' });
    await db('/rest/v1/page_suggestions?id=eq.' + id, { method: 'PATCH', body: { status: 'withdrawn' } });
    return res.json({ ok: true });
  }

  // ----- the founder decides -----
  if (action === 'suggest-review') {
    if (!(await isAdmin(req))) return res.status(403).json({ error: 'Only administrators (signed in with two-step sign-in) can review.' });
    const id = typeof body.id === 'string' && ID.test(body.id) ? body.id : null;
    const s = id && (await db('/rest/v1/page_suggestions?select=*&id=eq.' + id)).data?.[0];
    if (!s) return res.status(404).json({ error: 'Not found' });
    if (s.status !== 'pending') return res.status(409).json({ error: 'This one was already decided.' });
    const message = clean(body.message, 1000);
    const done = (status, extra = {}) => db('/rest/v1/page_suggestions?id=eq.' + s.id, { method: 'PATCH', body: { status, review_note: message || null, reviewed_by: user.id, reviewed_at: new Date().toISOString(), ...extra } });
    if (body.decision === 'decline') {
      if (message.length < 5) return res.status(400).json({ error: 'Write a short message for the member, so they know why.' });
      await done('declined');
      return res.json({ ok: true });
    }
    if (body.decision !== 'accept') return res.status(400).json({ error: 'Unknown decision' });

    // The founder may tidy the wording before accepting.
    const text = clean(body.text, 1200) || s.text;
    const problems = [];
    let source = s.source;
    if (typeof body.source === 'string') { const v = clean(body.source, 500); source = null; if (v) { const u = checkUrl(v, 'The source', problems); if (u) source = u.href; } }
    if (problems.length) return res.status(400).json({ error: problems[0] });
    const factKind = ['documented', 'interpretation'].includes(body.fact_kind) ? body.fact_kind : s.fact_kind;
    const by = (await db('/rest/v1/profiles?select=username&id=eq.' + s.user_id)).data?.[0]?.username || null;
    let all = [];
    try { all = await directory(); } catch {}
    const title = all.find(n => slugOf(n) === s.aesthetic) || s.aesthetic.replace(/-/g, ' ');
    const page = await pageOf(s.aesthetic);
    const next = { facts: [...(page?.facts || [])], related: [...(page?.related || [])] };
    if (s.kind === 'add_fact') {
      if (next.facts.length >= 30) return res.status(409).json({ error: 'This page already has 30 facts. Remove one in Studio → Pages first.' });
      next.facts.push({ text, kind: factKind, ...(source ? { source } : {}), ...(by ? { by } : {}) });
    } else if (s.kind === 'correct_fact') {
      const f = next.facts[s.fact_index];
      if (!f || f.text !== s.original) return res.status(409).json({ error: 'That fact has changed since this was suggested. Make the change by hand in Studio → Pages, then decline this with a note.' });
      // Earlier credit stays; the member is credited for the improvement.
      next.facts[s.fact_index] = { ...f, text, kind: factKind || f.kind, ...(source ? { source } : {}), ...(by ? { improved_by: [...new Set([...(f.improved_by || []), by])] } : {}) };
    } else if (s.kind === 'related') {
      if (!next.related.some(r => slugOf(r) === s.related_slug)) next.related.push(s.text);
      if (next.related.length > 24) return res.status(409).json({ error: 'This page already lists 24 related aesthetics.' });
    } else if (s.kind === 'decade') {
      next.decade = text;
    } else if (s.kind === 'intro') {
      next.intro = text; next.intro_kind = source ? 'documented' : 'interpretation'; next.intro_source = source || null;
    }
    if (next.facts.some(f => f.kind === 'documented' && !f.source)) return res.status(400).json({ error: 'Documented facts need a source. Add one, or mark it as an interpretation.' });
    const w = page
      ? await db('/rest/v1/aesthetic_pages?aesthetic=eq.' + s.aesthetic, { method: 'PATCH', body: { ...next, updated_by: user.id } })
      : await db('/rest/v1/aesthetic_pages', { method: 'POST', body: { aesthetic: s.aesthetic, title, ...next, updated_by: user.id } });
    if (!w.ok) { console.error('suggest apply', w.status, w.data?.message); return res.status(400).json({ error: 'Couldn’t change the page: ' + (w.data?.message || 'please try again') }); }
    await done('accepted', { text });
    return res.json({ ok: true });
  }
  return res.status(404).json({ error: 'Unknown action' });
}

module.exports = { handle };
