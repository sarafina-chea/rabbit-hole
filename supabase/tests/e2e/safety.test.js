// End-to-end test of the safety filter (blocked and sensitive aesthetics) and Studio's
// Aesthetics tab (migration 0005). Needs the local test stack described in README.md.
const { chromium } = require('playwright');
const fs = require('fs'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', SHOTS = __dirname + '/shots';
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra ? String(extra).slice(0, 220) : ''); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = async (pg, path) => { await pg.goto('about:blank'); await pg.goto(BASE + path); };
// Founder rules are cached by the server for 5 minutes: restart it so a test sees the current rules.
const restartServer = () => {
  execSync('pkill -f "^node server3.js" || true; sleep 1', { shell: '/bin/bash' });
  execSync('cd ' + JSON.stringify(process.env.RH_SERVER_DIR || __dirname) + ' && (NODE_USE_ENV_PROXY=1 nohup node server3.js > server3.log 2>&1 &); sleep 2', { shell: '/bin/bash' });
};
const text = pg => pg.locator('#app, main').first().textContent();
fs.mkdirSync(SHOTS, { recursive: true });

async function makeUser(email, username) {
  sql(`delete from auth.users where email='${email}'`);
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'safety-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'safety-test-77');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
const rest = (page, path, opts = {}) => page.evaluate(async ([path, opts]) => {
  const k = Object.keys(localStorage).find(k => /auth-token$/.test(k)); const s = k ? JSON.parse(localStorage.getItem(k)) : null;
  const key = (await (await fetch('/api/rh?action=config')).json()).key;
  const r = await fetch('/rest/v1/' + path, { method: opts.method || 'GET', headers: { apikey: key, ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
}, [path, opts]);

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused')");
  sql('delete from public.aesthetic_rules'); restartServer();
  const id1 = await makeUser('safe1@example.test', 'heron');
  const browser = await chromium.launch(); const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const P = await ctx.newPage();
  P.on('pageerror', e => problems.push('pageerror: ' + e.message));

  // 1. The server: blocked aesthetics are refused and left out of every list.
  const dir = await (await fetch(BASE + '/api/directory')).json();
  check('directory leaves out Nazi Chic and Fashwave', !dir.names.includes('Nazi Chic') && !dir.names.includes('Fashwave'));
  check('directory lists sensitive ones for content notes', dir.sensitive.includes('Heroin Chic'), dir.sensitive.join(', '));
  check('directory keeps ordinary ones', dir.names.includes('Cottagecore') && dir.names.includes('Afrofuturism'));
  for (const t of ['Nazi Chic', 'Fashwave', 'Terrorwave', 'Nymphet']) {
    const r = await fetch(BASE + '/api/feed?topic=' + encodeURIComponent(t));
    check(`feed refuses ${t} (451)`, r.status === 451, r.status);
  }
  const groups = (await (await fetch(BASE + '/api/directory?groups=1')).json()).groups;
  const allGroup = Object.values(groups).flat();
  check('welcome/interest lists have no blocked or sensitive aesthetics', !allGroup.some(t => /nazi chic|fashwave|heroin chic|gurokawa/i.test(t)), allGroup.length + ' titles');
  const cards = await (await fetch(BASE + '/api/cards?q=chic')).json();
  check('A to Z cards leave out Nazi Chic', !cards.cards.some(c => c.title === 'Nazi Chic'), cards.cards.map(c => c.title).join(', '));
  check('A to Z cards mark Heroin Chic with a content note and no picture', cards.cards.some(c => c.title === 'Heroin Chic' && c.sensitive && !c.image));
  const flags = (await (await fetch(BASE + '/api/directory?flags=1')).json()).flags;
  check('Studio can read the automatic list', flags.length >= 20 && flags.some(f => f.title === 'Nazi Chic' && f.level === 'blocked'), flags.length);

  // 2. The site: blocked pages say "not available"; sensitive pages ask first.
  await go(P, '/#t-nazi-chic'); await P.waitForSelector('text=Not available', { timeout: 20000 });
  check('opening Nazi Chic shows "Not available"', /isn’t available/.test(await text(P)));
  await P.screenshot({ path: SHOTS + '/safety-blocked.png' });
  await go(P, '/#t-heroin-chic'); await P.waitForSelector('#cn-show', { timeout: 60000 });
  check('Heroin Chic opens behind a content note', /Content note/.test(await text(P)) && (await P.locator('#feed').count()) === 0);
  await P.screenshot({ path: SHOTS + '/safety-note.png' });
  await P.click('#cn-show'); await P.waitForSelector('#feed .card', { timeout: 60000 });
  check('"Show it" opens the page', (await P.locator('#feed .card').count()) > 0);
  await go(P, '/#'); await go(P, '/#t-heroin-chic'); await P.waitForSelector('#feed .card', { timeout: 60000 });
  check('the note is asked only once per visit', (await P.locator('#cn-show').count()) === 0);
  await go(P, '/'); await P.waitForSelector('#picks .tcard', { timeout: 60000 }); await wait(500);
  const picks = await P.$$eval('#picks .tcard b', bs => bs.map(b => b.textContent));
  check("Today's picks never include flagged aesthetics", picks.length > 0 && !picks.some(t => dir.sensitive.includes(t)), picks.join(', '));

  // 3. Saving: a sealed card from a blocked aesthetic is refused by the server.
  await signIn(P, 'safe1@example.test');
  await go(P, '/#t-cottagecore'); await P.waitForSelector('#feed .card', { timeout: 60000 }); await wait(1500);
  const sealed = await P.evaluate(() => { const c = [...document.querySelectorAll('#feed .card')].find(c => c._item?.sig); return c?._item; });
  const saveAs = (item) => P.evaluate(async item => {
    const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k))));
    const r = await fetch('/api/rh?action=save', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ item }) });
    return r.status;
  }, item);
  check('found a sealed card to test saving with', !!sealed);

  // 4. Studio: the founder blocks Cottagecore, then puts it back.
  check('members cannot read the rules table', /^200 \[\]$/.test(await rest(P, 'aesthetic_rules?select=*')));
  check('members cannot write the rules table', /^4\d\d/.test(await rest(P, 'aesthetic_rules', { method: 'POST', body: { title: 'Cottagecore', level: 'ok' } })));
  sql("update public.site_settings set value='false' where key='admin_requires_mfa'");
  sql(`update public.user_roles set role='admin' where user_id='${id1}'`);
  await go(P, '/studio.html#aesthetics'); await P.waitForSelector('#fa', { timeout: 15000 });
  const st = (await P.locator('main').textContent()).replace(/\s+/g, ' ');
  check('Studio lists the automatic flags', st.includes(`Flagged automatically (${flags.length})`) && /Nazi Chic/.test(st), st.slice(0, 200));
  await P.fill('#fa [name=title]', 'cottagecore'); await P.selectOption('#fa [name=level]', 'blocked'); await P.fill('#fa [name=note]', 'test block');
  await P.click('#fa button[type=submit]'); await P.waitForSelector('text=is now “Blocked', { timeout: 10000 });
  check('decision saved with the site spelling', sql("select title||':'||level from public.aesthetic_rules") === 'Cottagecore:blocked', sql("select title||':'||level from public.aesthetic_rules"));
  check('decision recorded in the activity log', /Cottagecore/.test(sql("select target_id from public.audit_log where action='aesthetic.rule' order by id desc limit 1")));
  await P.screenshot({ path: SHOTS + '/studio-aesthetics.png', fullPage: true });
  // Heroin Chic: the founder clears the automatic flag.
  const row = P.locator('tr[data-title="Heroin Chic"]');
  await row.locator('[name=level]').selectOption('ok'); await row.locator('.save').click(); await P.waitForSelector('text=is now “Allowed', { timeout: 10000 });
  check('an automatic flag can be cleared', sql("select level from public.aesthetic_rules where title='Heroin Chic'") === 'ok');

  // The server picks up founder rules within 5 minutes; restart it to skip the wait in this test.
  restartServer();
  const r2 = await fetch(BASE + '/api/feed?topic=Cottagecore');
  check('a founder block applies to the feed', r2.status === 451, r2.status);
  const dir2 = await (await fetch(BASE + '/api/directory')).json();
  check('a founder block applies to the directory', !dir2.names.includes('Cottagecore') && dir2.blocked.includes('cottagecore'));
  check('a cleared flag drops the content note', !dir2.sensitive.includes('Heroin Chic'));
  if (sealed) check('saving a card from a now-blocked aesthetic is refused', (await saveAs(sealed)) === 451);
  await go(P, '/#t-cottagecore'); await P.waitForSelector('text=Not available', { timeout: 20000 });
  check('the site shows "Not available" for a founder block', true);

  await go(P, '/studio.html#aesthetics'); await P.waitForSelector('#fa');
  await P.locator('tr[data-title="Cottagecore"] .undo').click(); await P.waitForSelector('text=back to the automatic', { timeout: 10000 });
  check('"Back to automatic" removes the decision', sql("select count(*) from public.aesthetic_rules where title='Cottagecore'") === '0');
  check('removal recorded in the activity log', sql("select action from public.audit_log order by id desc limit 1") === 'aesthetic.rule_removed');

  sql('delete from public.aesthetic_rules'); restartServer();   // leave no test decisions behind
  sql("update public.site_settings set value='true' where key='admin_requires_mfa'");
  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
