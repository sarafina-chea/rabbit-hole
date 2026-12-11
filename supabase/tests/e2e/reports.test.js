// End-to-end test of reports and copyright takedowns (migration 0009): reporting from cards
// and discovery pages, copyright notices without an account, hiding after several reports,
// Studio → Reports (take down, keep, put back), disputes, strikes and limits.
// Needs the local test stack (README.md), including the storage stand-in in server.js.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', SHOTS = __dirname + '/shots';
const STORE = process.env.RH_STORAGE_DIR || '/tmp/rh-test-storage';
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra ? String(extra).slice(0, 220) : ''); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = async (pg, p) => { await pg.goto('about:blank'); await pg.goto(BASE + p); };
fs.mkdirSync(SHOTS, { recursive: true });

async function makeUser(email, username) {
  sql(`delete from auth.users where email='${email}'`);
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'report-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'report-test-77');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
const token = page => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k)))).access_token);
const call = async (page, action, body) => {
  const t = page ? await token(page) : null;
  const r = await fetch(BASE + '/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(body) });
  return { ...(await r.json().catch(() => ({}))), http: r.status };
};
const rest = async (page, p) => {
  const t = page ? await token(page) : null;
  const r = await fetch(BASE + '/rest/v1/' + p, { headers: { apikey: keys.anon, ...(t ? { Authorization: 'Bearer ' + t } : {}) } });
  return r.status + ' ' + (await r.text());
};
const notice = { work: 'This is my photograph of my living room, taken in 2019.', name: 'Pat Owner', email: 'pat@example.test', signature: 'Pat Owner', good_faith: true, accurate: true };
const base = { relationship: 'personal_expression', declaration: true };

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','submissions_paused','uploads_paused','admin_requires_mfa')");
  sql("update public.site_settings set value='2' where key='strike_limit'");
  sql("delete from public.reports; delete from public.submissions; delete from public.discoveries where origin='community'");
  fs.rmSync(STORE, { recursive: true, force: true });
  const adminId = await makeUser('rep1@example.test', 'founder_r'), posterId = await makeUser('rep2@example.test', 'poster_r');
  const r3 = await makeUser('rep3@example.test', 'ash_r'), r4 = await makeUser('rep4@example.test', 'bea_r'), r5 = await makeUser('rep5@example.test', 'cy_r');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  const [A, P, R3, R4, R5, V] = await Promise.all([1, 2, 3, 4, 5, 6].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [P, 'poster'], [R3, 'r3'], [R4, 'r4'], [R5, 'r5'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  await go(V, '/');
  const png = await V.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 800, height: 600 }), g = c.getContext('2d');
    g.fillStyle = '#c96'; g.fillRect(0, 0, 800, 600); g.fillStyle = '#345'; g.fillRect(200, 150, 400, 300);
    return c.toDataURL('image/png').split(',')[1];
  });
  for (const [p, e] of [[A, 'rep1'], [P, 'rep2'], [R3, 'rep3'], [R4, 'rep4'], [R5, 'rep5']]) await signIn(p, e + '@example.test');

  // 1. Something to report: the poster shares a picture and two links; the founder publishes them.
  const pic = await call(P, 'submit', { ...base, kind: 'upload', title: 'Living room find', rights_basis: 'found', url: 'https://www.pinterest.com/pin/1/', aesthetics: ['Mid-Century Modern'], file: { data: png, type: 'image/png' } });
  const l1 = await call(P, 'submit', { ...base, kind: 'link', title: 'Chair shop', url: 'https://example.org/chairs', aesthetics: ['Mid-Century Modern'] });
  const l2 = await call(P, 'submit', { ...base, kind: 'link', title: 'Lamp page', url: 'https://example.org/lamps', aesthetics: ['Mid-Century Modern'] });
  for (const s of [pic, l1, l2]) await call(A, 'review', { id: s.id, decision: 'publish' });
  const disc = id => sql(`select discovery_id from public.submissions where id='${id}'`);
  const [dPic, dL1, dL2] = [disc(pic.id), disc(l1.id), disc(l2.id)];
  const picPath = sql(`select file_path from public.submissions where id='${pic.id}'`);
  check('setup: three published posts', !!(dPic && dL1 && dL2), [dPic, dL1, dL2].join(','));

  // 2. A member reports from the discovery page.
  await go(R3, '/#d-' + dL1); await R3.waitForSelector('#dreport');
  await R3.click('#dreport'); await R3.waitForSelector('#reportbox[open]');
  check('the report box lists reasons and the copyright route', (await R3.locator('#reportbox [name=reason]').count()) === 9 && await R3.locator('#reportbox #gocr').isVisible());
  await R3.click('#rsend'); await wait(300);
  check('a reason is required', /Choose what/.test(await R3.locator('#reportbox .say').textContent()));
  await R3.check('#reportbox [name=reason][value=spam]'); await R3.fill('#reportbox [name=details]', 'Just an ad for a shop.');
  await R3.screenshot({ path: SHOTS + '/report-box.png' });
  await R3.click('#rsend'); await R3.waitForSelector('#reportbox h2:has-text("Thank you")');
  check('the report is stored, with who shared it', sql(`select reason||'|'||status||'|'||(target_user='${posterId}')||'|'||(reporter_id='${r3}') from public.reports where discovery_id='${dL1}'`) === 'spam|open|true|true');
  check('reporting the same thing twice is refused', (await call(R3, 'report', { discovery_id: dL1, reason: 'spam' })).http === 409);
  check('"something else" needs a few words', (await call(R4, 'report', { discovery_id: dL1, reason: 'other' })).http === 400);
  check('visitors must sign in to report', (await call(null, 'report', { discovery_id: dL1, reason: 'spam' })).http === 401);
  await go(V, '/#d-' + dL1); await V.waitForSelector('#dreport'); await V.click('#dreport'); await V.waitForSelector('#reportbox[open]');
  check('visitors are asked to sign in, and offered the copyright notice', /sign in/.test(await V.locator('#reportbox').textContent()) && await V.locator('#reportbox #gocr').isVisible());
  await V.keyboard.press('Escape');

  // 3. Three different members report the same post: it's hidden until the founder decides.
  for (const p of [R3, R4, R5]) await call(p, 'report', { discovery_id: dL2, reason: 'misinformation', details: 'Wrong decade.' });
  check('three reports from different members hide it', sql(`select status from public.discoveries where id='${dL2}'`) === 'quarantined');
  check('hidden from visitors', /^200 \[\]/.test(await rest(null, `discoveries?select=id&id=eq.${dL2}`)));

  // 4. Nobody but admins can read or decide reports.
  check('members can’t read reports', /^(200 \[\]|4\d\d)/.test(await rest(R3, 'reports?select=*')));
  check('visitors can’t read reports', /^(200 \[\]|4\d\d)/.test(await rest(null, 'reports?select=*')));
  check('members can’t decide reports', (await call(R3, 'resolve', { id: sql(`select id from public.reports where discovery_id='${dL1}'`), decision: 'remove' })).http === 403);

  // 5. A copyright notice, from someone without an account.
  await go(V, '/#copyright/' + dPic); await V.waitForSelector('#crf');
  await V.fill('#crf [name=work]', notice.work); await V.fill('#crf [name=name]', notice.name); await V.fill('#crf [name=email]', notice.email);
  await V.click('#crf button[type=submit]'); await wait(800);
  check('the notice needs both statements and a signature', /good faith/.test(await V.locator('#crf .say').textContent()) && /signature/.test(await V.locator('#crf .say').textContent()));
  await V.check('#crf [name=good_faith]'); await V.check('#crf [name=accurate]'); await V.fill('#crf [name=signature]', notice.signature);
  await V.screenshot({ path: SHOTS + '/copyright-form.png', fullPage: true });
  await V.click('#crf button[type=submit]'); await V.waitForSelector('text=Notice sent');
  check('the notice is stored for the founder', sql(`select kind||'|'||claimant_email||'|'||(reporter_id is null)||'|'||length(ip_hash) from public.reports where discovery_id='${dPic}'`) === 'copyright|pat@example.test|true|64');
  check('the claimant’s email isn’t in the activity log', sql("select count(*) from public.audit_log where details::text like '%pat@example.test%'") === '0');
  check('a bad email is refused', (await call(null, 'copyright', { ...notice, email: 'nope', discovery_id: dPic })).http === 400);

  // 6. Studio → Reports: take the picture down.
  await go(A, '/studio.html#reports'); await A.waitForSelector('article.rep', { timeout: 15000 });
  check('Studio lists what’s waiting', (await A.locator('article.rep').count()) === 5, await A.locator('article.rep').count());
  await A.screenshot({ path: SHOTS + '/studio-reports.png', fullPage: true });
  const crId = sql(`select id from public.reports where discovery_id='${dPic}'`);
  check('the copyright notice shows the claimant and signature', /Pat Owner/.test(await A.locator(`article.rep[data-id="${crId}"]`).textContent()));
  A.once('dialog', d => d.accept());
  await A.locator(`article.rep[data-id="${crId}"] button[data-d=remove]`).click(); await A.waitForSelector('#rsay.ok');
  check('taking down hides the discovery and the post', sql(`select d.status||'|'||s.status||'|'||s.disputable from public.discoveries d join public.submissions s on s.discovery_id=d.id where s.id='${pic.id}'`) === 'removed|removed|true');
  check('the picture left the public bucket', !fs.existsSync(path.join(STORE, 'contrib-public', picPath)) && fs.existsSync(path.join(STORE, 'contrib-pending', picPath)));
  check('the public address no longer works', (await fetch(`${BASE}/storage/v1/object/public/contrib-public/${picPath}`)).status !== 200);

  // 7. The poster sees why, and disputes it.
  await go(P, '/#contribute/mine'); await P.waitForSelector(`.sublist li[data-id="${pic.id}"] .dsp`);
  check('the poster sees it was removed after a copyright notice', /copyright notice/.test(await P.locator(`.sublist li[data-id="${pic.id}"]`).textContent()));
  await P.click(`.sublist li[data-id="${pic.id}"] .dsp`);
  await P.fill('.dispute [name=statement]', 'I photographed this room myself at my grandmother’s house.'); await P.fill('.dispute [name=name]', 'Poster Person');
  await P.click('.dispute button[type=submit]'); await wait(600);
  check('the dispute needs the good-faith tick', /good faith/.test(await P.locator('.dispute .say').textContent()));
  await P.check('.dispute [name=good_faith]'); await P.click('.dispute button[type=submit]'); await P.waitForSelector('text=Dispute sent');
  check('the report is now disputed', sql(`select status||'|'||counter_name from public.reports where id='${crId}'`) === 'disputed|Poster Person');
  check('a post can be disputed only once', (await call(P, 'dispute', { submission_id: pic.id, statement: 'x'.repeat(30), name: 'P', good_faith: true })).http === 409);

  // 8. The founder puts it back.
  await go(A, '/studio.html#reports'); await A.waitForSelector(`article.rep[data-id="${crId}"] button[data-d=restore]`);
  await A.click(`article.rep[data-id="${crId}"] button[data-d=restore]`); await A.waitForSelector('#rsay.ok');
  check('putting it back publishes it again', sql(`select d.status||'|'||s.status from public.discoveries d join public.submissions s on s.discovery_id=d.id where s.id='${pic.id}'`) === 'published|published');
  check('the picture is public again', fs.existsSync(path.join(STORE, 'contrib-public', picPath)) && !fs.existsSync(path.join(STORE, 'contrib-pending', picPath)));

  // 9. Keeping: closes every open report on the item and shows it again.
  const l2rep = sql(`select id from public.reports where discovery_id='${dL2}' limit 1`);
  check('keeping needs an admin', (await call(R3, 'resolve', { id: l2rep, decision: 'keep' })).http === 403);
  await call(A, 'resolve', { id: l2rep, decision: 'keep', note: 'The decade is right.' });
  check('keeping closes all its reports and shows it again', sql(`select status from public.discoveries where id='${dL2}'`) === 'published' && sql(`select count(*) from public.reports where discovery_id='${dL2}' and status='open'`) === '0');

  // 10. Strikes: at the limit (2 in this test), the member can no longer contribute.
  const n1 = await call(null, 'copyright', { ...notice, discovery_id: dL1 });
  const n2 = await call(null, 'copyright', { ...notice, discovery_id: dPic });
  check('more notices are accepted', n1.http === 200 && n2.http === 200);
  const ids = sql(`select string_agg(id::text, ',') from public.reports where kind='copyright' and status='open'`).split(',');
  const first = await call(A, 'resolve', { id: ids[0], decision: 'remove' });
  const second = await call(A, 'resolve', { id: ids[1], decision: 'remove' });
  check('the second copyright takedown reaches the limit', first.http === 200 && !first.restricted && second.restricted === true, JSON.stringify([first, second]));
  check('the member is restricted, and it’s logged', sql(`select restricted from public.user_roles where user_id='${posterId}'`) === 't' && sql(`select count(*) from public.audit_log where action='member.restricted' and target_id='${posterId}'`) === '1');
  check('a restricted member can’t contribute', (await call(P, 'submit', { ...base, kind: 'link', title: 'More', url: 'https://example.org/more', aesthetics: ['Mid-Century Modern'] })).http === 403);
  check('the spam report closed with the takedown', sql(`select status from public.reports where discovery_id='${dL1}' and kind='report'`) === 'removed');

  // 11. Too many notices from one place in a day are refused.
  let got429 = false;
  for (let i = 0; i < 6 && !got429; i++) got429 = (await call(null, 'copyright', { ...notice, discovery_id: dL2 })).http === 429;
  check('notices are limited per day', got429);

  // 12. A live card on an aesthetic page: report it, take it down, and it stays gone.
  await go(R3, '/#t-cottagecore');
  const live = await R3.waitForSelector('#feed .card.k-image > .rep', { timeout: 60000 }).then(() => true).catch(() => false);
  if (live) {
    await wait(1200);
    const card = (await R3.$$('#feed .card.k-image'))[0];
    const fp = await card.evaluate(c => c._item.fp);
    await card.hover(); await (await card.$('.rep')).click(); await R3.waitForSelector('#reportbox[open]');
    await R3.check('#reportbox [name=reason][value=wrong_aesthetic]'); await R3.click('#rsend'); await R3.waitForSelector('#reportbox h2:has-text("Thank you")');
    const rid = sql(`select r.id from public.reports r join public.discoveries d on d.id=r.discovery_id where d.fingerprint='${fp}'`);
    check('a live card is stored and reported', !!rid);
    await call(A, 'resolve', { id: rid, decision: 'remove' });
    await go(V, '/#t-cottagecore'); await V.waitForSelector('#feed .card.k-image', { timeout: 60000 }); await wait(2500);
    check('once taken down, it doesn’t come back on the page', !(await V.evaluate(f => [...document.querySelectorAll('#feed .card')].some(c => c._item?.fp === f), fp)));
  } else check('a live card to report (needs the outside picture sources)', false, 'no live picture cards loaded');

  // 13. Activity log and overview.
  check('reports and decisions are in the activity log', sql("select count(distinct action) from public.audit_log where action in ('report.report','report.copyright','report.removed','report.disputed','report.restored','report.kept')") === '6');
  await go(A, '/studio.html#overview'); await A.waitForSelector('text=Live numbers');
  check('Studio overview counts reports', /reports waiting for a decision/.test(await A.locator('main').textContent()));

  sql("update public.site_settings set value='3' where key='strike_limit'");
  sql("update public.site_settings set value='true' where key in ('submissions_paused','uploads_paused','admin_requires_mfa')");
  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
