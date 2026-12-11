// End-to-end test of Open Archives (migration 0013): requests for real gaps, recommending them
// to matching members, answering through Contribute, and filling them. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'oa-test-88', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'oa-test-88');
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
const notes = (id, kind) => Number(sql(`select count(*) from public.notifications where user_id='${id}'${kind ? ` and kind='${kind}'` : ''}`));


(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','submissions_paused','admin_requires_mfa')");
  sql("update public.site_settings set value='true' where key='auto_publish_paused'");
  sql("update public.site_settings set value='50' where key='daily_submissions_new'");
  sql("delete from public.open_archive_requests; delete from public.notifications; delete from public.recognitions; delete from public.submissions; delete from public.discoveries where origin='community'");
  const adminId = await makeUser('oaa@example.test', 'ar_admin'), memberId = await makeUser('oam@example.test', 'ar_mae'), otherId = await makeUser('oao@example.test', 'ar_oto');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  sql(`update public.profiles set interests='{architecture}', onboarded_at=now() where id='${memberId}'`);
  sql(`update public.profiles set onboarded_at=now() where id='${otherId}'`);
  sql(`insert into public.aesthetic_marks (user_id, aesthetic, title, kind) values ('${otherId}', 'cottagecore', 'Cottagecore', 'follow')`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [A, M, O, V] = await Promise.all([1, 2, 3, 4].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [O, 'other'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[A, 'oaa'], [M, 'oam'], [O, 'oao']]) await signIn(p, e + '@example.test');

  // 1. Studio: real gaps, and posting a request.
  await go(A, '/studio.html#archives', 3000);
  await A.waitForSelector('#oaform');
  const gaps = await A.locator('main table').first().textContent().catch(() => '');
  const ccFollow = sql("select count(*) from public.aesthetic_marks where aesthetic='cottagecore' and kind='follow'");
  check('Studio suggests real gaps: aesthetics people follow, with their counts', new RegExp('Cottagecore\\s*' + ccFollow + '\\s*\\d+\\s*0').test(gaps), ccFollow + ' followers · ' + gaps.slice(0, 160));
  await A.click('[data-gap="Cottagecore"]');
  check('“Write a request” fills in the aesthetic', (await A.inputValue('#oaform [name=aesthetic]')) === 'Cottagecore');
  await A.fill('#oaform [name=title]', 'Historical photos of English cottage gardens');
  await A.fill('#oaform [name=detail]', 'Before 1950, with the photographer named.');
  await A.selectOption('#oaform [name=wants]', 'upload'); await A.selectOption('#oaform [name=interest]', 'nature'); await A.selectOption('#oaform [name=priority]', '1');
  await A.click('#oaform button[type=submit]'); await A.waitForSelector('text=Posted.');
  check('the request is saved, with who posted it', sql(`select aesthetic || '|' || wants || '|' || interest || '|' || priority || '|' || (created_by='${adminId}') from public.open_archive_requests`) === 'cottagecore|upload|nature|1|true');
  await A.fill('#oaform [name=aesthetic]', 'Not An Aesthetic'); await A.fill('#oaform [name=title]', 'Something here');
  await A.click('#oaform button[type=submit]'); await wait(600);
  check('an aesthetic that isn’t on the site is refused', /isn’t in the aesthetics list/.test(await A.locator('#oaform .say').textContent()));
  await A.fill('#oaform [name=aesthetic]', 'Googie'); await A.fill('#oaform [name=title]', 'Period reviews of Googie diners');
  await A.selectOption('#oaform [name=wants]', 'link'); await A.selectOption('#oaform [name=interest]', 'architecture');
  await A.click('#oaform button[type=submit]'); await A.waitForSelector('#oaform .say.ok');
  const googie = sql("select id from public.open_archive_requests where aesthetic='googie'"), cottage = sql("select id from public.open_archive_requests where aesthetic='cottagecore'");
  check('it’s in the activity log', Number(sql("select count(*) from public.audit_log where action='archive_request.insert'")) >= 2);
  await A.screenshot({ path: SHOTS + '/oa-studio.png', fullPage: true });

  // 2. Only admins manage requests.
  check('members can’t post requests', /^4\d\d/.test(await rest(M, 'open_archive_requests', { method: 'POST', body: { aesthetic: 'googie', aesthetic_title: 'Googie', title: 'My own request' } })));
  check('members can’t change requests', /^200 \[\]/.test(await rest(M, 'open_archive_requests?id=eq.' + googie, { method: 'PATCH', body: { priority: 1 } })) && sql(`select priority from public.open_archive_requests where id='${googie}'`) === '2');
  check('members can’t mark a request filled', /^4\d\d/.test(await rest(M, 'rpc/fulfil_archive_request', { method: 'POST', body: { req: googie, sub: googie, reason: 'Me, me, me' } })));
  check('members can’t see the gap figures', /^4\d\d/.test(await rest(M, 'rpc/archive_gaps', { method: 'POST', body: {} })));
  check('an admin can’t mark one filled without a contribution', /Mark as filled/.test(await rest(A, 'open_archive_requests?id=eq.' + googie, { method: 'PATCH', body: { status: 'fulfilled' } })));

  // 3. Everyone sees open requests; matching ones first.
  await go(V, '/#archives', 2500);
  const vis = await V.locator('#app').textContent();
  check('visitors see the open requests and are asked to sign in to answer', /English cottage gardens/.test(vis) && /Googie diners/.test(vis) && /Sign in to answer/.test(vis));
  check('visitors get no “For you” section', !(/For you/.test(vis)));
  await go(M, '/#archives', 2500);
  const forM = await M.locator('.oalist').first().textContent();
  check('a member who likes architecture sees the Googie request first, saying why', /Googie diners/.test(forM) && /You like architecture/.test(forM) && !/cottage gardens/.test(forM), forM);
  check('the Open Archives tab is next to Contribute’s other tabs', (await M.locator('.dtabs a[aria-current="page"]').textContent()) === 'Open Archives');
  await M.screenshot({ path: SHOTS + '/oa-page.png', fullPage: true });
  await go(O, '/#archives', 2500);
  check('a member who follows Cottagecore sees that one first', /You follow Cottagecore/.test(await O.locator('.oalist').first().textContent()));
  await go(M, '/#discover', 4000);
  const strip = await M.locator('.oastrip').textContent().catch(() => '');
  check('Discover → For you shows matching requests', /Open Archives for you/.test(strip) && /Googie diners/.test(strip) && !/cottage gardens/.test(strip), strip);
  sql(`update public.profiles set personalize=false where id='${memberId}'`);
  await M.reload(); await wait(1500); await go(M, '/#discover', 4000);
  check('…but not when the member turned personalising off', (await M.locator('.oastrip').count()) === 0);
  sql(`update public.profiles set personalize=true where id='${memberId}'`);
  await M.reload(); await wait(1500);
  await go(V, '/#t-cottagecore', 5000);
  const poa = await V.locator('.poa').textContent().catch(() => '');
  check('the aesthetic’s page shows its open request', /Open Archives: Historical photos of English cottage gardens/.test(poa), poa);

  // 4. Answering a request.
  await go(M, '/#contribute/archive/' + googie, 3000);
  await M.waitForSelector('#cf');
  const banner = await M.locator('#app .say.info').first().textContent();
  check('the form says which request it answers', /Answering an Open Archives request for Googie/.test(banner) && /Period reviews/.test(banner));
  check('the aesthetic and kind are filled in', /Googie/.test(await M.locator('#chosen').textContent()) && await M.isChecked('#cf [name=kind][value=link]'));
  await M.fill('#cf [name=url]', 'https://example.org/googie-review-1958');
  await M.fill('#cf [name=title]', 'A 1958 newspaper review of a Googie coffee shop');
  await M.check('#cf [name=declaration]');
  await M.click('#cf button[type=submit]'); await M.waitForFunction(() => location.hash === '#contribute/mine', null, { timeout: 15000 });
  const subId = sql(`select id from public.submissions where user_id='${memberId}'`);
  check('the contribution is linked to the request', sql(`select archive_id from public.submissions where id='${subId}'`) === googie);
  check('“Your contributions” says it answers a request', /Answers an Open Archives request/.test(await M.locator('.sublist').textContent()));
  const noAes = await call(M, 'submit', { kind: 'link', relationship: 'personal_expression', declaration: true, aesthetics: ['Cottagecore'], title: 'Wrong place', url: 'https://example.org/wrong-place', archive_id: googie });
  check('an answer must keep the request’s aesthetic', noAes.http === 400 && /Keep Googie/.test(noAes.error), noAes.error);
  const bogus = await call(M, 'submit', { kind: 'link', relationship: 'personal_expression', declaration: true, aesthetics: ['Googie'], title: 'Bogus', url: 'https://example.org/bogus', archive_id: '00000000-0000-0000-0000-000000000000' });
  check('a request that doesn’t exist is refused', bogus.http === 400 && /wasn’t found/.test(bogus.error));

  // 5. Review and filling.
  await go(A, '/studio.html#review', 3000);
  check('Review shows that it answers a request', /Answers\s*An Open Archives request/.test(await A.locator('.queue').textContent()));
  await go(A, '/studio.html#archives', 3000);
  check('a waiting answer can’t fill the request yet', (await A.locator('[data-fill]').count()) === 0 && /Waiting for review/.test(await A.locator('.oareq').first().textContent() + await A.locator('.oareq').nth(1).textContent()));
  const pub = await call(A, 'review', { id: subId, decision: 'publish' });
  await go(A, '/studio.html#archives', 3000);
  A.once('dialog', d => d.accept('Exactly the kind of period source we needed.'));
  await A.click('[data-fill="' + subId + '"]'); await A.waitForSelector('text=Filled. The contributor');
  check('the request is filled by that contribution', sql(`select status || '|' || (filled_by='${memberId}') || '|' || (filled_submission='${subId}') from public.open_archive_requests where id='${googie}'`) === 'fulfilled|true|true');
  check('the contributor gets an Open Archives recognition', sql(`select kind || '|' || aesthetic || '|' || reason from public.recognitions where user_id='${memberId}'`) === 'archive|googie|Exactly the kind of period source we needed.');
  check('…and a notification', /filled an Open Archives request for Googie/.test(sql(`select string_agg(title, ' ## ') from public.notifications where user_id='${memberId}' and kind='recognition'`)));
  check('filling it again is refused', /isn’t open/.test(await rest(A, 'rpc/fulfil_archive_request', { method: 'POST', body: { req: googie, sub: subId, reason: 'Twice over' } })));
  await go(V, '/#u-ar_mae', 3000);
  check('the profile shows it, with the reason', /Filled an Open Archives request · Googie/.test(await V.locator('.recs').textContent().catch(() => '')));
  await go(V, '/#archives', 2500);
  const filled = await V.locator('.oa.fulfilled').textContent().catch(() => '');
  check('the public list shows who filled it and links to what they shared', /Filled by @ar_mae/.test(filled) && (await V.locator('.oa.fulfilled a[href="#d-' + pub.discovery_id + '"]').count()) === 1, filled);
  await V.screenshot({ path: SHOTS + '/oa-filled.png', fullPage: true });
  sql(`update public.profiles set is_public=false where id='${memberId}'`);
  check('a private profile isn’t named on a filled request', /"filled_by_username":null/.test(await rest(null, 'rpc/archive_requests', { method: 'POST', body: {} })));
  sql(`update public.profiles set is_public=true where id='${memberId}'`);
  await go(A, '/studio.html#archives', 3000);
  const answered = await call(M, 'submit', { kind: 'link', relationship: 'personal_expression', declaration: true, aesthetics: ['Googie'], title: 'Late answer', url: 'https://example.org/late-answer', archive_id: googie });
  check('a filled request takes no more answers', answered.http === 400 && /already been closed or filled/.test(answered.error));

  // 6. Closing, reopening and deleting.
  A.once('dialog', d => d.accept('We found enough elsewhere.'));
  await A.locator('.oareq', { hasText: 'cottage gardens' }).locator('[data-close]').click(); await A.waitForSelector('text=Closed.');
  check('closing hides it from the public list', !/cottage gardens/.test(await rest(null, 'rpc/archive_requests', { method: 'POST', body: {} })));
  A.once('dialog', d => d.accept());
  await A.locator('.oareq', { hasText: 'cottage gardens' }).locator('[data-reopen]').click(); await A.waitForSelector('text=Reopened.');
  check('reopening brings it back', /cottage gardens/.test(await rest(null, 'rpc/archive_requests', { method: 'POST', body: {} })));
  await go(A, '/studio.html#overview', 2500);
  check('the Studio overview counts requests', /1\s*Open Archives requests open/.test(await A.locator('main').textContent()) && /1\s*Open Archives requests filled/.test(await A.locator('main').textContent()));
  await go(A, '/studio.html#archives', 3000);
  A.once('dialog', d => d.accept());
  await A.locator('.oareq', { hasText: 'Googie diners' }).locator('[data-delreq]').click(); await A.waitForSelector('text=Deleted.');
  check('deleting a request keeps the contribution but removes its recognition', sql(`select count(*) from public.submissions where id='${subId}' and archive_id is null`) === '1' && sql(`select count(*) from public.recognitions where user_id='${memberId}'`) === '0');

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  // Leave the stack as other tests expect it.
  sql("update public.site_settings set value='3' where key='daily_submissions_new'");
  sql("delete from public.open_archive_requests");
  sql(`delete from public.aesthetic_marks where user_id in ('${adminId}','${memberId}','${otherId}')`);
  sql(`delete from public.submissions where user_id in ('${adminId}','${memberId}','${otherId}')`);
  sql(`delete from public.discoveries where origin='community' and discovered_by in ('${adminId}','${memberId}','${otherId}')`);
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
