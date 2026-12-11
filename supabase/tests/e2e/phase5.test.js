// End-to-end test of the rest of Phase 5 (migration 0011): trust levels that change with a
// member's record (and by hand in Studio), auto-publishing for trusted members, adding a
// contribution to a collection, suggested edits (sent, accepted with credit, declined,
// withdrawn), and page history with restore. Needs the local test stack (README.md).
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
  sql(`delete from auth.users where email='${email}' or id in (select id from public.profiles where username='${username}')`);
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'p5-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'p5-test-77');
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
const role = id => sql(`select role from public.user_roles where user_id='${id}'`);

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused','submissions_paused','admin_requires_mfa')");
  sql("update public.site_settings set value='true' where key='auto_publish_paused'");
  sql("update public.site_settings set value='50' where key='daily_submissions_new'");
  sql("update public.site_settings set value='2' where key='trust_established_after'; update public.site_settings set value='3' where key='trust_trusted_after'");
  sql("delete from public.page_suggestions; delete from public.aesthetic_page_revisions; delete from public.aesthetic_pages where aesthetic='cottagecore'; delete from public.submissions; delete from public.discoveries where origin='community'");
  const adminId = await makeUser('p5a@example.test', 'founder_s'), memberId = await makeUser('p5m@example.test', 'mae_s'), otherId = await makeUser('p5o@example.test', 'oto_s');
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  sql(`insert into public.aesthetic_pages (aesthetic, title, facts) values ('cottagecore', 'Cottagecore', '[{\"text\":\"Cottagecore grew popular online around 2018.\",\"kind\":\"interpretation\",\"by\":\"oto_s\"}]')`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  const [A, M, O, V] = await Promise.all([1, 2, 3, 4].map(async () => (await ctx()).newPage()));
  [[A, 'admin'], [M, 'member'], [O, 'other'], [V, 'visitor']].forEach(([p, n]) => p.on('pageerror', e => problems.push(n + ': ' + e.message)));
  for (const [p, e] of [[A, 'p5a'], [M, 'p5m'], [O, 'p5o']]) await signIn(p, e + '@example.test');
  const link = (p, n) => call(p, 'submit', { ...base, kind: 'link', title: 'Find ' + n, url: 'https://example.org/find-' + n, aesthetics: ['Cottagecore'] });

  // 1. Levels go up as posts are published.
  const subs = [];
  for (let i = 1; i <= 3; i++) subs.push(await link(M, 'm' + i));
  await go(M, '/#contribute'); await M.waitForSelector('#cf');
  check('the Contribute page shows the member’s level and daily limit', /New member/.test(await M.locator('.level').textContent()) && /up to 50 a day/.test(await M.locator('.level').textContent()));
  await call(A, 'review', { id: subs[0].id, decision: 'publish' });
  check('one published post: still a member', role(memberId) === 'member');
  await call(A, 'review', { id: subs[1].id, decision: 'publish' });
  check('two published posts: established (test setting)', role(memberId) === 'established');
  await go(M, '/#contribute'); await M.waitForSelector('.level');
  check('the page says so, with the higher limit', /Established/.test(await M.locator('.level').textContent()) && /up to 10 a day/.test(await M.locator('.level').textContent()));
  await call(A, 'review', { id: subs[2].id, decision: 'publish' });
  check('three: trusted', role(memberId) === 'trusted');
  check('level changes are logged', sql(`select count(*) from public.audit_log where action='trust.changed' and target_id='${memberId}'`) === '2');

  // 2. Trusted members' links can skip review, only if the founder allows it.
  const held = await link(M, 'm4');
  check('while “Nothing publishes without review” is on, it waits', held.status === 'pending');
  sql("update public.site_settings set value='false' where key='auto_publish_paused'");
  const auto = await link(M, 'm5');
  check('with it off, a trusted member’s link publishes straight away', auto.status === 'published', JSON.stringify(auto));
  sql("update public.site_settings set value='true' where key='auto_publish_paused'");

  // 3. A takedown puts them back to the first level.
  await call(A, 'review', { id: subs[0].id, decision: 'remove', message: 'Duplicate of an existing find.' });
  check('a takedown puts a member back to “member”', role(memberId) === 'member');

  // 4. Levels by hand in Studio stay until “Back to automatic”.
  await go(A, '/studio.html#members'); await A.waitForSelector(`tr[data-id="${otherId}"]`);
  await A.selectOption(`tr[data-id="${otherId}"] [name=role]`, 'trusted'); await A.click(`tr[data-id="${otherId}"] .save`); await A.waitForSelector('#msay.ok');
  check('setting a level by hand marks it as set by hand', role(otherId) === 'trusted' && sql(`select trust_manual from public.user_roles where user_id='${otherId}'`) === 't');
  const op = await link(O, 'o1'); await call(A, 'review', { id: op.id, decision: 'publish' });
  check('automatic levels leave it alone', role(otherId) === 'trusted');
  await A.waitForSelector(`tr[data-id="${otherId}"] .auto`);
  await A.screenshot({ path: SHOTS + '/studio-members.png', fullPage: true });
  await A.click(`tr[data-id="${otherId}"] .auto`); await A.waitForSelector('#msay.ok');
  check('“Back to automatic” works it out again', role(otherId) === 'member' && /now member/.test(await A.locator('#msay').textContent()));
  await A.check(`tr[data-id="${otherId}"] [name=restricted]`); await A.click(`tr[data-id="${otherId}"] .save`); await A.waitForSelector('#msay.ok');
  check('“Can’t contribute” in Members stops posts', (await link(O, 'o2')).http === 403);
  check('…and suggested edits', (await call(O, 'suggest', { aesthetic: 'cottagecore', kind: 'decade', text: '2010s' })).http === 403);
  await A.waitForSelector(`tr[data-id="${otherId}"] [name=restricted]`);
  await A.uncheck(`tr[data-id="${otherId}"] [name=restricted]`); await A.click(`tr[data-id="${otherId}"] .save`); await A.waitForSelector('#msay.ok');
  check('restricting by hand doesn’t fix the level', sql(`select trust_manual from public.user_roles where user_id='${otherId}'`) === 'f');

  // 5. Add a contribution to one of your collections.
  const col = sql(`insert into public.collections (owner, title) values ('${memberId}', 'Garden ideas') returning id`).split('\n')[0];
  const theirs = sql(`insert into public.collections (owner, title) values ('${otherId}', 'Not yours') returning id`).split('\n')[0];
  check('someone else’s collection is refused', (await call(M, 'submit', { ...base, kind: 'link', title: 'Seed swap', url: 'https://example.org/seeds', aesthetics: ['Cottagecore'], collection_id: theirs })).http === 400);
  await go(M, '/#contribute'); await M.waitForSelector('#cf [name=collection_id]');
  check('the form offers your collections', /Garden ideas/.test(await M.locator('#cf [name=collection_id]').textContent()));
  const withCol = await call(M, 'submit', { ...base, kind: 'link', title: 'Seed swap', url: 'https://example.org/seeds', aesthetics: ['Cottagecore'], collection_id: col });
  await call(A, 'review', { id: withCol.id, decision: 'publish' });
  check('once published, it’s in the collection', sql(`select count(*) from public.collection_items ci join public.submissions s on s.discovery_id=ci.discovery_id where s.id='${withCol.id}' and ci.collection_id='${col}'`) === '1');

  // 6. Suggested edits.
  await go(M, '/#t-cottagecore'); await M.waitForSelector('.psuggest', { timeout: 30000 });
  await M.click('.psuggest'); await M.waitForSelector('#sf');
  await M.fill('#sf [name=text]', 'The word cottagecore was first used on Tumblr in 2018.');
  await M.check('#sf [name=fact_kind][value=documented]');
  await M.click('#sf button[type=submit]'); await wait(700);
  check('a documented fact needs a source', /need a source/.test(await M.locator('#sf .say').textContent()));
  await M.fill('#sf [name=source]', 'https://en.wikipedia.org/wiki/Cottagecore');
  await M.screenshot({ path: SHOTS + '/suggest-form.png', fullPage: true });
  await M.click('#sf button[type=submit]'); await M.waitForSelector('text=Sent. Thank you');
  const corr = await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'correct_fact', fact_index: 0, text: 'Cottagecore grew popular online around 2018, and boomed in 2020.', note: 'Lockdowns made it bigger.' });
  const rel = await call(M, 'suggest', { aesthetic: 'Cottagecore', kind: 'related', related: 'Fairycore', note: 'Both romanticise nature and folklore.' });
  const dec = await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'decade', text: '1990s' });
  check('corrections, related aesthetics and decades are accepted for review', [corr, rel, dec].every(x => x.http === 200), JSON.stringify([corr, rel, dec]));
  check('a too-short introduction is refused', (await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'intro', text: 'Short.' })).http === 400);
  check('an unknown related aesthetic is refused', (await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'related', related: 'Not An Aesthetic Zzz', note: 'x' })).http === 400);
  const wd = await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'add_fact', text: 'A fact I changed my mind about.', fact_kind: 'interpretation' });
  check('a waiting suggestion can be withdrawn', (await call(M, 'suggest-withdraw', { id: wd.id })).http === 200 && sql(`select status from public.page_suggestions where id='${wd.id}'`) === 'withdrawn');
  check('members can’t read others’ suggestions', /^200 \[\]/.test(await rest(O, `page_suggestions?select=*&user_id=eq.${memberId}`)));
  check('members can’t write suggestions directly', /^4\d\d/.test(await rest(M, 'page_suggestions', { method: 'POST', body: { user_id: memberId, aesthetic: 'cottagecore', kind: 'decade', text: 'x', status: 'accepted' } })));
  check('members can’t accept suggestions', (await call(M, 'suggest-review', { id: dec.id, decision: 'accept' })).http === 403);
  check('nothing on the page changed yet', sql("select jsonb_array_length(facts)||'|'||coalesce(decade,'') from public.aesthetic_pages where aesthetic='cottagecore'") === '1|');

  // 7. The founder decides in Studio → Edits.
  await go(A, '/studio.html#edits'); await A.waitForSelector('article.sug', { timeout: 15000 });
  check('Studio lists the waiting suggestions', (await A.locator('article.sug').count()) === 4, await A.locator('article.sug').count());
  await A.screenshot({ path: SHOTS + '/studio-edits.png', fullPage: true });
  const addId = sql("select id from public.page_suggestions where kind='add_fact' and status='pending'");
  await A.fill(`article.sug[data-id="${addId}"] [name=text]`, 'The word “cottagecore” was first used on Tumblr in 2018.');
  await A.click(`article.sug[data-id="${addId}"] button[data-d=accept]`); await A.waitForSelector('#esay.ok');
  const facts = JSON.parse(sql("select facts from public.aesthetic_pages where aesthetic='cottagecore'"));
  check('accepting adds the fact with the founder’s wording, credited', facts.length === 2 && facts[1].text.includes('“cottagecore”') && facts[1].by === 'mae_s' && facts[1].source === 'https://en.wikipedia.org/wiki/Cottagecore', JSON.stringify(facts[1]));
  await A.click(`article.sug[data-id="${corr.id}"] button[data-d=accept]`); await A.waitForSelector('#esay.ok');
  const f0 = JSON.parse(sql("select facts->0 from public.aesthetic_pages where aesthetic='cottagecore'"));
  check('a correction keeps the original credit and adds the improver', /boomed in 2020/.test(f0.text) && f0.by === 'oto_s' && (f0.improved_by || []).includes('mae_s'), JSON.stringify(f0));
  await A.click(`article.sug[data-id="${rel.id}"] button[data-d=accept]`); await A.waitForSelector('#esay.ok');
  check('a related aesthetic is added', sql("select array_to_string(related, ',') from public.aesthetic_pages where aesthetic='cottagecore'") === 'Fairycore');
  await A.click(`article.sug[data-id="${dec.id}"] button[data-d=decline]`); await wait(600);
  check('declining needs a message', /short message/.test(await A.locator('#esay').textContent()));
  await A.fill(`article.sug[data-id="${dec.id}"] [name=message]`, 'Most sources date it to the late 2010s.');
  await A.click(`article.sug[data-id="${dec.id}"] button[data-d=decline]`); await A.waitForSelector('#esay.ok');
  check('declined, with the message stored', sql(`select status||'|'||review_note from public.page_suggestions where id='${dec.id}'`) === 'declined|Most sources date it to the late 2010s.');

  // 8. The member sees the decisions; the page credits them.
  await go(M, '/#contribute/mine'); await M.waitForSelector('.suglist');
  const mine = await M.locator('.suglist').textContent();
  check('the member sees accepted and declined suggestions, with the message', /Accepted/.test(mine) && /Not accepted/.test(mine) && /late 2010s/.test(mine));
  const api = await (await fetch(BASE + '/api/rh?action=page&slug=cottagecore')).json();
  check('the page lists who improved it', (api.credits || []).includes('mae_s'), JSON.stringify(api.credits));
  await go(V, '/#t-cottagecore'); await V.waitForSelector('.card.k-notes .pcredits', { timeout: 30000 });
  check('the notes card credits them', /Improved by @mae_s/.test(await V.locator('.card.k-notes').textContent()) && /added by @mae_s/.test(await V.locator('.card.k-notes').textContent()));
  await V.screenshot({ path: SHOTS + '/page-credits.png' });

  // 9. Page history, editing keeps credit, and restoring.
  check('each accepted change kept the version before it', Number(sql("select count(*) from public.aesthetic_page_revisions where aesthetic='cottagecore'")) >= 4);
  await go(A, '/studio.html#pages/cottagecore'); await A.waitForSelector('#phist .hrest');
  await A.click('#fpage button[type=submit]'); await A.waitForSelector('#psay.ok');
  const kept = JSON.parse(sql("select facts from public.aesthetic_pages where aesthetic='cottagecore'"));
  check('saving the page in Studio keeps members’ credit', kept[1]?.by === 'mae_s' && (kept[0]?.improved_by || []).includes('mae_s'));
  await A.waitForSelector('#phist .hrest');
  const oldest = A.locator('#phist li:has(.hrest)').last();
  A.once('dialog', d => d.accept());
  await oldest.locator('.hrest').click(); await A.waitForSelector('#psay.ok');
  check('restoring an earlier version puts it back', sql("select jsonb_array_length(facts)||'|'||cardinality(related) from public.aesthetic_pages where aesthetic='cottagecore'") === '1|0');

  // 10. Closed switch: members can't suggest; the founder can.
  sql("update public.site_settings set value='true' where key='submissions_paused'");
  check('while contributions are closed, members can’t suggest', (await call(M, 'suggest', { aesthetic: 'cottagecore', kind: 'decade', text: '2010s' })).http === 403);
  check('…but the founder can', (await call(A, 'suggest', { aesthetic: 'cottagecore', kind: 'decade', text: '2010s' })).http === 200);
  check('everything is in the activity log', sql("select count(distinct action) from public.audit_log where action in ('suggestion.sent','suggestion.accepted','suggestion.declined','suggestion.withdrawn','trust.automatic','page.edit')") === '6');

  sql("update public.site_settings set value='3' where key='daily_submissions_new'");
  sql("update public.site_settings set value='5' where key='trust_established_after'; update public.site_settings set value='20' where key='trust_trusted_after'");
  sql("update public.site_settings set value='true' where key in ('submissions_paused','admin_requires_mfa')");
  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
