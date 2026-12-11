// End-to-end test of editorial sections (migration 0016): picking in Studio, what each section
// may hold, scheduling, and what visitors see. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'ed-test-33', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'ed-test-33');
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
  const r = await fetch(BASE + '/rest/v1/' + p, { method: opts.method || 'GET', headers: { apikey: keys.anon, ...(t ? { Authorization: 'Bearer ' + t } : {}), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
};
const base = { relationship: 'personal_expression', declaration: true, aesthetics: ['Cottagecore'] };

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','submissions_paused','admin_requires_mfa')");
  sql("update public.site_settings set value='50' where key='daily_submissions_new'");
  sql("delete from public.editorial_picks");
  const adminId = await makeUser('eda@example.test', 'ed_admin'), memberId = await makeUser('edm@example.test', 'ed_mae'), quietId = await makeUser('edq@example.test', 'ed_quiet');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  sql(`update public.profiles set display_name='Mae', bio='Collects cottage things.' where id='${memberId}'`);
  sql(`update public.profiles set is_public=false where id='${quietId}'`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [A, M, V] = await Promise.all([1, 2, 3].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[A, 'eda'], [M, 'edm']]) await signIn(p, e + '@example.test');

  // Two real finds, shared by the member and published.
  const s1 = await call(M, 'submit', { ...base, kind: 'link', title: 'A 1920s cottage garden plan', url: 'https://example.org/garden-plan-1920' });
  const d1 = (await call(A, 'review', { id: s1.id, decision: 'publish' })).discovery_id;
  const col = sql(`insert into public.collections (owner, title, description, is_public) values ('${memberId}', 'Gardens I keep coming back to', 'Plans, paths and borders.', true) returning id`).split('\n')[0];
  sql(`insert into public.collection_items (collection_id, discovery_id) values ('${col}', '${d1}')`);
  const priv = sql(`insert into public.collections (owner, title, is_public) values ('${memberId}', 'Private notes', false) returning id`).split('\n')[0];

  // 1. Nothing picked: nothing shown.
  await go(V, '/#', 4000);
  check('with nothing picked, the home page shows no editorial block', (await V.locator('.elobby').count()) === 0);
  await go(V, '/#editorial', 2500);
  check('the editorial page says nothing has been picked yet', /Nothing has been picked yet/.test(await V.locator('#app').textContent()));

  // 2. Picking in Studio.
  await go(A, '/studio.html#editorial', 3000);
  const add = async (section, ref, note, extra = async () => {}) => {
    await A.selectOption('#eform [name=section]', section); await wait(150);
    await A.fill('#eform [name=ref]', ref); await A.fill('#eform [name=note]', note); await extra();
    await A.click('#eform button[type=submit]'); await wait(1200);
    return A.locator('#esay').textContent();
  };
  let r = await add('discovery_week', BASE + '/#d-' + d1, 'A real plan from a real garden, a century old.');
  check('Discovery of the Week takes a find’s link', /Added/.test(r), r);
  check('…and lasts a week', sql("select round(extract(epoch from ends_at - starts_at) / 86400) from public.editorial_picks where section='discovery_week'") === '7');
  r = await add('sounds', '#d-00000000-0000-0000-0000-000000000000', 'Should not work.');
  check('a find that doesn’t exist (or isn’t published) can’t be picked', /isn’t published|wasn’t found/.test(r), r);
  r = await add('forgotten_worlds', 'Googie', 'Space-age diners and the optimism of the 1950s.');
  check('Forgotten Worlds takes an aesthetic', /Added/.test(r), r);
  r = await add('forgotten_worlds', 'Not An Aesthetic', 'No.');
  check('an aesthetic that isn’t on the site is refused', /isn’t in the aesthetics list/.test(r), r);
  await A.selectOption('#eform [name=section]', 'through_their_eyes'); await wait(150);
  r = await add('through_their_eyes', BASE + '/#c-' + priv, 'Private.', async () => A.selectOption('#eform [name=target]', 'collection'));
  check('a private collection can’t be picked', /isn’t public/.test(r), r);
  r = await add('through_their_eyes', BASE + '/#c-' + col, 'Mae’s eye for garden paths.', async () => A.selectOption('#eform [name=target]', 'collection'));
  check('Through Their Eyes takes a public collection', /Added/.test(r), r);
  r = await add('through_their_eyes', '@ed_quiet', 'Private member.', async () => A.selectOption('#eform [name=target]', 'member'));
  check('a member with a private profile can’t be picked', /isn’t public/.test(r), r);
  const tomorrow = new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);
  r = await add('hidden_gems', 'Grandmacore', 'Scheduled for later.', async () => { await A.selectOption('#eform [name=target]', 'aesthetic'); await A.fill('#eform [name=ref]', 'Grandmacore'); await A.fill('#eform [name=starts]', tomorrow); });
  check('a pick can be scheduled for later', /Added/.test(r) && /Scheduled/.test(await A.locator('main').textContent()), r);
  check('it’s all in the activity log', Number(sql("select count(*) from public.audit_log where action='editorial.insert'")) >= 4);
  await A.screenshot({ path: SHOTS + '/ed-studio.png', fullPage: true });

  // 3. Who can do what.
  check('members can’t pick', /^4\d\d/.test(await rest(M, 'editorial_picks', { method: 'POST', body: { section: 'forgotten_worlds', target: 'aesthetic', aesthetic: 'goth', aesthetic_title: 'Goth' } })));
  check('picks can only be read through the public list', /^4\d\d|^200 \[\]/.test(await rest(null, 'editorial_picks')));

  // 4. What people see.
  await go(V, '/#', 5000);
  const home = await V.locator('.elobby').textContent().catch(() => '');
  check('the home page shows From the editors with the Discovery of the Week and its note', /From the editors/.test(home) && /Discovery of the Week/.test(home) && /A 1920s cottage garden plan/.test(home) && /a century old/.test(home), home.replace(/\s+/g, ' ').slice(0, 300));
  await V.screenshot({ path: SHOTS + '/ed-home.png', fullPage: true });
  await go(V, '/#editorial', 4000);
  const ed = await V.locator('#esecs').textContent();
  check('the editorial page shows each section that has picks', /Forgotten Worlds/.test(ed) && /Googie/.test(ed) && /Through Their Eyes/.test(ed) && /Gardens I keep coming back to/.test(ed) && /A collection by Mae/.test(ed), ed.replace(/\s+/g, ' ').slice(0, 300));
  check('sections with nothing live aren’t shown (Hidden Gems is scheduled; Sounds is empty)', !/Hidden Gems/.test(ed) && !/Sounds from the Rabbit Hole/.test(ed));
  await V.screenshot({ path: SHOTS + '/ed-page.png', fullPage: true });
  await go(M, '/#discover', 3000);
  check('Discover has an Editorial tab', (await M.locator('.dtabs a[href="#editorial"]').count()) === 1);

  // 5. Things that stop showing.
  sql(`update public.collections set is_public=false where id='${col}'`);
  check('a collection made private stops showing', !/Gardens I keep/.test(await rest(null, 'rpc/editorial_now', { method: 'POST', body: {} })));
  sql(`update public.collections set is_public=true where id='${col}'`);
  sql(`update public.discoveries set status='removed' where id='${d1}'`);
  check('a find that’s taken down stops showing', !/cottage garden plan/.test(await rest(null, 'rpc/editorial_now', { method: 'POST', body: {} })));
  sql(`update public.discoveries set status='published' where id='${d1}'`);
  await go(A, '/studio.html#editorial', 3000);
  await A.locator('.epick', { hasText: 'Googie' }).locator('[data-eend]').click(); await A.waitForSelector('#esay.ok');
  check('“End now” takes a pick off the site', !/Googie/.test(await rest(null, 'rpc/editorial_now', { method: 'POST', body: {} })));
  A.once('dialog', d => d.accept());
  await A.locator('.epick', { hasText: 'Googie' }).locator('[data-edel]').click(); await wait(1200);
  check('a pick can be removed', sql("select count(*) from public.editorial_picks where aesthetic='googie'") === '0');

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  sql("delete from public.editorial_picks; update public.site_settings set value='3' where key='daily_submissions_new'");
  sql(`delete from public.submissions where user_id in ('${adminId}','${memberId}')`);
  sql(`delete from public.discoveries where origin='community' and discovered_by in ('${adminId}','${memberId}')`);
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
