// End-to-end test of Aesthetic DNA and connections (migration 0015): editing DNA, adding,
// suggesting and reviewing connections, the page and the map. Needs the local test stack (README.md).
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
    body: JSON.stringify({ email, password: 'cn-test-44', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'cn-test-44');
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
  sql("delete from public.aesthetic_connections; delete from public.notifications");
  const adminId = await makeUser('cna@example.test', 'cn_admin'), memberId = await makeUser('cnm@example.test', 'cn_mae');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  sql("update public.aesthetic_pages set dna='[]' where aesthetic='cottagecore'");
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [A, M, V] = await Promise.all([1, 2, 3].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[A, 'cna'], [M, 'cnm']]) await signIn(p, e + '@example.test');

  // 1. Aesthetic DNA in Studio → Pages.
  await go(A, '/studio.html#pages/cottagecore', 3500);
  await A.click('#dadd'); await A.click('#dadd');
  const rows = A.locator('#dna li.dna');
  await rows.nth(0).locator('[name=dfacet]').selectOption('palette'); await rows.nth(0).locator('[name=dtext]').fill('Faded florals, cream and sage');
  await rows.nth(1).locator('[name=dfacet]').selectOption('materials'); await rows.nth(1).locator('[name=dtext]').fill('Linen, wicker and hand-thrown pottery');
  await rows.nth(1).locator('[name=dkind]').selectOption('documented');
  const revs = Number(sql("select count(*) from public.aesthetic_page_revisions where aesthetic='cottagecore'"));
  await A.click('#fpage button[type=submit]'); await wait(800);
  check('documented DNA needs a source', /needs a source/.test(await A.locator('#psay').textContent()));
  await rows.nth(1).locator('[name=dsrc]').fill('https://en.wikipedia.org/wiki/Cottagecore');
  await A.click('#fpage button[type=submit]'); await A.waitForSelector('#psay.ok');
  check('DNA is saved', sql("select jsonb_array_length(dna) || '|' || (dna->1->>'kind') from public.aesthetic_pages where aesthetic='cottagecore'") === '2|documented');
  check('the earlier version is kept in page history', Number(sql("select count(*) from public.aesthetic_page_revisions where aesthetic='cottagecore'")) === revs + 1);
  await A.screenshot({ path: SHOTS + '/cn-studio-dna.png', fullPage: true });
  check('members can’t edit DNA', /^200 \[\]|^4\d\d/.test(await rest(M, 'aesthetic_pages?aesthetic=eq.cottagecore', { method: 'PATCH', body: { dna: [] } })) && sql("select jsonb_array_length(dna) from public.aesthetic_pages where aesthetic='cottagecore'") === '2');

  // 2. Connections added in Studio.
  await go(A, '/studio.html#connections', 3000);
  await A.fill('#cform [name=a]', 'Cottagecore'); await A.fill('#cform [name=b]', 'Goblincore');
  await A.selectOption('#cform [name=kind]', 'visual_similarity');
  await A.fill('#cform [name=explanation]', 'Both romanticise rural life, one tidy and one muddy.');
  await A.click('#cform button[type=submit]'); await A.waitForSelector('#csay.ok');
  check('an admin’s connection is published straight away', sql("select status from public.aesthetic_connections where b='goblincore'") === 'published');
  await A.fill('#cform [name=a]', 'Goblincore'); await A.fill('#cform [name=b]', 'Cottagecore');
  await A.selectOption('#cform [name=kind]', 'visual_similarity'); await A.fill('#cform [name=explanation]', 'The same pair again, the other way round.');
  await A.click('#cform button[type=submit]'); await wait(800);
  check('the same connection can’t be published twice (either way round)', /already published/.test(await A.locator('#csay').textContent()));
  check('it’s in the activity log', Number(sql("select count(*) from public.audit_log where action='connection.added'")) >= 1);

  // 3. The aesthetic page.
  await go(M, '/#t-cottagecore', 6000);
  const dna = await M.locator('#feed .k-dna').textContent().catch(() => '');
  check('the page shows the DNA, grouped and marked', /Aesthetic DNA/.test(dna) && /Colour palette/.test(dna) && /Interpretation\s*Faded florals/.test(dna) && /Documented\s*Linen/.test(dna), dna);
  const conn = await M.locator('#feed .card', { hasText: 'Connections' }).first().textContent().catch(() => '');
  check('the page shows its connections with the explanation', /Goblincore/.test(conn) && /Looks alike: Both romanticise/.test(conn), conn);
  check('the hero links to the map and to suggesting a connection', (await M.locator('.hero .pmap').count()) === 1 && (await M.locator('.hero .pconnect').count()) === 1);
  await M.screenshot({ path: SHOTS + '/cn-page.png' });
  await go(V, '/#t-goblincore', 6000);
  check('it shows on the other aesthetic’s page too', /Looks alike: Both romanticise/.test(await V.locator('#feed .card', { hasText: 'Connections' }).first().textContent().catch(() => '')));

  // 4. A member suggests a connection.
  await go(M, '/#connect/cottagecore', 3000);
  await M.fill('#cnf [name=other]', 'Victorian'); await M.selectOption('#cnf [name=kind]', 'influence');
  await M.check('#cnf [name=dir][value=to]');
  await M.fill('#cnf [name=explanation]', 'Victorian nostalgia for the countryside shaped the cottage ideal.');
  await M.check('#cnf [name=basis][value=documented]');
  await M.click('#cnf button[type=submit]'); await wait(600);
  check('a documented suggestion needs a source', /needs a source/.test(await M.locator('#cnf .say').textContent()));
  await M.fill('#cnf [name=source]', 'https://en.wikipedia.org/wiki/Cottage_garden');
  await M.click('#cnf button[type=submit]'); await M.waitForSelector('text=waiting for review');
  check('the suggestion waits for review, with the direction right (Victorian → Cottagecore)', sql("select status || '|' || a || '|' || b || '|' || (suggested_by is not null) from public.aesthetic_connections where kind='influence'") === 'pending|victorian|cottagecore|true');
  check('the same suggestion can’t be sent twice', /^4\d\d/.test(await rest(M, 'aesthetic_connections', { method: 'POST', body: { a: 'victorian', a_title: 'Victorian', b: 'cottagecore', b_title: 'Cottagecore', kind: 'influence', explanation: 'Sent twice by mistake here.', status: 'pending', suggested_by: memberId } })));
  const sneaky = await rest(M, 'aesthetic_connections', { method: 'POST', body: { a: 'gothic', a_title: 'Gothic', b: 'cottagecore', b_title: 'Cottagecore', kind: 'palette', explanation: 'Trying to publish it myself.', status: 'published', suggested_by: memberId } });
  check('a member can’t publish a connection directly', /^4\d\d/.test(sneaky) || sql("select status from public.aesthetic_connections where a='gothic'") === 'pending', sneaky.slice(0, 120));
  sql("delete from public.aesthetic_connections where a='gothic'");
  check('a member can’t approve their own suggestion', /^200 \[\]/.test(await rest(M, 'aesthetic_connections?kind=eq.influence', { method: 'PATCH', body: { status: 'published' } })) && sql("select status from public.aesthetic_connections where kind='influence'") === 'pending');
  check('visitors don’t see suggestions waiting for review', !/Victorian nostalgia/.test(await rest(null, 'aesthetic_connections?select=explanation')));
  check('nobody can suggest without signing in', /^4\d\d/.test(await rest(null, 'aesthetic_connections', { method: 'POST', body: { a: 'gothic', a_title: 'Gothic', b: 'cottagecore', b_title: 'Cottagecore', kind: 'palette', explanation: 'Anonymous suggestion here.' } })));
  sql(`update public.user_roles set restricted=true where user_id='${memberId}'`);
  check('a restricted member can’t suggest', /^4\d\d/.test(await rest(M, 'aesthetic_connections', { method: 'POST', body: { a: 'gothic', a_title: 'Gothic', b: 'cottagecore', b_title: 'Cottagecore', kind: 'palette', explanation: 'Restricted member trying.', status: 'pending', suggested_by: memberId } })));
  sql(`update public.user_roles set restricted=false where user_id='${memberId}'`);
  await go(M, '/#connect/cottagecore', 3000);
  await M.fill('#cnf [name=other]', 'Fairycore'); await M.selectOption('#cnf [name=kind]', 'palette');
  await M.fill('#cnf [name=explanation]', 'Both use pastel greens and pinks.');
  await M.click('#cnf button[type=submit]'); await M.waitForSelector('text=waiting for review');
  await go(M, '/#contribute/mine', 3000);
  check('“Your contributions” lists suggested connections, waiting', /Suggested connections/.test(await M.locator('#app').textContent()) && (await M.locator('.conns li').count()) === 2 && /Waiting for review/.test(await M.locator('.conns').textContent()));

  // 5. Review in Studio.
  await go(A, '/studio.html#connections', 3000);
  check('Studio lists both suggestions with who sent them', (await A.locator('[data-cop="published"]').count()) === 2 && /Suggested by @cn_mae/.test(await A.locator('main').textContent()));
  await A.locator('article', { hasText: 'Victorian nostalgia' }).locator('[data-cop="published"]').click(); await A.waitForSelector('text=Accepted.');
  const card = A.locator('article', { hasText: 'pastel greens' });
  await card.locator('[name=note]').fill('Fairycore is closer to Cottagecore by setting than by palette.');
  await card.locator('[data-cop="declined"]').click(); await A.waitForSelector('text=Not accepted. The member was told.');
  const n = sql(`select string_agg(title || ' | ' || coalesce(body, ''), ' ## ' order by id) from public.notifications where user_id='${memberId}' and kind='edits'`);
  check('the member is told it was accepted', /connection between Victorian and Cottagecore was accepted/.test(n), n);
  check('…and why the other wasn’t', /Fairycore wasn’t accepted \| Fairycore is closer/.test(n), n);
  await go(M, '/#contribute/mine', 3000);
  const ml = await M.locator('.conns').textContent();
  check('the member sees both decisions and the message', /Accepted/.test(ml) && /Not accepted/.test(ml) && /closer to Cottagecore by setting/.test(ml));

  // 6. The map.
  await go(V, '/#map/cottagecore', 3500);
  check('the map draws the aesthetic and its connections', (await V.locator('#cmap .cnode').count()) === 3 && (await V.locator('#cmap .cedge').count()) === 2);
  const list = await V.locator('.clist').textContent();
  check('the list under it reads each connection from this side, with credit', /Influenced by\s*·\s*Victorian/.test(list) && /Looks alike\s*·\s*Goblincore/.test(list) && /Suggested by @cn_mae/.test(list) && /Documented/.test(list), list.replace(/\s+/g, ' ').slice(0, 300));
  await V.screenshot({ path: SHOTS + '/cn-map.png', fullPage: true });
  await V.locator('#cmap .cnode', { hasText: 'Victorian' }).click(); await wait(2500);
  check('choosing a name moves the map to it', (await V.evaluate(() => location.hash)) === '#map/victorian' && /Influenced\s*·\s*Cottagecore/.test(await V.locator('.clist').textContent()));
  sql(`update public.profiles set is_public=false where id='${memberId}'`);
  check('a private profile isn’t credited', !/cn_mae/.test(await rest(null, 'rpc/connection_graph', { method: 'POST', body: { slug: 'cottagecore' } })));
  sql(`update public.profiles set is_public=true where id='${memberId}'`);

  // 7. Removing.
  await go(A, '/studio.html#connections', 3000);
  A.once('dialog', d => d.accept());
  await A.locator('.clist-admin li', { hasText: 'Goblincore' }).locator('[data-cdel]').click(); await A.waitForSelector('text=Removed.');
  check('removing takes it off the map', !/goblincore/.test(await rest(null, 'rpc/connection_graph', { method: 'POST', body: { slug: 'cottagecore' } })));
  await go(A, '/studio.html#overview', 2500);
  check('the overview counts connections', /1\s*connections between aesthetics/.test(await A.locator('main').textContent()));

  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  sql("delete from public.aesthetic_connections; update public.aesthetic_pages set dna='[]' where aesthetic='cottagecore'");
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
