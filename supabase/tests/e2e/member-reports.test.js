// End-to-end test of reporting members' own public things (migration 0017): shared trails,
// public collections and profiles. Reporting, the three-report hide, the lock while taken down,
// and the founder's decisions in Studio. Needs the local test stack (README.md).
const { chromium } = require('playwright');
const fs = require('fs'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', SHOTS = __dirname + '/shots';
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra ? String(extra).slice(0, 220) : ''); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = async (pg, p, ms = 1500) => { await pg.goto('about:blank'); await pg.goto(BASE + p); await wait(ms); };
fs.mkdirSync(SHOTS, { recursive: true });

async function makeUser(email, username) {
  sql(`delete from auth.users where email='${email}' or id in (select id from public.profiles where username='${username}')`);
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'mr-test-55', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}', onboarded_at=now() where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'mr-test-55');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
const token = page => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k)))).access_token);
const call = async (page, action, body) => {
  const t = page ? await token(page) : null;
  const r = await fetch(BASE + '/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(body) });
  return { ...(await r.json().catch(() => ({}))), http: r.status };
};
const rest = async (page, p, opts = {}) => {
  const t = page ? await token(page) : null;
  const r = await fetch(BASE + '/rest/v1/' + p, { method: opts.method || 'GET', headers: { apikey: keys.anon, ...(t ? { Authorization: 'Bearer ' + t } : {}), 'Content-Type': 'application/json', Prefer: opts.prefer || 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
};
const steps = JSON.stringify([{ slug: 'cottagecore', title: 'Cottagecore' }, { slug: 'goblincore', title: 'Goblincore' }, { slug: 'fairycore', title: 'Fairycore' }]);

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','admin_requires_mfa')");
  sql("delete from public.reports where subject <> 'discovery'");
  const adminId = await makeUser('mra@example.test', 'mr_admin'), ownerId = await makeUser('mro@example.test', 'mr_owner');
  const r1 = await makeUser('mr1@example.test', 'mr_one'); await makeUser('mr2@example.test', 'mr_two'); await makeUser('mr3@example.test', 'mr_three');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  sql(`update public.profiles set bio='Moss and tea.' where id='${ownerId}'`);
  const trail = sql(`insert into public.trails (owner, title, note, steps, is_public) values ('${ownerId}', 'Into the woods', 'A walk.', '${steps}', true) returning id`).split('\n')[0];
  const col = sql(`insert into public.collections (owner, title, description, is_public) values ('${ownerId}', 'Mossy things', 'Green.', true) returning id`).split('\n')[0];
  const priv = sql(`insert into public.collections (owner, title, is_public) values ('${ownerId}', 'Secret shelf', false) returning id`).split('\n')[0];

  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [A, O, R1, R2, R3, V] = await Promise.all([1, 2, 3, 4, 5, 6].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [O, 'owner'], [R1, 'r1'], [R2, 'r2'], [R3, 'r3'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  A.on('dialog', d => d.accept());
  for (const [p, e] of [[A, 'mra'], [O, 'mro'], [R1, 'mr1'], [R2, 'mr2'], [R3, 'mr3']]) await signIn(p, e + '@example.test');

  // 1. Who sees the button.
  await go(V, '/#trail-' + trail, 3000);
  check('a visitor sees Report on a shared trail', (await V.locator('.rthing').count()) === 1);
  await V.click('.rthing'); await V.waitForSelector('#reportbox[open]');
  check('…and is asked to sign in', /sign in/i.test(await V.locator('#reportbox').textContent()));
  await go(O, '/#trail-' + trail, 3000);
  check('the owner doesn’t see Report on their own trail', (await O.locator('.rthing').count()) === 0);

  // 2. A member reports the trail from its page.
  await go(R1, '/#trail-' + trail, 3000);
  await R1.click('.rthing'); await R1.waitForSelector('#reportbox[open]');
  const box = await R1.locator('#reportbox').textContent();
  check('the report box for a trail has no copyright link or “wrong aesthetic”', !/copyright notice/i.test(box) && !/Wrong aesthetic/.test(box));
  await R1.check('#reportbox input[value=spam]'); await R1.click('#rsend'); await wait(1500);
  check('reporting a trail thanks the member', /Thank you/.test(await R1.locator('#reportbox').textContent()));
  check('the report is stored as about the trail, with its owner', sql(`select subject || ' ' || reason || ' ' || (target_user = '${ownerId}') from public.reports where trail_id='${trail}' and reporter_id='${r1}'`) === 'trail spam true');
  check('it’s logged', sql(`select count(*) from public.audit_log where action='report.report' and target_type='trail' and target_id='${trail}'`) === '1');
  check('one report doesn’t hide it', sql(`select is_public from public.trails where id='${trail}'`) === 't');
  const dup = await call(R1, 'report', { trail_id: trail, reason: 'spam' });
  check('the same member can’t report it twice', dup.http === 409, JSON.stringify(dup));
  const own = await call(O, 'report', { trail_id: trail, reason: 'spam' });
  check('you can’t report your own trail', own.http === 400 && /your own/.test(own.error), JSON.stringify(own));
  const pv = await call(R1, 'report', { collection_id: priv, reason: 'spam' });
  check('a private collection can’t be reported', pv.http === 400, JSON.stringify(pv));
  const anon = await call(null, 'report', { trail_id: trail, reason: 'spam' });
  check('visitors can’t report through the server either', anon.http === 401);

  // 3. Three different members: hidden until the founder decides, and locked.
  await call(R2, 'report', { trail_id: trail, reason: 'harassment' });
  const third = await call(R3, 'report', { trail_id: trail, reason: 'other', details: 'Rude title.' });
  check('the third member’s report hides it', third.hidden === true && sql(`select is_public::text || ' ' || (taken_down_at is not null)::text from public.trails where id='${trail}'`) === 'false true', JSON.stringify(third));
  check('the owner is told it was made private (not by whom)', /was made private after a report/.test(sql(`select title from public.notifications where user_id='${ownerId}' order by created_at desc limit 1`)));
  await go(V, '/#trail-' + trail, 2500);
  check('visitors can no longer open it', /isn’t shared/.test(await V.locator('#app').textContent()));
  const reshare = await rest(O, 'trails?id=eq.' + trail, { method: 'PATCH', body: { is_public: true } });
  check('the owner can’t share it again while it’s down', /taken down after a report/.test(reshare), reshare);
  const clear = await rest(O, 'trails?id=eq.' + trail, { method: 'PATCH', body: { taken_down_at: null } });
  check('the owner can’t clear the lock', /^4/.test(clear) && sql(`select taken_down_at is not null from public.trails where id='${trail}'`) === 't', clear);
  const rename = await rest(O, 'trails?id=eq.' + trail, { method: 'PATCH', body: { title: 'Into the woods (fixed)' } });
  check('…but can still rename it', /^200/.test(rename), rename);
  await go(O, '/#trails', 3000);
  check('their trails page says why, and Share is off', /Made private after a report/.test(await O.locator('#app').textContent()) && await O.locator('[data-act=share]').first().isDisabled());

  // 4. Studio: keep it.
  await go(A, '/studio.html#reports', 4000);
  const art = A.locator('article.rep', { hasText: 'Into the woods' }).first();
  const at = await art.textContent();
  check('Studio lists it as a shared trail, with its owner and the count', /Shared trail/.test(at) && /@mr_owner/.test(at) && /3 reports/.test(at), at.slice(0, 300));
  check('there’s no “message to the contributor” box (the owner is told automatically)', (await art.locator('[name=message]').count()) === 0);
  await A.screenshot({ path: SHOTS + '/member-reports-studio.png', fullPage: false });
  await art.locator('[data-d=keep]').click(); await wait(2500);
  check('Keep it: public again, and every report on it is closed', sql(`select is_public::text || ' ' || (taken_down_at is null)::text from public.trails where id='${trail}'`) === 'true true'
    && sql(`select string_agg(distinct status, ',') from public.reports where trail_id='${trail}'`) === 'kept');
  check('the owner is told it can be public again', /can be public again/.test(sql(`select title from public.notifications where user_id='${ownerId}' order by created_at desc limit 1`)));

  // 5. A collection: reported from its page, taken down, put back.
  await go(R1, '/#c-' + col, 3000);
  await R1.click('.rthing'); await R1.waitForSelector('#reportbox[open]');
  await R1.check('#reportbox input[value=hate]'); await R1.click('#rsend'); await wait(1500);
  check('a public collection can be reported from its page', sql(`select count(*) from public.reports where collection_id='${col}' and status='open'`) === '1');
  await go(A, '/studio.html#reports', 4000);
  await A.locator('article.rep', { hasText: 'Mossy things' }).first().locator('[data-d=remove]').click(); await wait(2500);
  check('Take down makes the collection private and locked', sql(`select is_public::text || ' ' || (taken_down_at is not null)::text from public.collections where id='${col}'`) === 'false true');
  await go(V, '/#c-' + col, 2500);
  check('visitors can’t see it any more', /private, or it doesn’t exist/.test(await V.locator('#app').textContent()));
  await go(O, '/#c-' + col, 3000);
  check('the owner sees why', /made private after a report/.test(await O.locator('#app').textContent()));
  const recol = await rest(O, 'collections?id=eq.' + col, { method: 'PATCH', body: { is_public: true } });
  check('the owner can’t make it public again', /taken down after a report/.test(recol), recol);
  const sneak = await rest(O, 'collections?id=eq.' + col, { method: 'PATCH', body: { taken_down_at: null, is_public: true } });
  check('…not even by clearing the lock in the same change', sql(`select is_public::text || ' ' || (taken_down_at is not null)::text from public.collections where id='${col}'`) === 'false true', sneak);
  await go(A, '/studio.html#reports', 3000);
  await A.selectOption('#rf [name=only]', 'removed'); await A.click('#rf button'); await wait(2500);
  await A.locator('article.rep', { hasText: 'Mossy things' }).first().locator('[data-d=restore]').click(); await wait(2500);
  check('Put it back: public again', sql(`select is_public::text || ' ' || (taken_down_at is null)::text from public.collections where id='${col}'`) === 'true true'
    && sql(`select status from public.reports where collection_id='${col}'`) === 'restored');

  // 6. A profile.
  await go(R1, '/#u-mr_owner', 3000);
  check('a public profile has a Report button for others', (await R1.locator('.rthing').count()) === 1);
  await go(O, '/#u-mr_owner', 3000);
  check('…but not for its owner', (await O.locator('.rthing').count()) === 0);
  const rp = await call(R1, 'report', { profile_id: ownerId, reason: 'harassment', details: 'Bio insults people.' });
  check('a profile can be reported', rp.ok === true && sql(`select count(*) from public.reports where profile_id='${ownerId}'`) === '1', JSON.stringify(rp));
  await go(A, '/studio.html#reports', 4000);
  const pa = A.locator('article.rep', { hasText: '@mr_owner' }).filter({ hasText: 'Profile' }).first();
  await pa.locator('[data-d=remove]').click(); await wait(2500);
  check('Take down makes the profile private', sql(`select is_public::text || ' ' || (taken_down_at is not null)::text from public.profiles where id='${ownerId}'`) === 'false true');
  await go(V, '/#u-mr_owner', 2500);
  check('visitors no longer see the profile', /no public profile/.test(await V.locator('#app').textContent()));
  const reprof = await rest(O, 'profiles?id=eq.' + ownerId, { method: 'PATCH', body: { is_public: true }, prefer: 'return=minimal' });   // as the website does
  check('the member can’t make it public again', /taken down after a report/.test(reprof), reprof);
  await go(O, '/#u-mr_owner', 3000);
  check('their own profile page says why', /made private after a report/.test(await O.locator('#app').textContent()));
  const unlock = await rest(R1, 'profiles?id=eq.' + ownerId, { method: 'PATCH', body: { is_public: true }, prefer: 'return=minimal' });
  check('no one else can change it', sql(`select is_public from public.profiles where id='${ownerId}'`) === 'f', unlock);

  // 7. Decisions are admins' only.
  const rid = sql(`select id from public.reports where profile_id='${ownerId}' limit 1`);
  const notAdmin = await call(R1, 'resolve', { id: rid, decision: 'restore' });
  check('members can’t decide reports', notAdmin.http === 403);
  const readOthers = await rest(R1, 'reports?select=id');
  check('members can’t read reports', /^200 \[\]$/.test(readOthers) || /^4/.test(readOthers), readOthers);

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
