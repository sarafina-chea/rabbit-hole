// End-to-end test of Discover, Follow, "not for me", the welcome step and feed settings (migration 0004).
const { chromium } = require('playwright');
const fs = require('fs'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', SHOTS = __dirname + '/shots';
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra ? String(extra).slice(0, 220) : ''); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = async (pg, path) => { await pg.goto('about:blank'); await pg.goto(BASE + path); };
fs.mkdirSync(SHOTS, { recursive: true });

async function watch(page, label, bag) {
  page.on('pageerror', e => bag.push(label + ' pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_TUNNEL|net::/.test(m.text())) bag.push(label + ' console: ' + m.text()); });
  await page.exposeFunction('cspHit', v => bag.push(label + ' CSP blocked: ' + v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => window.cspHit(e.violatedDirective + ' ' + e.blockedURI)));
}
async function makeUser(email, username) {
  sql(`delete from auth.users where email='${email}'`);
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'discover-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'discover-test-77');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
const rest = (page, path, opts = {}) => page.evaluate(async ([path, opts]) => {
  const k = Object.keys(localStorage).find(k => /auth-token$/.test(k)); const s = k ? JSON.parse(localStorage.getItem(k)) : null;
  const key = (await (await fetch('/api/rh?action=config')).json()).key;
  const r = await fetch('/rest/v1/' + path, { method: opts.method || 'GET', headers: { apikey: key, ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
}, [path, opts]);
const cardsFrom = pg => pg.evaluate(() => [...document.querySelectorAll('#dfeed .card')].map(c => ({ from: c._item?._from?.title, why: c._item?._from?.why, kind: c._item?.kind })));

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused')");
  const id1 = await makeUser('disc1@example.test', 'willow'), id2 = await makeUser('disc2@example.test', 'reed');
  const browser = await chromium.launch(); const problems = [];

  // 1. Visitor: Discover works without an account and never asks to sign up first.
  const cv = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const V = await cv.newPage(); await watch(V, 'visitor', problems);
  await go(V, '/');
  check('home page links to Discover', await V.locator('.dlink-home a').isVisible() && await V.locator('.bar a[href="#discover"]').isVisible());
  await go(V, '/#discover'); await V.waitForSelector('#dfeed .card', { timeout: 60000 }); await wait(4000);
  const vc = await cardsFrom(V);
  check('visitor Discover shows a mix from several aesthetics', new Set(vc.map(c => c.from)).size >= 3, [...new Set(vc.map(c => c.from))].join(', '));
  check('visitor cards say why (new or surprise only)', vc.every(c => /something new|surprise/.test(c.why || '')), [...new Set(vc.map(c => c.why))].join(' / '));
  check('visitor sees no "Not for me" buttons', (await V.locator('#dfeed .nfm').count()) === 0);
  check('no sign-up wall for visitors', (await V.locator('#dfeed .card').count()) > 0 && !(await V.evaluate(() => location.hash)).includes('signin'));
  await V.locator('.dfilter button[data-only=image]').click(); await wait(300);
  const visibleKinds = await V.evaluate(() => [...document.querySelectorAll('#dfeed .card')].filter(c => c.offsetParent).map(c => c._item.kind));
  check('"Pictures" filter shows only pictures', visibleKinds.length > 0 && visibleKinds.every(k => k === 'image'), visibleKinds.join(','));
  await V.screenshot({ path: SHOTS + '/discover-visitor.png' });
  await go(V, '/#t-vaporwave'); await V.waitForSelector('header.hero .follow', { timeout: 60000 });
  await V.click('header.hero .follow'); await V.waitForFunction(() => location.hash === '#signin');
  check('visitor pressing Follow is asked to sign in', true);
  check('visitors cannot read anyone\'s follows', (await rest(V, 'aesthetic_marks?select=*')) === '200 []' || /^4/.test(await rest(V, 'aesthetic_marks?select=*')), await rest(V, 'aesthetic_marks?select=*'));

  // 2. Member: welcome step.
  const c1 = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const P = await c1.newPage(); await watch(P, 'P1', problems);
  await signIn(P, 'disc1@example.test');
  await go(P, '/#discover'); await P.waitForSelector('.dprompt'); await wait(500);
  check('new member gets a gentle, skippable prompt on Discover', /Pick your interests/.test(await P.locator('.dprompt').textContent()));
  await go(P, '/#welcome'); await P.waitForSelector('#ints');
  await P.click('#ints [data-k=music]'); await P.click('#ints [data-k=architecture]');
  await P.waitForSelector('#sugs button'); await wait(300);
  const sugCount = await P.locator('#sugs button').count();
  check('choosing interests suggests aesthetics', sugCount >= 10, sugCount);
  const firstSug = await P.locator('#sugs button').first().textContent();
  await P.locator('#sugs button').first().click();
  await P.fill('#wq', 'Vaporwave'); await P.click('#wadd');
  await P.fill('#wq', 'not a real aesthetic'); await P.click('#wadd');
  check('unknown names are refused in search', /Pick a name from the list/.test(await P.locator('#app .acct .say').textContent()));
  await P.screenshot({ path: SHOTS + '/welcome.png', fullPage: true });
  await P.click('#wdone'); await P.waitForFunction(() => location.hash === '#discover', null, { timeout: 10000 });
  check('welcome saves interests', sql(`select array_to_string(interests, ',') from public.profiles where id='${id1}'`) === 'music,architecture');
  check('welcome saves follows', sql(`select string_agg(title, '|' order by title) from public.aesthetic_marks where user_id='${id1}' and kind='follow'`) === [firstSug, 'Vaporwave'].sort().join('|'), sql(`select string_agg(title, '|') from public.aesthetic_marks where user_id='${id1}'`));
  check('welcome marked done', sql(`select onboarded_at is not null from public.profiles where id='${id1}'`) === 't');

  // 3. For you: personal lanes appear, every card says why.
  await P.waitForSelector('#dfeed .card', { timeout: 60000 }); await wait(6000);
  let pc = await cardsFrom(P);
  for (let i = 0; i < 3 && new Set(pc.map(c => c.why)).size < 3; i++) { await P.evaluate(() => scrollTo(0, document.body.scrollHeight)); await wait(5000); pc = await cardsFrom(P); }
  const whys = [...new Set(pc.map(c => (c.why || '').replace(/^near .*/, 'near …')))];
  check('For you mixes personal lanes with new things', whys.some(w => /follow|you like/.test(w)) && whys.some(w => /new|surprise|near/.test(w)), whys.join(' / '));
  check('every Discover card says where it is from', pc.every(c => c.from && c.why));
  check('members see "Not for me"', (await P.locator('#dfeed .nfm').count()) > 0);
  await P.evaluate(() => scrollTo(0, 0)); await wait(300);
  await P.screenshot({ path: SHOTS + '/discover-foryou.png' });

  // 4. Not for me, with undo.
  const target = await P.locator('#dfeed .nfm').first().getAttribute('data-title');
  await P.locator('#dfeed .nfm').first().click(); await wait(800);
  check('"Not for me" hides that aesthetic straight away', !(await cardsFrom(P)).some(c => c.from === target));
  check('"Not for me" is stored', sql(`select kind from public.aesthetic_marks where user_id='${id1}' and title='${target.replace(/'/g, "''")}'`) === 'hide');
  await P.click('#rh-toast button'); await wait(800);
  check('Undo removes the mark', sql(`select count(*) from public.aesthetic_marks where user_id='${id1}' and title='${target.replace(/'/g, "''")}' and kind='hide'`) === '0');
  await P.locator('#dfeed .nfm').first().click(); await wait(800);
  const hid = await P.locator('#dfeed .nfm').count() >= 0 ? sql(`select title from public.aesthetic_marks where user_id='${id1}' and kind='hide' limit 1`) : '';

  // 5. Following feed only shows followed aesthetics.
  await go(P, '/#discover/following'); await P.waitForSelector('#dfeed .card', { timeout: 60000 }); await wait(3000);
  const fc = await cardsFrom(P);
  const fol = sql(`select string_agg(title, '|') from public.aesthetic_marks where user_id='${id1}' and kind='follow'`).split('|');
  check('Following feed shows only followed aesthetics', fc.length > 0 && fc.every(c => fol.some(f => f.toLowerCase() === (c.from || '').toLowerCase())), [...new Set(fc.map(c => c.from))].join(', ') + ' vs ' + fol.join(', '));

  // 6. Follow button on an aesthetic page.
  await go(P, '/#t-cottagecore'); await P.waitForSelector('header.hero .follow', { timeout: 60000 });
  check('aesthetic page shows Follow', (await P.locator('header.hero .follow').textContent()) === 'Follow');
  await P.click('header.hero .follow'); await wait(800);
  check('Follow works and shows Following', /Following/.test(await P.locator('header.hero .follow').textContent()) && sql(`select kind from public.aesthetic_marks where user_id='${id1}' and aesthetic='cottagecore'`) === 'follow');
  await P.screenshot({ path: SHOTS + '/follow-button.png' });
  await P.click('header.hero .follow'); await wait(800);
  check('Unfollow works', sql(`select count(*) from public.aesthetic_marks where user_id='${id1}' and aesthetic='cottagecore'`) === '0');
  await P.click('header.hero .follow'); await wait(600);

  // 7. Privacy: another member can't see or change these marks.
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const Q = await c2.newPage(); await watch(Q, 'P2', problems);
  await signIn(Q, 'disc2@example.test');
  check('others cannot read your follows', (await rest(Q, `aesthetic_marks?user_id=eq.${id1}`)) === '200 []');
  check('others cannot follow on your behalf', /^4/.test(await rest(Q, 'aesthetic_marks', { method: 'POST', body: { user_id: id1, aesthetic: 'goth', title: 'Goth', kind: 'follow' } })));
  check('others cannot delete your follows', /^20\d \[\]$/.test(await rest(Q, `aesthetic_marks?user_id=eq.${id1}`, { method: 'DELETE' })) && sql(`select count(*) from public.aesthetic_marks where user_id='${id1}'`) !== '0');
  check('invalid interests refused by the database', /^4/.test(await rest(Q, `profiles?id=eq.${id2}`, { method: 'PATCH', body: { interests: ['gambling'] } })));
  check('Discover balance is readable, other private switches are not', /interests/.test(await rest(Q, 'site_settings?key=eq.feed_weights&select=value')) && (await rest(Q, 'site_settings?key=eq.contribution_weights&select=value')) === '200 []');
  await go(Q, '/#discover'); await Q.waitForSelector('#dfeed .card', { timeout: 60000 }); await wait(2500);
  await Q.screenshot({ path: SHOTS + '/discover-phone.png' });
  check('phone: navigation fits', await Q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // 8. Settings panel: personalize off, unhide, reset.
  await go(P, '/#settings'); await P.waitForSelector('#feedprefs #pers'); await wait(500);
  const fp = await P.locator('#feedprefs').textContent();
  check('settings lists follows and hidden aesthetics', /Following/.test(fp) && fp.includes('Vaporwave') && (!hid || fp.includes(hid)), hid);
  await P.uncheck('#feedprefs #pers'); await wait(700);
  check('personalization can be switched off', sql(`select personalize from public.profiles where id='${id1}'`) === 'f');
  await go(P, '/#discover'); await P.waitForSelector('#dfeed .card', { timeout: 60000 }); await wait(4000);
  const off = await cardsFrom(P);
  check('with personalization off, Discover is the plain mix', off.every(c => /something new|surprise/.test(c.why || '')), [...new Set(off.map(c => c.why))].join(' / '));
  await go(P, '/#settings'); await P.waitForSelector('#feedprefs #pers'); await wait(500);
  await P.check('#feedprefs #pers'); await wait(500);
  P.once('dialog', d => d.accept());
  await P.click('#sreset'); await wait(1200);
  check('reset clears interests and hidden marks, keeps follows', sql(`select cardinality(interests) from public.profiles where id='${id1}'`) === '0' && sql(`select count(*) from public.aesthetic_marks where user_id='${id1}' and kind='hide'`) === '0' && Number(sql(`select count(*) from public.aesthetic_marks where user_id='${id1}' and kind='follow'`)) >= 2);
  await P.locator('#sfol .x').first().click(); await wait(800);
  check('unfollow from settings', Number(sql(`select count(*) from public.aesthetic_marks where user_id='${id1}' and kind='follow'`)) >= 1);
  await P.screenshot({ path: SHOTS + '/settings-feed.png', fullPage: true });

  // 9. Newly saved tab (real stored discoveries only).
  await go(P, '/#discover/new'); await wait(3000);
  const nn = await P.locator('#dfeed .card').count(), stored = Number(sql("select count(*) from public.discoveries where status='published'"));
  check('Newly saved shows only real stored discoveries', stored ? nn > 0 && nn <= stored : /Nothing has been saved yet/.test(await P.locator('#dmore').textContent()), nn + ' of ' + stored);

  // 10. Studio counts, deletion clears marks.
  sql("update public.site_settings set value='false' where key='admin_requires_mfa'"); sql(`update public.user_roles set role='admin' where user_id='${id1}'`);
  await go(P, '/studio.html#overview'); await wait(2000);
  const ov = (await P.locator('main').textContent()).replace(/\s+/g, '');
  check('Studio shows follows and welcome numbers', /aestheticsfollowed/.test(ov) && /finishedorskippedthewelcomestep/.test(ov));
  sql(`update public.user_roles set role='member' where user_id='${id1}'`); sql("update public.site_settings set value='true' where key='admin_requires_mfa'");
  sql(`delete from auth.users where id='${id2}'`);
  check('deleting an account deletes its marks', sql(`select count(*) from public.aesthetic_marks where user_id='${id2}'`) === '0');

  check('no page errors or CSP blocks', problems.length === 0, problems.join(' | '));
  await browser.close();
  sql("update public.site_settings set value='true' where key='invite_only'");
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
