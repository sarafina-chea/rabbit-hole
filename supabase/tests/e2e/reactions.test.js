// End-to-end test of Appreciate, New to me and private notes (migration 0010): reacting on
// live cards and discovery pages, the database's privacy rules, Library filters, notes in the
// save box, and private totals for contributors. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'react-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'react-test-77');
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
const base = { relationship: 'personal_expression', declaration: true };

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','submissions_paused','admin_requires_mfa')");
  sql("delete from public.reactions; delete from public.submissions; delete from public.discoveries where origin='community'");
  const adminId = await makeUser('rx1@example.test', 'founder_x'), memberId = await makeUser('rx2@example.test', 'mae_x'), otherId = await makeUser('rx3@example.test', 'oto_x');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  const [A, M, O, V] = await Promise.all([1, 2, 3, 4].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [O, 'other'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[A, 'rx1'], [M, 'rx2'], [O, 'rx3']]) await signIn(p, e + '@example.test');

  // A member's post, published, to react to.
  const post = await call(O, 'submit', { ...base, kind: 'link', title: 'Teacup collection', url: 'https://example.org/teacups', aesthetics: ['Cottagecore'] });
  await call(A, 'review', { id: post.id, decision: 'publish' });
  const dPost = sql(`select discovery_id from public.submissions where id='${post.id}'`);
  check('setup: a published post', !!dPost);

  // 1. Appreciate a live card on an aesthetic page.
  await go(M, '/#t-cottagecore');
  const live = await M.waitForSelector('#feed .card.k-image > .react', { timeout: 60000 }).then(() => true).catch(() => false);
  let fp = null;
  if (live) {
    await wait(1200);
    const card = (await M.$$('#feed .card.k-image'))[0];
    fp = await card.evaluate(c => c._item.fp);
    await card.hover(); await (await card.$('.react button[data-k=appreciate]')).click();
    await M.waitForFunction(f => [...document.querySelectorAll('#feed .card')].find(c => c._item?.fp === f)?.querySelector('.react button[data-k=appreciate].on'), fp, { timeout: 10000 });
    check('appreciating a live card stores it and marks it', sql(`select count(*) from public.reactions r join public.discoveries d on d.id=r.discovery_id where d.fingerprint='${fp}' and r.user_id='${memberId}' and r.kind='appreciate'`) === '1');
    await M.screenshot({ path: SHOTS + '/reactions-card.png' });
    await go(M, '/#t-cottagecore'); await M.waitForSelector('#feed .card.k-image', { timeout: 60000 }); await wait(2500);
    check('after reloading, it still shows as appreciated', await M.evaluate(f => !![...document.querySelectorAll('#feed .card')].find(c => c._item?.fp === f)?.querySelector('.react button.on'), fp));
  } else check('a live card to appreciate (needs the outside picture sources)', false, 'no live picture cards loaded');

  // 2. On a discovery page: New to me and Appreciate, and undo.
  await go(M, '/#d-' + dPost); await M.waitForSelector('.dreact button[data-k=new_to_me]');
  await M.click('.dreact button[data-k=new_to_me]'); await M.waitForSelector('.dreact button[data-k=new_to_me].on');
  await M.click('.dreact button[data-k=appreciate]'); await M.waitForSelector('.dreact button[data-k=appreciate].on');
  check('New to me and Appreciate on a discovery page', sql(`select string_agg(kind, ',' order by kind) from public.reactions where user_id='${memberId}' and discovery_id='${dPost}'`) === 'appreciate,new_to_me');
  await M.click('.dreact button[data-k=appreciate]'); await M.waitForSelector('.dreact button[data-k=appreciate]:not(.on)');
  check('pressing again takes it back', sql(`select string_agg(kind, ',') from public.reactions where user_id='${memberId}' and discovery_id='${dPost}'`) === 'new_to_me');
  await M.click('.dreact button[data-k=appreciate]'); await M.waitForSelector('.dreact button[data-k=appreciate].on');
  await M.screenshot({ path: SHOTS + '/reactions-discovery.png' });

  // 3. Visitors are sent to sign in.
  await go(V, '/#d-' + dPost); await V.waitForSelector('.dreact button[data-k=appreciate]');
  await V.click('.dreact button[data-k=appreciate]'); await V.waitForFunction(() => location.hash === '#signin', null, { timeout: 5000 }).catch(() => {});
  check('visitors are asked to sign in', await V.evaluate(() => location.hash === '#signin'));

  // 4. Private: nobody else can see or fake them.
  check('others can’t see your reactions', /^200 \[\]/.test(await rest(O, `reactions?select=*&user_id=eq.${memberId}`)));
  check('visitors can’t see reactions', /^(200 \[\]|4\d\d)/.test(await rest(null, 'reactions?select=*')));
  check('nobody can react in someone else’s name', /^4\d\d/.test(await rest(O, 'reactions', { method: 'POST', body: { user_id: memberId, discovery_id: dPost, kind: 'appreciate' } })));
  sql(`update public.discoveries set status='removed' where id='${dPost}'`);
  check('you can’t react to something taken down', /^4\d\d/.test(await rest(O, 'reactions', { method: 'POST', body: { user_id: otherId, discovery_id: dPost, kind: 'appreciate' } })));
  sql(`update public.discoveries set status='published' where id='${dPost}'`);
  await rest(O, 'reactions', { method: 'POST', body: { user_id: otherId, discovery_id: dPost, kind: 'appreciate' } });

  // 5. Private totals for the contributor.
  await go(O, '/#contribute/mine'); await O.waitForSelector('.sublist .impact:not([hidden])', { timeout: 10000 });
  const imp = await O.locator('.sublist .impact').first().textContent();
  check('the contributor sees private totals (not counting themself)', /1 appreciated it/.test(imp) && /1 person said it was new to them/.test(imp) && /Only you see this/.test(imp), imp);
  const someoneElse = await M.evaluate(async () => { const sb = await window.RH_ACCOUNT.client(); return (await sb.rpc('my_impact')).data; });
  check('nobody else gets those totals', Array.isArray(someoneElse) && someoneElse.length === 0, JSON.stringify(someoneElse));

  // 6. A private note on a save.
  await go(M, '/#d-' + dPost); await M.waitForSelector('#main1 .card > .save');
  await M.hover('#main1 .card'); await M.click('#main1 .card > .save'); await M.waitForSelector('#savebox[open] [name=pnote]');
  await M.fill('#savebox [name=pnote]', 'For the tea party mood board.');
  await M.screenshot({ path: SHOTS + '/save-note.png' });
  await M.click('#savebox button[value=done]'); await wait(800);
  check('the note is stored on the save', sql(`select note from public.saves where user_id='${memberId}' and discovery_id='${dPost}'`) === 'For the tea party mood board.');
  check('others can’t read your saves or notes', /^200 \[\]/.test(await rest(O, `saves?select=note&user_id=eq.${memberId}`)));
  await rest(O, `saves?user_id=eq.${memberId}&discovery_id=eq.${dPost}`, { method: 'PATCH', body: { note: 'hacked' } });
  check('others can’t change your note', sql(`select note from public.saves where user_id='${memberId}' and discovery_id='${dPost}'`) === 'For the tea party mood board.');
  check('only the note can be changed on a save', /^4\d\d/.test(await rest(M, `saves?user_id=eq.${memberId}&discovery_id=eq.${dPost}`, { method: 'PATCH', body: { user_id: otherId } })));
  await go(M, '/#d-' + dPost); await M.waitForSelector('.mynote');
  check('the discovery page shows your private note', /tea party mood board/.test(await M.locator('.mynote').textContent()));

  // 7. Library: Saved, Appreciated, New to me; notes are searchable.
  await go(M, '/#library'); await M.waitForSelector('.lfilter');
  await M.fill('#q', 'tea party'); await wait(400);
  check('search finds saves by your note', /1 of 1 saves match/.test(await M.locator('#count').textContent()));
  await M.fill('#q', ''); await M.click('.lfilter button[data-show=appreciate]'); await wait(500);
  check('Library lists what you appreciated', /2 appreciated/.test(await M.locator('#count').textContent()) || (!live && /1 appreciated/.test(await M.locator('#count').textContent())), await M.locator('#count').textContent());
  await M.click('.lfilter button[data-show=new_to_me]'); await wait(500);
  check('Library lists what was new to you', /1 marked new to you/.test(await M.locator('#count').textContent()));
  await M.screenshot({ path: SHOTS + '/library-reactions.png', fullPage: true });

  // 8. Deleting the account deletes the reactions too (they belong to the account).
  check('reactions are removed with the account', sql("select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.reactions'::regclass and contype='f' and pg_get_constraintdef(oid) like '%auth.users%'").includes('ON DELETE CASCADE'));

  sql("update public.site_settings set value='true' where key in ('submissions_paused','admin_requires_mfa')");
  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
