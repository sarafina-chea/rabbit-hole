// End-to-end test of the beta tools (migration 0018): members' feedback, the founder's replies,
// and the real numbers in Studio → Beta. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'bt-test-55', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}', onboarded_at=now() where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'bt-test-55');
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

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','admin_requires_mfa')");
  sql("delete from public.feedback");
  const adminId = await makeUser('bta@example.test', 'bt_admin'), memberId = await makeUser('btm@example.test', 'bt_mae'), otherId = await makeUser('bto@example.test', 'bt_oto');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [A, M, O, V] = await Promise.all([1, 2, 3, 4].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [O, 'other'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  A.on('dialog', d => d.accept());
  for (const [p, e] of [[A, 'bta'], [M, 'btm'], [O, 'bto']]) await signIn(p, e + '@example.test');

  // 1. Visitors.
  await go(V, '/#t-cottagecore', 4000);
  check('visitors don’t see the Feedback tab', !(await V.locator('#fbtab').isVisible().catch(() => false)));
  await go(V, '/#feedback', 2500);
  check('visitors opening #feedback are sent to sign in', /#signin/.test(V.url()));
  const vins = await rest(null, 'feedback', { method: 'POST', body: { user_id: memberId, kind: 'idea', message: 'Pretending to be someone.' } });
  check('visitors can’t send feedback through the database', /^4/.test(vins), vins);

  // 2. A member sends feedback from the corner tab.
  await go(M, '/#t-cottagecore', 4000);
  check('members see the Feedback tab', await M.locator('#fbtab').isVisible());
  await M.click('#fbtab'); await M.waitForSelector('#fbf'); await wait(600);
  check('the tab hides on the feedback page itself', !(await M.locator('#fbtab').isVisible()));
  await M.fill('#fbf [name=message]', 'hm'); await M.click('#fbf button[type=submit]'); await wait(500);
  check('a too-short message is refused with a reason', /at least a few words/.test(await M.locator('#fbf .say').textContent()));
  await M.check('#fbf input[value=problem]'); await M.fill('#fbf [name=message]', 'The map is hard to read on my phone.');
  await M.click('#fbf button[type=submit]'); await wait(2000);
  check('sending thanks the member', /Thank you/.test(await M.locator('#fbf .say').textContent()));
  check('it’s stored with its kind and the page they were on', sql(`select kind || ' ' || page || ' ' || status from public.feedback where user_id='${memberId}'`) === 'problem #t-cottagecore new');
  check('their earlier feedback is listed, marked Sent', /The map is hard to read/.test(await M.locator('.fblist').textContent()) && /Sent/.test(await M.locator('.fblist').textContent()));
  await M.uncheck('#fbf [name=page]'); await M.fill('#fbf [name=message]', 'I love the trails.'); await M.check('#fbf input[value=praise]');
  await M.click('#fbf button[type=submit]'); await wait(2000);
  check('leaving the page box unticked sends no page', sql(`select page is null from public.feedback where user_id='${memberId}' and kind='praise'`) === 't');
  check('it’s logged', sql(`select count(*) from public.audit_log where action='feedback.insert' and actor='${memberId}'`) === '2');

  // 3. What members can't do.
  const peek = await rest(O, 'feedback?select=message');
  check('other members can’t read it', peek === '200 []', peek);
  const fid = sql(`select id from public.feedback where user_id='${memberId}' and kind='problem'`);
  const self = await rest(M, 'feedback?id=eq.' + fid, { method: 'PATCH', body: { status: 'done', reply: 'Fixed!' } });
  check('a member can’t mark or answer their own feedback', sql(`select status || ' ' || coalesce(reply, '-') from public.feedback where id='${fid}'`) === 'new -', self);
  const fake = await rest(O, 'feedback', { method: 'POST', body: { user_id: memberId, kind: 'idea', message: 'Sent in someone else’s name.' } });
  check('no one can send feedback in someone else’s name', /^4/.test(fake), fake);
  const nums = await rest(M, 'rpc/beta_numbers', { method: 'POST', body: {} });
  check('members can’t read the beta numbers', /Not allowed/.test(nums), nums);
  sql(`insert into public.feedback (user_id, kind, message) select '${otherId}', 'idea', 'Idea number ' || g from generate_series(1, 10) g`);
  const eleventh = await rest(O, 'feedback', { method: 'POST', body: { user_id: otherId, kind: 'idea', message: 'One more idea today.' } });
  check('at most 10 a day per member', /a lot of feedback today/.test(eleventh), eleventh);
  sql(`update public.user_roles set suspended=true where user_id='${otherId}'`); sql(`delete from public.feedback where user_id='${otherId}'`);
  const susp = await rest(O, 'feedback', { method: 'POST', body: { user_id: otherId, kind: 'idea', message: 'Suspended but trying.' } });
  check('suspended members can’t send feedback', /suspended/.test(susp), susp);
  sql(`update public.user_roles set suspended=false where user_id='${otherId}'`);

  // 4. Studio → Beta: the numbers are real.
  await go(A, '/studio.html#beta', 4500);
  const st = (await A.locator('main').textContent()).replace(/\s+/g, ' ');
  const members = sql('select count(*) from auth.users');
  check('Studio → Beta shows the real member count', new RegExp('People ' + members + ' ?members').test(st), st.slice(0, 300));
  check('…the waiting feedback', /2 ?new feedback/.test(st));
  check('…how long decisions take, in words', /decided in the last 30 days|No contributions decided/.test(st));
  check('…and the database size against the free limit', /Database: [\d.]+ (MB|KB) of 500 MB \([\d.]+%\)/.test(st), (st.match(/Database:[^.]*\./) || [''])[0]);
  check('…saying Vercel usage isn’t visible here, rather than guessing', /which Studio can’t read/.test(st));
  await A.screenshot({ path: SHOTS + '/beta-studio.png', fullPage: true });

  // 5. Replying, marking, deleting.
  const item = A.locator('article.fbitem', { hasText: 'hard to read on my phone' });
  check('feedback shows who sent it and from which page', /@bt_mae/.test(await item.textContent()) && /#t-cottagecore/.test(await item.textContent()));
  await item.locator('[name=reply]').fill('Thanks! A bigger map is coming.'); await item.locator('[data-f=reply]').click(); await wait(2000);
  check('a reply is saved, and marks it read', sql(`select status || ' ' || reply || ' ' || (replied_at is not null)::text from public.feedback where id='${fid}'`) === 'read Thanks! A bigger map is coming. true');
  check('the member is notified of the reply', sql(`select title from public.notifications where user_id='${memberId}' order by created_at desc limit 1`) === 'The founder replied to your feedback');
  await go(M, '/#feedback', 3000);
  check('the member sees the reply under their feedback', /The founder replied.*A bigger map is coming/.test((await M.locator('.fblist').textContent()).replace(/\s+/g, ' ')));
  await go(A, '/studio.html#beta', 4000);
  await A.selectOption('#ff [name=only]', 'read'); await A.click('#ff button'); await wait(2500);
  await A.locator('article.fbitem', { hasText: 'hard to read' }).locator('[data-f=done]').click(); await wait(2000);
  check('Mark as done', sql(`select status from public.feedback where id='${fid}'`) === 'done');
  check('marking is logged', sql(`select count(*) from public.audit_log where action in ('feedback.read','feedback.done') and target_id='${fid}'`) === '2');
  await A.selectOption('#ff [name=only]', 'new'); await A.click('#ff button'); await wait(2500);
  await A.locator('article.fbitem', { hasText: 'I love the trails' }).locator('[data-f=delete]').click(); await wait(2000);
  check('Delete removes it', sql(`select count(*) from public.feedback where user_id='${memberId}' and kind='praise'`) === '0');

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
