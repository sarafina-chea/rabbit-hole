// End-to-end test of Contribute and Review (migration 0007): sending pictures, links and
// knowledge; the automatic screening; privacy of pending uploads; Studio's review queue;
// publishing, asking for changes, not accepting, taking down; credits on the site.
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
    body: JSON.stringify({ email, password: 'contrib-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await page.goto(BASE + '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'contrib-test-77');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
const token = page => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k)))).access_token);
const call = async (page, action, body) => {
  const t = await token(page);
  const r = await fetch(BASE + '/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  return { ...(await r.json().catch(() => ({}))), http: r.status };
};
const rest = async (page, p, opts = {}) => {
  const t = page ? await token(page) : null;
  const r = await fetch(BASE + '/rest/v1/' + p, { method: opts.method || 'GET', headers: { apikey: keys.anon, ...(t ? { Authorization: 'Bearer ' + t } : {}), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
};
const base = { relationship: 'personal_expression', declaration: true };

(async () => {
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused')");
  sql("update public.site_settings set value='true' where key in ('submissions_paused','uploads_paused','auto_publish_paused')");
  sql("delete from public.submissions; delete from public.discoveries where origin='community'");
  fs.rmSync(STORE, { recursive: true, force: true });
  const adminId = await makeUser('contrib1@example.test', 'founder_c'), memberId = await makeUser('contrib2@example.test', 'rose_c'), otherId = await makeUser('contrib3@example.test', 'ivy_c');
  sql("update public.site_settings set value='false' where key='admin_requires_mfa'");
  sql(`update public.user_roles set role='admin' where user_id='${adminId}'`);
  const browser = await chromium.launch(); const problems = [];
  const ctx = () => browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });   // test pictures use a throwaway certificate
  const A = await (await ctx()).newPage(), M = await (await ctx()).newPage(), O = await (await ctx()).newPage(), V = await (await ctx()).newPage();
  for (const [p, n] of [[A, 'admin'], [M, 'member'], [O, 'other'], [V, 'visitor']]) p.on('pageerror', e => problems.push(n + ': ' + e.message));

  // Two test pictures, made in the browser: a PNG for the form, and a JPEG with hidden photo data.
  await go(V, '/');
  const pics = await V.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 900, height: 650 }), g = c.getContext('2d');
    g.fillStyle = '#e8d9b5'; g.fillRect(0, 0, 900, 650); g.fillStyle = '#5b7f3a'; for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(40 + i * 21, 400 + 60 * Math.sin(i), 30, 0, 7); g.fill(); }
    g.fillStyle = '#b3472f'; g.fillRect(320, 180, 260, 200);
    return { png: c.toDataURL('image/png').split(',')[1], jpg: c.toDataURL('image/jpeg', 0.9).split(',')[1] };
  });
  const pngPath = '/tmp/rh-test-garden.png'; fs.writeFileSync(pngPath, Buffer.from(pics.png, 'base64'));
  const jpg = Buffer.from(pics.jpg, 'base64');
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x16]), Buffer.from('Exif\0\0GPS-SECRET-LOC')]);
  const jpgWithExif = Buffer.concat([jpg.subarray(0, 2), exif, jpg.subarray(2)]);

  // 1. Closed: members can't send anything; the admin can try it out.
  await signIn(M, 'contrib2@example.test'); await signIn(O, 'contrib3@example.test'); await signIn(A, 'contrib1@example.test');
  check('Contribute link in the top bar for signed-in people', await M.locator('#contribnav').isVisible());
  await go(M, '/#contribute'); await M.waitForSelector('text=aren’t open yet');
  check('members see "not open yet" while contributions are closed', true);
  check('the server refuses members while closed', (await call(M, 'submit', { ...base, kind: 'knowledge', title: 'x', note: 'y'.repeat(50), sources: ['https://en.wikipedia.org/wiki/X'], aesthetics: ['Cottagecore'] })).http === 403);
  await go(A, '/#contribute'); await A.waitForSelector('#cf');
  check('the admin can try it while closed, and is told so', /As an admin you can try it out/.test(await A.locator('#app').textContent()));

  // 2. The admin uploads a picture through the form.
  await A.setInputFiles('#cf [name=file]', pngPath); await A.waitForSelector('#prev img');
  await A.fill('#cf [name=title]', 'Kitchen garden at dusk');
  await A.fill('#cf [name=note]', 'Tomatoes and herbs in our yard, the slow home life cottagecore is about.');
  await A.fill('#aes', 'cottagecore'); await A.click('#aesadd');
  await A.click('#cf button[type=submit]'); await wait(600);
  check('the form asks for the confirmation tick first', /tick the box/.test(await A.locator('#cf .say').textContent()));
  await A.check('#cf [name=rights_basis][value=own_work]'); await A.selectOption('#cf [name=own_license]', 'CC BY 4.0');
  await A.check('#cf [name=declaration]');
  await A.screenshot({ path: SHOTS + '/contribute-form.png', fullPage: true });
  await A.click('#cf button[type=submit]'); await A.waitForSelector('text=Sent for review', { timeout: 15000 });
  check('after sending: "Sent for review" with what the automatic check noted', /look at it before publishing/.test(await A.locator('#app').textContent()));
  const up = sql("select id||'|'||status||'|'||file_type||'|'||width||'x'||height||'|'||rights_basis||'|'||license from public.submissions where title='Kitchen garden at dusk'").split('|');
  check('stored as pending, resized JPEG, with rights', up[1] === 'pending' && up[2] === 'image/jpeg' && up[3] === '900x650' && up[4] === 'own_work' && up[5] === 'CC BY 4.0', up.join('|'));
  const upPath = sql(`select file_path from public.submissions where id='${up[0]}'`);
  check('the file is in the PRIVATE bucket only', fs.existsSync(path.join(STORE, 'contrib-pending', upPath)) && !fs.existsSync(path.join(STORE, 'contrib-public', upPath)));
  check('nobody can open it at a public address', (await fetch(`${BASE}/storage/v1/object/public/contrib-pending/${upPath}`)).status !== 200);
  check('a member can’t fetch it with their own sign-in', (await fetch(`${BASE}/storage/v1/object/authenticated/contrib-pending/${upPath}`, { headers: { apikey: keys.anon, Authorization: 'Bearer ' + await token(M) } })).status === 403);
  check('another member can’t get a viewing link for it', (await call(M, 'review-media', { id: up[0] })).http === 404);
  await A.screenshot({ path: SHOTS + '/contribute-mine.png', fullPage: true });

  // 3. Screening: what gets refused.
  const r1 = await call(A, 'submit', { ...base, kind: 'upload', title: 'Exif test', rights_basis: 'own_work', license: 'CC0 1.0', aesthetics: ['Cottagecore'], file: { data: jpgWithExif.toString('base64'), type: 'image/jpeg' } });
  const exPath = sql(`select file_path from public.submissions where id='${r1.id}'`);
  check('hidden photo data (location) is removed from JPEGs', r1.http === 200 && !fs.readFileSync(path.join(STORE, 'contrib-pending', exPath)).includes('GPS-SECRET-LOC') && r1.flags.some(f => /Hidden photo data/.test(f)), JSON.stringify(r1).slice(0, 160));
  const same = await call(A, 'submit', { ...base, kind: 'upload', title: 'Same again', rights_basis: 'own_work', license: 'CC0 1.0', aesthetics: ['Cottagecore'], file: { data: jpgWithExif.toString('base64'), type: 'image/jpeg' } });
  check('the same picture twice is refused', same.http === 400 && /already sent/.test(same.error), same.error);
  const fake = await call(A, 'submit', { ...base, kind: 'upload', title: 'Not a picture', rights_basis: 'own_work', license: 'CC0 1.0', aesthetics: ['Cottagecore'], file: { data: Buffer.from('<svg onload=alert(1)>').toString('base64'), type: 'image/png' } });
  check('a file that isn’t really a picture is refused (whatever it claims)', fake.http === 400 && /isn’t a JPEG, PNG or WebP/.test(fake.error), fake.error);
  // A picture someone found (here on Pinterest), with no license and no creator named: accepted for review.
  // Sent with two-step sign-in required: the admin role can still post (only reviewing needs it).
  sql("update public.site_settings set value='true' where key='admin_requires_mfa'");
  const found = await call(A, 'submit', { ...base, kind: 'upload', title: 'MCM living room', rights_basis: 'found', url: 'https://www.pinterest.com/pin/123456789/', aesthetics: ['Cottagecore'], file: { data: pics.png, type: 'image/png' } });
  sql("update public.site_settings set value='false' where key='admin_requires_mfa'");
  check('a found picture needs no license or creator, and the admin can post without two-step sign-in', found.http === 200 && found.status === 'pending', JSON.stringify(found.problems || found.error));
  const short = await call(A, 'submit', { ...base, kind: 'link', title: 'Short', url: 'https://bit.ly/abc', aesthetics: ['Vaporwave'] });
  check('shortened links are refused', short.http === 400 && /shortened/.test(short.error));
  const local = await call(A, 'submit', { ...base, kind: 'link', title: 'Local', url: 'https://localhost/admin', aesthetics: ['Vaporwave'] });
  check('links to private machines are refused', local.http === 400 && /public website/.test(local.error));
  const nosrc = await call(A, 'submit', { ...base, kind: 'knowledge', title: 'A claim', note: 'Vaporwave began in 2010 on a forum, according to people who were there at the time.', aesthetics: ['Vaporwave'] });
  check('knowledge without a source is refused', nosrc.http === 400 && /source/.test(nosrc.error));
  const hate = await call(A, 'submit', { ...base, kind: 'knowledge', title: 'Poster', note: 'An aesthetic that glorifies fascist imagery and far-right ideology for young people.', sources: ['https://example.org/a'], aesthetics: ['Vaporwave'] });
  check('hateful content is refused', hate.http === 400 && /against Rabbit Hole’s rules/.test(hate.error), hate.error);
  check('…and the refusal is logged without the content', sql("select count(*) from public.audit_log where action='submission.refused'") >= '1');
  const bad = await call(A, 'submit', { ...base, kind: 'link', title: 'A poster', url: 'https://example.org/a', aesthetics: ['Nazi Chic'] });
  check('blocked aesthetics can’t be chosen', bad.http === 400 && /couldn’t find|isn’t available/.test(bad.error), bad.error);
  const multi = await call(A, 'submit', { kind: 'link', title: 'x', url: 'http://example.org', aesthetics: [] });
  check('every problem is listed at once', multi.http === 400 && multi.problems.length >= 4, multi.problems.join(' / '));

  // 4. Open to members: a link through the form, knowledge, limits, uploads still closed.
  sql("update public.site_settings set value='false' where key='submissions_paused'");
  await go(M, '/#contribute/vaporwave'); await M.waitForSelector('#cf');
  check('“Contribute to this aesthetic” pre-fills the aesthetic', /Vaporwave/.test(await M.locator('#chosen').textContent()));
  check('uploads still say “not open yet” to members', /Picture uploads aren’t open yet/.test(await M.locator('#cf').textContent()));
  await M.check('#cf input[name=kind][value=link]');
  await M.fill('#cf [name=url]', 'https://www.youtube.com/watch?v=aQkPcPqTq4M');
  await M.fill('#cf [name=title]', 'Macintosh Plus – リサフランク420 / 現代のコンピュー');
  await M.fill('#cf [name=creator]', 'Macintosh Plus');
  await M.selectOption('#cf [name=relationship]', 'historical_origin');
  await M.check('#cf [name=declaration]');
  await M.click('#cf button[type=submit]'); await M.waitForSelector('text=Sent for review', { timeout: 15000 });
  const link = sql("select id||'|'||status||'|'||(card->>'kind')||'|'||(card->>'id') from public.submissions where user_id='" + memberId + "' and kind='link'").split('|');
  check('a YouTube link becomes a video card, pending', link[1] === 'pending' && link[2] === 'video' && link[3] === 'aQkPcPqTq4M', link.join('|'));
  const dupe = await call(O, 'submit', { ...base, kind: 'link', title: 'Again', url: 'https://www.youtube.com/watch?v=aQkPcPqTq4M', aesthetics: ['Vaporwave'] });
  check('a link someone already sent is refused', dupe.http === 400 && /already sent/.test(dupe.error));
  const know = await call(M, 'submit', { ...base, kind: 'knowledge', title: 'Where the name came from', note: 'The name plays on “vaporware”, software that is announced but never released, a joke about consumer promises.', sources: ['https://en.wikipedia.org/wiki/Vaporwave'], aesthetics: ['Vaporwave'] });
  check('knowledge with a source is accepted for review', know.http === 200 && know.status === 'pending');
  const third = await call(M, 'submit', { ...base, kind: 'link', title: 'Floral Shoppe', url: 'https://open.spotify.com/album/5cEzR8V8EWnHkB0HBxT9Fz', aesthetics: ['Vaporwave'] });
  check('a Spotify album link is accepted', third.http === 200);
  const fourth = await call(M, 'submit', { ...base, kind: 'link', title: 'Four', url: 'https://example.org/four', aesthetics: ['Vaporwave'] });
  check('new members are limited to 3 a day', fourth.http === 429 && /3 contributions a day/.test(fourth.error), fourth.error);
  const mup = await call(O, 'submit', { ...base, kind: 'upload', title: 'x', rights_basis: 'own_work', license: 'CC0 1.0', aesthetics: ['Cottagecore'], file: { data: jpg.toString('base64'), type: 'image/jpeg' } });
  check('the server refuses member uploads while uploads are closed', mup.http === 403);

  // 5. The database itself: no way around the server.
  check('members can’t write submissions directly', /^4\d\d/.test(await rest(M, 'submissions', { method: 'POST', body: { user_id: memberId, kind: 'link', title: 'x', aesthetics: ['vaporwave'], relationship: 'influence', rights_basis: 'link_only', status: 'published' } })));
  check('members can’t publish their own by editing it', /^(4\d\d|200 \[\])/.test(await rest(M, `submissions?id=eq.${link[0]}`, { method: 'PATCH', body: { status: 'published' } })) && sql(`select status from public.submissions where id='${link[0]}'`) === 'pending');
  check('members see only their own submissions', JSON.parse((await rest(O, 'submissions?select=id')).slice(4)).length === 0);
  check('visitors see none', /^(200 \[\]|401|403)/.test(await rest(null, 'submissions?select=id')));
  check('members can’t read internal notes', /^(200 \[\]|4\d\d)/.test(await rest(M, 'submission_notes?select=*')));
  check('members can’t review', (await call(M, 'review', { id: link[0], decision: 'publish' })).http === 403);

  // 6. Studio → Review.
  await go(A, '/studio.html#review'); await A.waitForSelector('article.sub', { timeout: 15000 });
  const cards = await A.locator('article.sub').count();
  check('the queue lists what’s waiting', cards === 6, cards);
  await A.waitForSelector(`article.sub[data-id="${up[0]}"] .subpic img`, { timeout: 10000 });
  check('pending pictures show through a short-lived private link', /\/object\/sign\//.test(await A.locator(`article.sub[data-id="${up[0]}"] .subpic img`).getAttribute('src')));
  check('the reviewer sees the automatic check’s notes', /look at it before publishing/.test(await A.locator(`article.sub[data-id="${up[0]}"] .flags`).textContent()));
  await A.screenshot({ path: SHOTS + '/studio-review.png', fullPage: true });
  // Publish the picture.
  await A.locator(`article.sub[data-id="${up[0]}"] [name=note]`).fill('Nice test photo.');
  await A.locator(`article.sub[data-id="${up[0]}"] button[data-d=publish]`).click(); await A.waitForSelector('#rsay.ok', { timeout: 15000 });
  const pub = sql(`select s.status||'|'||d.origin||'|'||d.rights_status||'|'||d.kind||'|'||(d.discovered_by='${adminId}')||'|'||(d.data->>'by')||'|'||d.license from public.submissions s join public.discoveries d on d.id=s.discovery_id where s.id='${up[0]}'`).split('|');
  check('publishing creates a credited community discovery with its license', pub.join('|') === 'published|community|open_license|original_work|true|founder_c|CC BY 4.0', pub.join('|'));
  check('the picture moved to the public bucket and left the private one', fs.existsSync(path.join(STORE, 'contrib-public', upPath)) && !fs.existsSync(path.join(STORE, 'contrib-pending', upPath)));
  const fid = sql("select id from public.submissions where title='MCM living room'");
  const fpub = await call(A, 'review', { id: fid, decision: 'publish' });
  check('a published found picture is marked rights unknown and credits its source', fpub.http === 200 && sql(`select d.rights_status||'|'||coalesce(d.license,'')||'|'||(d.data->>'source') from public.submissions s join public.discoveries d on d.id=s.discovery_id where s.id='${fid}'`) === 'unknown||https://www.pinterest.com/pin/123456789/');
  check('the internal note was saved', sql(`select note from public.submission_notes where submission_id='${up[0]}'`) === 'Nice test photo.');
  // Ask for changes on the member's link; not accept the knowledge (message required).
  await A.locator(`article.sub[data-id="${link[0]}"] button[data-d=changes]`).click(); await wait(800);
  check('asking for changes needs a message', /Write a short message/.test(await A.locator('#rsay').textContent()));
  await A.locator(`article.sub[data-id="${link[0]}"] [name=message]`).fill('Please use the official upload from the artist’s channel if there is one, and add the year.');
  await A.locator(`article.sub[data-id="${link[0]}"] button[data-d=changes]`).click(); await A.waitForSelector('#rsay.ok');
  await A.locator(`article.sub[data-id="${know.id}"] [name=message]`).fill('Thanks! This is already in the page’s history section.');
  await A.locator(`article.sub[data-id="${know.id}"] button[data-d=reject]`).click(); await A.waitForSelector('#rsay.ok');
  await A.locator(`article.sub[data-id="${third.id}"] button[data-d=publish]`).click(); await A.waitForSelector('#rsay.ok');

  // 7. The member sees decisions and messages, changes the link and sends it again.
  await go(M, '/#contribute/mine'); await M.waitForSelector('.sublist');
  const mt = await M.locator('.sublist').textContent();
  check('member sees "Changes requested" with the reviewer’s message', /Changes requested/.test(mt) && /official upload/.test(mt));
  check('member sees "Not accepted" with the reason', /Not accepted/.test(mt) && /already in the page’s history/.test(mt));
  check('member sees "Published" with a link to it', /Published/.test(mt) && (await M.locator('.sublist a[href^="#d-"]').count()) === 1);
  await M.screenshot({ path: SHOTS + '/contribute-decisions.png', fullPage: true });
  await M.click('.sublist a[href^="#contribute/edit/"]'); await M.waitForSelector('#cf');
  check('the edit page shows the reviewer’s message', /official upload/.test(await M.locator('#app').textContent()));
  await M.fill('#cf [name=date_label]', '2011'); await M.check('#cf [name=declaration]');
  await M.click('#cf button[type=submit]'); await M.waitForSelector('text=Sent for review', { timeout: 15000 });
  check('sent again: back to waiting, with the change', sql(`select status||'|'||date_label from public.submissions where id='${link[0]}'`) === 'pending|2011');
  // Withdraw one (the other member's link).
  const w = await call(O, 'submit', { ...base, kind: 'link', title: 'Withdraw me', url: 'https://example.org/withdraw', aesthetics: ['Cottagecore'] });
  await go(O, '/#contribute/mine'); await O.waitForSelector('.sublist .wd'); O.once('dialog', d => d.accept()); await O.click('.sublist .wd'); await wait(1200);
  check('a member can withdraw one that isn’t published', sql(`select status from public.submissions where id='${w.id}'`) === 'withdrawn');

  // 8. On the site: credited cards, the aesthetic page, the profile.
  const discId = sql(`select discovery_id from public.submissions where id='${up[0]}'`);
  await go(V, '/#d-' + discId); await V.waitForSelector('.card.k-image img', { timeout: 15000 });
  check('the published picture shows on its discovery page', /^https:\/\/.*\/storage\/v1\/object\/public\/contrib-public\//.test(await V.locator('.card.k-image img').first().getAttribute('src')) && await V.locator('.card.k-image img').first().evaluate(i => i.complete && i.naturalWidth > 0));
  check('…credited “Shared by @founder_c”, linking to the profile', (await V.locator('.card .byline a[href="#u-founder_c"]').count()) >= 1);
  const pageApi = await (await fetch(BASE + '/api/rh?action=page&slug=cottagecore')).json();
  check('it is linked to the Cottagecore page', pageApi.items.some(d => d.id === discId));
  const spot = sql(`select discovery_id from public.submissions where id='${third.id}'`);
  await go(V, '/#d-' + spot); await V.waitForSelector('.card.k-embed iframe', { timeout: 15000 });
  check('a Spotify album plays from Spotify’s own player', /open\.spotify\.com\/embed\/album\/5cEzR8V8EWnHkB0HBxT9Fz/.test(await V.locator('.card.k-embed iframe').getAttribute('src')));
  await go(V, '/#u-founder_c'); await V.waitForSelector('#pcontribs:not([hidden]) .card', { timeout: 15000 });
  check('the contributor’s profile lists their contributions', (await V.locator('#pcontrib .card').count()) === 2);
  await V.screenshot({ path: SHOTS + '/profile-contributions.png', fullPage: true });

  // 9. Taking one down hides it everywhere.
  await go(A, '/studio.html#review'); await A.waitForSelector('#rf'); await A.selectOption('#rf [name=only]', 'published'); await A.click('#rf button'); await A.waitForSelector(`article.sub[data-id="${third.id}"]`);
  A.once('dialog', d => d.accept());
  await A.locator(`article.sub[data-id="${third.id}"] button[data-d=remove]`).click(); await A.waitForSelector('#rsay.ok');
  check('taking down hides the discovery', sql(`select d.status||'|'||s.status from public.discoveries d join public.submissions s on s.discovery_id=d.id where s.id='${third.id}'`) === 'removed|removed');
  check('decisions are in the activity log', sql("select count(distinct action) from public.audit_log where action in ('submission.sent','submission.published','submission.changes_requested','submission.rejected','submission.removed')") === '5');
  await go(A, '/studio.html#overview'); await A.waitForSelector('text=Live numbers');
  check('Studio overview counts contributions', /contributions waiting for review/.test(await A.locator('main').textContent()));

  sql("update public.site_settings set value='true' where key in ('submissions_paused','uploads_paused','admin_requires_mfa')");
  check('no page errors', problems.length === 0, problems.join(' | '));
  await browser.close();
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
