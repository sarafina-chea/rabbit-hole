// End-to-end test of Phase 6, first part (migration 0012): following contributors, recognition
// (founding and featured contributors) and notifications. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'p6-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'p6-test-77');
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
  sql("delete from public.notifications; delete from public.recognitions; delete from public.member_follows; delete from public.page_suggestions; delete from public.aesthetic_page_revisions; delete from public.aesthetic_pages where aesthetic='cottagecore'; delete from public.submissions; delete from public.discoveries where origin='community'");
  const adminId = await makeUser('p6a@example.test', 'founder_s'), memberId = await makeUser('p6m@example.test', 'mae_s'), otherId = await makeUser('p6o@example.test', 'oto_s');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  sql(`update public.profiles set display_name='Mae' where id='${memberId}'`);
  sql(`insert into public.aesthetic_pages (aesthetic, title, facts) values ('cottagecore', 'Cottagecore', '[{\"text\":\"Cottagecore grew popular online around 2018.\",\"kind\":\"interpretation\",\"by\":\"oto_s\"}]')`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [A, M, O, V] = await Promise.all([1, 2, 3, 4].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [O, 'other'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[A, 'p6a'], [M, 'p6m'], [O, 'p6o']]) await signIn(p, e + '@example.test');

  // 1. Contributions: live, sent back, not published.
  const s1 = await call(M, 'submit', { ...base, kind: 'link', title: 'Seed library zine', url: 'https://example.org/seed-zine' });
  const s2 = await call(M, 'submit', { ...base, kind: 'link', title: 'Bread oven plans', url: 'https://example.org/oven' });
  const s3 = await call(M, 'submit', { ...base, kind: 'link', title: 'Random shop', url: 'https://example.org/shop' });
  check('sending something doesn’t notify anyone yet', notes(memberId) === 0 && notes(adminId) === 0);
  const pub = await call(A, 'review', { id: s1.id, decision: 'publish' });
  const discId = pub.discovery_id;
  await call(A, 'review', { id: s2.id, decision: 'changes', message: 'Please add who drew the plans.' });
  await call(A, 'review', { id: s3.id, decision: 'reject', message: 'This is a shop, not a find.' });
  const mine = sql(`select string_agg(title || ' | ' || coalesce(body,'') || ' | ' || coalesce(link,''), ' ## ' order by id) from public.notifications where user_id='${memberId}'`);
  check('going live notifies the member, linking to the post', /“Seed library zine” is live/.test(mine) && mine.includes('#d-' + discId), mine);
  check('a change request notifies with the founder’s message', /A change was asked for on “Bread oven plans” \| Please add who drew the plans\./.test(mine));
  check('not publishing notifies with the reason', /“Random shop” wasn’t published \| This is a shop, not a find\./.test(mine));

  // The bell shows how many are new; opening the page reads them.
  await go(M, '/#', 2500);
  check('the bell shows 3 new', (await M.locator('#notifnav .nbadge').textContent()) === '3' && /3 new/.test(await M.getAttribute('#notifnav', 'aria-label')));
  await M.click('#notifnav'); await M.waitForSelector('.nlist');
  check('the notifications page lists them, newest first, marked New', (await M.locator('.nlist li.new').count()) === 3 && /wasn’t published/.test(await M.locator('.nlist li').first().textContent()));
  await M.screenshot({ path: SHOTS + '/p6-notifications.png', fullPage: true });
  check('opening the page marks them read', Number(sql(`select count(*) from public.notifications where user_id='${memberId}' and read_at is null`)) === 0);
  check('…and the bell clears', await M.locator('#notifnav .nbadge').isHidden());

  // 2. Impact: counted per post per day, never naming anyone; your own saves don't count.
  await rest(M, 'saves', { method: 'POST', body: { user_id: memberId, discovery_id: discId } });
  check('saving your own post doesn’t notify you', notes(memberId, 'impact') === 0);
  await rest(O, 'saves', { method: 'POST', body: { user_id: otherId, discovery_id: discId } });
  await rest(O, 'reactions', { method: 'POST', body: { user_id: otherId, discovery_id: discId, kind: 'appreciate' } });
  let imp = sql(`select title || ' | ' || body from public.notifications where user_id='${memberId}' and kind='impact'`);
  check('someone saving and appreciating counts as one person', notes(memberId, 'impact') === 1 && /1 person saved it/.test(imp), imp);
  check('the impact note names nobody', !/oto|founder/i.test(imp));
  await rest(A, 'reactions', { method: 'POST', body: { user_id: adminId, discovery_id: discId, kind: 'new_to_me' } });
  imp = sql(`select body || ' | ' || (read_at is null) from public.notifications where user_id='${memberId}' and kind='impact'`);
  check('a second person updates the same note (still one per day) and makes it new again', notes(memberId, 'impact') === 1 && /^2 people/.test(imp) && /\| (t|true)$/.test(imp), imp);
  await rest(O, 'reactions?user_id=eq.' + otherId + '&discovery_id=eq.' + discId + '&kind=eq.appreciate', { method: 'DELETE' });
  await rest(O, 'reactions', { method: 'POST', body: { user_id: otherId, discovery_id: discId, kind: 'appreciate' } });
  check('taking a reaction back and giving it again doesn’t inflate the count', /^2 people/.test(sql(`select body from public.notifications where user_id='${memberId}' and kind='impact'`)));

  // 3. Privacy of notifications.
  check('others can’t read your notifications', /^200 \[\]/.test(await rest(O, 'notifications?user_id=eq.' + memberId)));
  check('nobody can write notifications directly', /^4\d\d/.test(await rest(M, 'notifications', { method: 'POST', body: { user_id: memberId, kind: 'reviews', title: 'Fake' } })));
  check('you can mark yours read but not rewrite them', /^4\d\d/.test(await rest(M, 'notifications?user_id=eq.' + memberId, { method: 'PATCH', body: { title: 'Changed' } })));

  // 4. Choosing which notifications you get.
  await go(M, '/#settings', 2500);
  await M.waitForSelector('#peopleprefs .nprefs');
  await M.uncheck('#peopleprefs [name=reviews]'); await M.waitForSelector('#peopleprefs .say.ok');
  check('the choice is saved', sql(`select notify->>'reviews' from public.profiles where id='${memberId}'`) === 'false');
  const before = notes(memberId, 'reviews');
  const s4 = await call(M, 'submit', { ...base, kind: 'link', title: 'Another find', url: 'https://example.org/another' });
  await call(A, 'review', { id: s4.id, decision: 'reject', message: 'Not quite right here.' });
  check('with it off, no notification is made', notes(memberId, 'reviews') === before);
  await M.check('#peopleprefs [name=reviews]'); await wait(600);

  // 5. Suggested edits.
  const sg = await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'decade', text: '2010s' });
  await call(A, 'suggest-review', { id: sg.id, decision: 'accept' });
  check('an accepted edit notifies, linking to the page', /accepted.*\| #t-cottagecore/.test(sql(`select title || ' | ' || link from public.notifications where user_id='${memberId}' and kind='edits'`)));

  // 6. Following a contributor.
  await go(O, '/#u-mae_s', 2500);
  await O.waitForSelector('.follow-person');
  check('a profile has a Follow button', (await O.locator('.follow-person').textContent()) === 'Follow');
  await O.click('.follow-person'); await O.waitForSelector('.follow-person[aria-pressed="true"]');
  check('following is saved', sql(`select count(*) from public.member_follows where follower='${otherId}' and followee='${memberId}'`) === '1');
  check('you can’t follow yourself', /^4\d\d/.test(await rest(M, 'member_follows', { method: 'POST', body: { follower: memberId, followee: memberId } })));
  check('nobody sees who follows them', /^200 \[\]/.test(await rest(M, 'member_follows?followee=eq.' + memberId)));
  sql(`update public.profiles set is_public=false where id='${adminId}'`);
  check('private profiles can’t be followed', /^4\d\d/.test(await rest(O, 'member_follows', { method: 'POST', body: { follower: otherId, followee: adminId } })));
  sql(`update public.profiles set is_public=true where id='${adminId}'`);
  check('your own profile has no Follow button', await (async () => { await go(M, '/#u-mae_s', 2500); return (await M.locator('.follow-person').count()) === 0; })());
  await go(O, '/#discover/following', 4000);
  check('Discover → Following shows their new posts', (await O.locator('.fpeople').count()) === 1 && /Seed library zine/.test(await O.locator('.fpeople').textContent()));
  await O.screenshot({ path: SHOTS + '/p6-following.png' });
  await go(O, '/#settings', 2500); await O.waitForSelector('#sppl');
  check('Settings lists people you follow', /Mae/.test(await O.locator('#sppl').textContent()));
  await O.click('#sppl .x'); await O.waitForSelector('#peopleprefs .say.ok');
  check('…and you can stop following there', sql(`select count(*) from public.member_follows where follower='${otherId}'`) === '0');

  // 7. Recognition, given in Studio.
  check('members can’t give recognition', /^4\d\d/.test(await rest(M, 'recognitions', { method: 'POST', body: { user_id: memberId, kind: 'founding', reason: 'Self-awarded!', awarded_by: memberId } })));
  await go(A, '/studio.html#recognition', 2500); await A.waitForSelector('#rform');
  await A.fill('#rform [name=username]', '@mae_s'); await A.fill('#rform [name=aesthetic]', 'Cottagecore');
  await A.fill('#rform [name=reason]', 'Careful, well-sourced finds about rural crafts.');
  const rows = n => A.waitForFunction(k => document.querySelectorAll('main table tbody tr').length === k, n, { timeout: 8000 }).catch(() => {});
  await A.click('#rform button[type=submit]'); await rows(1);
  await A.fill('#rform [name=username]', 'mae_s'); await A.check('#rform [name=kind][value=founding]');
  await A.fill('#rform [name=reason]', 'One of the first people to share here.');
  await A.click('#rform button[type=submit]'); await rows(2);
  check('Studio lists both', (await A.locator('main table tbody tr').count()) === 2);
  await A.fill('#rform [name=username]', 'mae_s'); await A.check('#rform [name=kind][value=founding]'); await A.fill('#rform [name=reason]', 'Again, by mistake.');
  await A.click('#rform button[type=submit]'); await wait(800);
  check('founding contributor is given only once', /already a founding contributor/.test(await A.locator('#rform .say').textContent()));
  await A.screenshot({ path: SHOTS + '/p6-studio-recognition.png', fullPage: true });
  check('the member is notified of both', notes(memberId, 'recognition') === 2);
  check('it’s in the activity log', Number(sql("select count(*) from public.audit_log where action='recognition.awarded'")) >= 2);
  await go(V, '/#u-mae_s', 3000);
  const recs = await V.locator('.recs').textContent().catch(() => '');
  check('visitors see it on the profile, with the reason', /Founding contributor/.test(recs) && /Featured contributor · Cottagecore/.test(recs) && /well-sourced/.test(recs), recs);
  await V.screenshot({ path: SHOTS + '/p6-profile.png' });
  const pressed = await V.evaluate(() => [...document.querySelectorAll('#pcontrib .card > .save, #pcontrib .react button')].map(b => b.getAttribute('aria-pressed') + (b.classList.contains('on') ? ':on' : '')));
  check('a visitor’s Save and reaction buttons on shared posts start switched off', pressed.length >= 3 && pressed.every(x => x === 'false'), pressed.join(','));
  await go(V, '/#t-cottagecore', 5000);
  check('the aesthetic page names its featured contributors', /Featured contributors: Mae/.test(await V.locator('.pfeatured').textContent().catch(() => '')));
  sql(`update public.profiles set is_public=false where id='${memberId}'`);
  check('a private profile’s recognition isn’t shown to others', /^200 \[\]/.test(await rest(null, 'rpc/featured_contributors', { method: 'POST', body: { slug: 'cottagecore' } })));
  sql(`update public.profiles set is_public=true where id='${memberId}'`);
  await go(A, '/studio.html#recognition', 2500);
  A.once('dialog', d => d.accept());
  await A.locator('[data-del]').first().click(); await A.waitForSelector('text=Removed.');
  check('removing it in Studio takes it away', sql(`select count(*) from public.recognitions where user_id='${memberId}'`) === '1');

  // 8. Data export includes the new things.
  await go(M, '/#settings', 2500);
  const [dl] = await Promise.all([M.waitForEvent('download'), M.click('#export')]).catch(() => [null]);
  const out = dl ? JSON.parse(fs.readFileSync(await dl.path(), 'utf8')) : {};
  check('your data export includes notifications, recognition and suggested edits', Array.isArray(out.notifications) && out.notifications.length > 0 && Array.isArray(out.recognition) && Array.isArray(out.suggested_edits) && Array.isArray(out.people_you_follow));

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  // Leave the stack as other tests expect it.
  sql("update public.site_settings set value='3' where key='daily_submissions_new'");
  sql(`delete from public.submissions where user_id in ('${adminId}','${memberId}','${otherId}')`);
  sql(`delete from public.discoveries where origin='community' and discovered_by in ('${adminId}','${memberId}','${otherId}')`);
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
