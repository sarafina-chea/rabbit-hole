// End-to-end test of Rabbit Trails (migration 0014): private path history, saving, sharing and
// walking trails, and the privacy switches. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'tr-test-55', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'tr-test-55');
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

// Follow the first related link inside the feed, as a reader would.
const follow = async (pg, ms = 5000) => {
  const t = await pg.evaluate(() => {
    const seen = new Set([location.hash, ...[...document.querySelectorAll('#trail a')].map(a => a.getAttribute('href'))]);
    const a = [...document.querySelectorAll('#feed a[data-title]')].find(a => !seen.has(a.getAttribute('href'))); a.click(); return a.dataset.title;
  });
  await wait(ms); return t;
};
const pathText = pg => pg.locator('#trail').textContent();

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused')");
  const memberId = await makeUser('trm@example.test', 'tr_mae'), otherId = await makeUser('tro@example.test', 'tr_oto');
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [M, O, V] = await Promise.all([1, 2, 3].map(async () => (await ctx()).newPage()));
  [[M, 'member'], [O, 'other'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[M, 'trm'], [O, 'tro']]) await signIn(p, e + '@example.test');

  // 1. A path is recorded in private history.
  await go(M, '/#t-cottagecore', 6000);
  check('one aesthetic alone isn’t a trail (no Save button, nothing recorded)', (await M.locator('#trail .tsave').count()) === 0 && sql(`select count(*) from public.trail_history where user_id='${memberId}'`) === '0');
  const s2 = await follow(M), s3 = await follow(M);
  await wait(1500);
  check('following links builds the path', (await pathText(M)).includes(s2) && (await pathText(M)).includes(s3));
  const hist = sql(`select string_agg(x->>'title', ' > ' order by n) from public.trail_history h, jsonb_array_elements(h.steps) with ordinality as t(x, n) where h.user_id='${memberId}'`);
  check('the path is kept in history, as one row that grows', sql(`select count(*) from public.trail_history where user_id='${memberId}'`) === '1' && hist === `Cottagecore > ${s2} > ${s3}`, hist);
  check('others can’t read your history', /^200 \[\]/.test(await rest(O, 'trail_history?user_id=eq.' + memberId)));
  check('visitors can’t read anyone’s history', /^200 \[\]|^4\d\d/.test(await rest(null, 'trail_history')));

  // 2. Save it as a trail.
  await M.click('#trail .tsave'); await M.waitForSelector('#tsavedlg[open]');
  check('the save dialog suggests a name from the first and last step', (await M.inputValue('#tsavedlg [name=title]')) === `Cottagecore to ${s3}`);
  await M.fill('#tsavedlg [name=title]', 'Cottage evenings'); await M.fill('#tsavedlg [name=note]', 'From gardens to wherever it led.');
  await M.click('#tsavedlg button[value=save]'); await wait(1200);
  const trailId = sql(`select id from public.trails where owner='${memberId}'`);
  check('the trail is saved, private', /^[0-9a-f-]{36}$/.test(trailId) && sql(`select is_public from public.trails where id='${trailId}'`) === 'f');
  check('a private trail can’t be opened by others', /^200 \[\]/.test(await rest(O, 'rpc/shared_trail', { method: 'POST', body: { trail: trailId } })));
  check('nobody can save a trail as someone else', /^4\d\d/.test(await rest(O, 'trails', { method: 'POST', body: { owner: memberId, title: 'Fake', steps: [{ slug: 'a', title: 'A' }, { slug: 'b', title: 'B' }] } })));

  // 3. Your trails page: rename, share, walk, delete.
  await go(M, '/#library', 2500);
  await M.click('a[href="#trails"]'); await M.waitForSelector('#h-tsaved');
  check('the library links to your trails, which lists it with its steps', /Cottage evenings/.test(await M.locator('.tlist').first().textContent()) && (await M.locator('.tlist').first().locator('.tchain li').count()) === 3);
  M.once('dialog', d => d.accept('Cottage evenings, again'));
  await M.click('.tlist [data-act=rename]'); await M.waitForSelector('text=Renamed.');
  check('rename works', sql(`select title from public.trails where id='${trailId}'`) === 'Cottage evenings, again');
  await M.click('.tlist [data-act=share]'); await M.waitForSelector('text=Shared.');
  check('share makes it public', sql(`select is_public from public.trails where id='${trailId}'`) === 't');
  await M.screenshot({ path: SHOTS + '/trails-page.png', fullPage: true });
  await go(V, '/#trail-' + trailId, 2500);
  const tv = await V.locator('#app').textContent();
  check('anyone with the link sees the shared trail, its note and who made it', /Cottage evenings, again/.test(tv) && /From gardens/.test(tv) && /a trail by @tr_mae/.test(tv), tv.slice(0, 200));
  await V.screenshot({ path: SHOTS + '/trail-shared.png' });
  await V.click('#twalk'); await wait(6000);
  check('“Start walking” opens the first step', (await V.evaluate(() => location.hash)) === '#t-cottagecore');
  await go(V, '/#trail-' + trailId, 2500);
  await V.click('.tchain [data-walk="2"]'); await wait(6000);
  const vp = await pathText(V);
  check('opening a later step keeps the steps before it on the path', vp.includes('Cottagecore') && vp.includes(s2) && vp.includes(s3), vp);
  await go(V, '/#u-tr_mae', 3000);
  check('a shared trail is listed on a public profile', /Cottage evenings, again/.test(await V.locator('.ptrails').textContent().catch(() => '')));
  sql(`update public.profiles set is_public=false where id='${memberId}'`);
  await go(V, '/#trail-' + trailId, 2500);
  const tp = await V.locator('#app').textContent();
  check('with a private profile, the trail still opens by link but doesn’t say who made it', /Cottage evenings, again/.test(tp) && !/tr_mae/.test(tp));
  check('…and it isn’t listed for that profile', /^200 \[\]/.test(await rest(null, 'rpc/profile_trails', { method: 'POST', body: { target: memberId } })));
  sql(`update public.profiles set is_public=true where id='${memberId}'`);
  check('visitors see nothing private on the profile: no history', !/Recent paths/.test(await V.locator('#app').textContent()));

  // 4. History controls.
  await go(M, '/#trails', 2500);
  check('recent paths are listed with the private note', /Recent paths/.test(await M.locator('#app').textContent()) && (await M.locator('.tlist.hist li').count()) >= 1);
  await M.uncheck('#trec'); await wait(800);
  check('recording can be switched off', sql(`select record_trails from public.profiles where id='${memberId}'`) === 'f');
  const before = sql(`select count(*) from public.trail_history where user_id='${memberId}'`);
  await go(M, '/#t-goth', 6000); await follow(M); await wait(1500);
  check('with it off, new paths aren’t kept', sql(`select count(*) from public.trail_history where user_id='${memberId}'`) === before);
  check('…even if the browser tries directly', /^4\d\d/.test(await rest(M, 'trail_history', { method: 'POST', body: { user_id: memberId, steps: [{ slug: 'a', title: 'A' }, { slug: 'b', title: 'B' }] } })));
  check('Save trail still works with history off', (await M.locator('#trail .tsave').count()) === 1);
  await go(M, '/#trails', 2500);
  M.once('dialog', d => d.accept());
  await M.click('#tclear'); await M.waitForSelector('text=History cleared.');
  check('history can be cleared; saved trails stay', sql(`select count(*) from public.trail_history where user_id='${memberId}'`) === '0' && sql(`select count(*) from public.trails where owner='${memberId}'`) === '1');
  await M.check('#trec'); await wait(800);

  // 5. Export and delete.
  await go(M, '/#settings', 2500);
  const [dl] = await Promise.all([M.waitForEvent('download'), M.click('#export')]).catch(() => [null]);
  const out = dl ? JSON.parse(fs.readFileSync(await dl.path(), 'utf8')) : {};
  check('your data export includes trails and path history', Array.isArray(out.trails) && out.trails.length === 1 && Array.isArray(out.path_history));
  await go(M, '/#trails', 2500);
  M.once('dialog', d => d.accept());
  await M.click('.tlist [data-act=delete]'); await M.waitForSelector('text=Deleted.');
  check('delete works', sql(`select count(*) from public.trails where owner='${memberId}'`) === '0');
  check('a deleted trail’s link says so', await (async () => { await go(V, '/#trail-' + trailId, 2500); return /isn’t shared, or it was deleted/.test(await V.locator('#app').textContent()); })());

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
