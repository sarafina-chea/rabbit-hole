// End-to-end test of richer aesthetic pages and Studio's Pages tab (migration 0006):
// featuring and hiding cards, the founder's intro/facts/related, filters, Discover's editorial share.
const { chromium } = require('playwright');
const fs = require('fs'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', SHOTS = __dirname + '/shots';
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra ? String(extra).slice(0, 220) : ''); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = async (pg, path) => { await pg.goto('about:blank'); await pg.goto(BASE + path); };
fs.mkdirSync(SHOTS, { recursive: true });

async function makeUser(email, username) {
  sql(`delete from auth.users where email='${email}'`);
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'pages-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'pages-test-77');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
const rest = (page, path, opts = {}) => page.evaluate(async ([path, opts]) => {
  const k = Object.keys(localStorage).find(k => /auth-token$/.test(k)); const s = k ? JSON.parse(localStorage.getItem(k)) : null;
  const key = (await (await fetch('/api/rh?action=config')).json()).key;
  const r = await fetch('/rest/v1/' + path, { method: opts.method || 'GET', headers: { apikey: key, ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
}, [path, opts]);
const curate = (page, body) => page.evaluate(async body => {
  const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k))));
  const r = await fetch('/api/rh?action=curate', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(body) });
  return r.status;
}, body);

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused')");
  sql("delete from public.aesthetic_pages; update public.discovery_aesthetics set featured=false, hidden=false");
  const adminId = await makeUser('pages1@example.test', 'founder_test'); await makeUser('pages2@example.test', 'member_test');
  sql("update public.site_settings set value='false' where key='admin_requires_mfa'");
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  const browser = await chromium.launch(); const problems = [];
  const A = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  const M = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  const V = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  for (const [p, n] of [[A, 'admin'], [M, 'member'], [V, 'visitor']]) p.on('pageerror', e => problems.push(n + ': ' + e.message));

  // 1. A member can't curate or edit pages.
  await signIn(M, 'pages2@example.test');
  await go(M, '/#t-cottagecore'); await M.waitForSelector('#feed .card.k-image', { timeout: 60000 }); await wait(1500);
  check('members see no Feature/Hide buttons', (await M.locator('#feed .adm').count()) === 0);
  const anySealed = await M.evaluate(() => [...document.querySelectorAll('#feed .card')].find(c => c._item?.sig)?._item);
  check('member cannot feature through the server', (await curate(M, { op: 'feature', hole: 'cottagecore', item: anySealed })) === 403);
  check('member cannot hide pictures through the server', (await curate(M, { op: 'hide-media', hole: 'cottagecore', url: 'https://example.org/x.jpg' })) === 403);
  check('member cannot write page corrections', /^4\d\d/.test(await rest(M, 'aesthetic_pages', { method: 'POST', body: { aesthetic: 'cottagecore', title: 'Hacked' } })));

  // 2. The admin features one picture and hides another, right on the page.
  await signIn(A, 'pages1@example.test');
  await go(A, '/#t-cottagecore'); await A.waitForSelector('#feed .card.k-image .adm', { timeout: 60000 }); await wait(1500);
  check('admins see Feature and Hide buttons', (await A.locator('#feed .card .adm button').count()) > 2);
  check('admins see "Edit this page in Studio"', await A.locator('header.hero .pedit').isVisible());
  const imgs = A.locator('#feed .card.k-image:not(.stored)');
  const toFeature = await imgs.nth(0).elementHandle(), toHide = await imgs.nth(1).elementHandle();
  const featTitle = await toFeature.evaluate(c => c._item.title);
  const hideUrl = await toHide.evaluate(c => c._item.url.replace(/\/\d+px-/, '/'));
  await toFeature.hover(); await (await toFeature.$('.adm button[data-op=feature]')).click();
  await A.waitForSelector('#feed .card.stored .pbadge:has-text("Featured")', { timeout: 10000 });
  const top4 = await A.evaluate(() => [...document.querySelectorAll('#feed .card')].slice(0, 4).map(c => c.querySelector('.pbadge')?.textContent || ''));
  check('featured card moves to the top with a ★ Featured label', top4.some(t => /Featured/.test(t)), top4.join(' | '));
  check('feature stored the find and marked it', sql(`select count(*) from public.discovery_aesthetics da join public.discoveries d on d.id=da.discovery_id where da.aesthetic='cottagecore' and da.featured and d.title='${featTitle.replace(/'/g, "''")}'`) === '1');
  await toHide.hover(); await (await toHide.$('.adm button[data-op=hide]')).click(); await wait(1500);
  check('the hidden picture leaves the page at once', !(await A.evaluate(u => [...document.querySelectorAll('#feed .card.k-image')].some(c => c._item.url.replace(/\/\d+px-/, '/') === u), hideUrl)));
  check('hide records the picture for this page', sql("select array_length(hidden_media,1) from public.aesthetic_pages where aesthetic='cottagecore'") === '1');
  check('feature and hide are in the activity log with who did it', Number(sql(`select count(*) from public.audit_log where actor='${adminId}' and action in ('discovery.feature','page.edit')`)) >= 2);

  // 3. Studio: intro, decade, facts and related aesthetics.
  await go(A, '/studio.html#pages/cottagecore'); await A.waitForSelector('#fpage', { timeout: 15000 });
  await A.fill('[name=intro]', 'A romantic idea of country life, centred on home crafts and gentle routines.');
  await A.selectOption('[name=intro_kind]', 'interpretation');
  await A.fill('[name=decade]', '2010s–2020s');
  await A.click('#fadd'); await A.fill('#facts li:nth-child(1) [name=ftext]', 'The word “cottagecore” spread on Tumblr in 2018.');
  await A.selectOption('#facts li:nth-child(1) [name=fkind]', 'documented');
  await A.click('#fpage button[type=submit]'); await wait(800);
  check('a documented fact without a source is refused', /needs a source/.test(await A.locator('#psay').textContent()));
  await A.fill('#facts li:nth-child(1) [name=fsrc]', 'https://en.wikipedia.org/wiki/Cottagecore');
  await A.click('#fadd'); await A.fill('#facts li:nth-child(2) [name=ftext]', 'It often reads as a reaction to burnout and city life.');
  await A.selectOption('#facts li:nth-child(2) [name=fkind]', 'interpretation');
  await A.fill('[name=related]', 'fairycore\nGoblincore');
  await A.click('#fpage button[type=submit]'); await A.waitForSelector('#psay.ok', { timeout: 10000 });
  const row = sql("select intro_kind||'|'||decade||'|'||jsonb_array_length(facts)||'|'||array_to_string(related,',') from public.aesthetic_pages where aesthetic='cottagecore'");
  check('Studio saves intro, decade, facts and related (with the site spelling)', row === 'interpretation|2010s–2020s|2|Fairycore,Goblincore', row);
  check('the hidden picture is listed in Studio', (await A.locator('.hidden-media .unhide').count()) === 1);
  check('the featured find is listed in Studio', /Unfeature/.test(await A.locator('tbody .tog').first().textContent()));
  await A.screenshot({ path: SHOTS + '/studio-pages.png', fullPage: true });

  // 4. What a visitor sees.
  await go(V, '/#t-cottagecore'); await V.waitForSelector('#feed .card.k-notes', { timeout: 60000 }); await wait(2000);
  const heroText = await V.locator('header.hero').textContent();
  check('intro replaces the wiki line, labelled Interpretation', /romantic idea of country life/.test(heroText) && /Interpretation/.test(heroText));
  check('decade shows the correction', /2010s–2020s/.test(heroText), heroText.replace(/\s+/g, ' ').slice(0, 120));
  const notes = await V.locator('#feed .card.k-notes').textContent();
  check('facts card shows Documented with a source and Interpretation', /Documented/.test(notes) && /Interpretation/.test(notes) && (await V.locator('#feed .card.k-notes a.fsrc').count()) === 1);
  check('related aesthetics row links to Fairycore and Goblincore', (await V.locator('#feed .card.s-related a[href="#t-fairycore"]').count()) === 1 && (await V.locator('#feed .card.s-related a[href="#t-goblincore"]').count()) === 1);
  const order = await V.evaluate(() => [...document.querySelectorAll('#feed .card')].slice(0, 5).map(c => c.className.match(/k-\w+/)[0] + (c.classList.contains('stored') ? '+stored' : '')));
  check('the featured find is near the top', order.includes('k-image+stored'), order.join(', '));
  const urls = await V.evaluate(() => [...document.querySelectorAll('#feed .card.k-image')].map(c => c._item.url.replace(/\/\d+px-/, '/')));
  check('the hidden picture is gone for visitors', !urls.includes(hideUrl));
  check('visitors see no admin buttons', (await V.locator('#feed .adm').count()) === 0);
  await V.click('.pfilter button[data-only=stored]'); await wait(400);
  const vis = await V.evaluate(() => [...document.querySelectorAll('#feed .card')].filter(c => c.offsetParent).map(c => c.classList.contains('stored')));
  check('"Saved finds" filter shows only saved finds', vis.length > 0 && vis.every(Boolean), vis.length);
  await V.click('.pfilter button[data-only=image]'); await wait(400);
  const kinds = await V.evaluate(() => [...document.querySelectorAll('#feed .card')].filter(c => c.offsetParent).map(c => c._item.kind));
  check('"Pictures" filter shows only pictures', kinds.length > 0 && kinds.every(k => k === 'image'));
  await V.click('.pfilter button[data-only=""]');
  await V.screenshot({ path: SHOTS + '/page-cottagecore.png' });
  check('anyone can read page corrections (they are on the page)', /^200 \[\{/.test(await rest(V, 'aesthetic_pages?select=title&aesthetic=eq.cottagecore')));

  // 5. Discover's editorial share uses the featured find.
  const ed = await (await fetch(BASE + '/api/rh?action=editorial')).json();
  check('editorial list has the featured find', ed.items.some(d => d.title === featTitle && d.aesthetic === 'cottagecore'));
  await go(V, '/#discover'); await V.waitForSelector('#dfeed .card', { timeout: 60000 });
  let seen = false;
  for (let i = 0; i < 8 && !seen; i++) {
    seen = await V.evaluate(() => [...document.querySelectorAll('#dfeed .card')].some(c => c._item?._from?.why === 'featured by Rabbit Hole'));
    if (!seen) { await V.evaluate(() => scrollTo(0, document.body.scrollHeight)); await wait(4000); }
  }
  check('Discover shows the featured find, saying why', seen);

  // 6. Undo from Studio.
  await go(A, '/studio.html#pages/cottagecore'); await A.waitForSelector('#fpage');
  await A.locator('.hidden-media .unhide').click(); await A.waitForSelector('#psay.ok');
  check('"Show again" un-hides the picture', sql("select coalesce(array_length(hidden_media,1),0) from public.aesthetic_pages where aesthetic='cottagecore'") === '0');
  await A.locator('tbody .tog[data-f=featured]').first().click(); await A.waitForSelector('#psay.ok');
  check('Unfeature from Studio', sql("select count(*) from public.discovery_aesthetics where aesthetic='cottagecore' and featured") === '0');
  check('Studio change logged with who did it', sql(`select count(*) from public.audit_log where actor='${adminId}' and action='discovery.curate'`) >= '1');
  A.once('dialog', d => d.accept());
  await A.click('#preset'); await A.waitForSelector('#psay.ok');
  check('"Reset to the wiki version" removes the corrections', sql("select count(*) from public.aesthetic_pages where aesthetic='cottagecore'") === '0');

  sql("update public.site_settings set value='true' where key='admin_requires_mfa'");
  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
