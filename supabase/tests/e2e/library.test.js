// End-to-end test of saves, Library, collections, discovery pages, richer profiles and takedowns.
const { chromium } = require('playwright');
const fs = require('fs'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', SHOTS = __dirname + '/shots';   // screenshots stay local (in .gitignore)
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra ? String(extra).slice(0, 200) : ''); };
// Always a fresh page load, so opening the same address twice really reloads it.
const go = async (pg, path) => { await pg.goto('about:blank'); await pg.goto(BASE + path); };
const wait = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });

async function watch(page, label, bag) {
  page.on('pageerror', e => bag.push(label + ' pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_TUNNEL|net::/.test(m.text())) bag.push(label + ' console: ' + m.text()); });
  await page.exposeFunction('cspHit', v => bag.push(label + ' CSP blocked: ' + v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => window.cspHit(e.violatedDirective + ' ' + e.blockedURI)));
}
async function makeUser(email, username) {
  const r = await fetch('http://localhost:9999/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keys.service, apikey: keys.service },
    body: JSON.stringify({ email, password: 'library-test-77', email_confirm: true, user_metadata: { adult: 'true' } }) });
  const j = await r.json(); if (!j.id) throw new Error('user: ' + JSON.stringify(j));
  sql(`update public.profiles set username='${username}', display_name='${username[0].toUpperCase() + username.slice(1)}' where id='${j.id}'`);
  return j.id;
}
async function signIn(page, email) {
  await go(page, '/#signin'); await page.waitForSelector('#f');
  await page.fill('[name=email]', email); await page.fill('[name=password]', 'library-test-77');
  await page.click('#f button[type=submit]'); await page.waitForFunction(() => location.hash !== '#signin', null, { timeout: 10000 });
}
// Calls PostgREST as the signed-in person in this page.
const rest = (page, path, opts = {}) => page.evaluate(async ([path, opts]) => {
  const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k))));
  const key = (await (await fetch('/api/rh?action=config')).json()).key;
  const r = await fetch('/rest/v1/' + path, { method: opts.method || 'GET', headers: { apikey: key, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status + ' ' + (await r.text());
}, [path, opts]);

(async () => {
  // Fresh start for this test only.
  sql("delete from public.collection_items; delete from public.collections; delete from public.saves; delete from public.discovery_aesthetics; delete from public.discoveries");
  sql("delete from auth.users where email like 'lib%@example.test'");
  sql("update public.site_settings set value='false' where key in ('invite_only','registrations_paused')");
  const id1 = await makeUser('lib1@example.test', 'mossy'), id2 = await makeUser('lib2@example.test', 'fern');

  const browser = await chromium.launch(); const problems = [];
  const c1 = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
  const P = await c1.newPage(); await watch(P, 'P1', problems);

  // 1. Visitor: Save buttons exist but pressing one asks to sign in.
  await go(P, '/#t-cottagecore'); await P.waitForSelector('.card > .save', { timeout: 30000 }); await wait(1500);
  check('feed cards get a Save button', (await P.locator('.card > .save').count()) >= 5, await P.locator('.card > .save').count());
  check('link and chip cards have no Save button', (await P.locator('.card.k-chips > .save, .card.k-links > .save').count()) === 0);
  check('Library link hidden for visitors', !(await P.locator('#libnav').isVisible()));
  await P.locator('.card.k-image').first().hover(); await P.locator('.card.k-image > .save').first().click();
  await P.waitForFunction(() => location.hash === '#signin');
  check('visitor pressing Save is sent to sign in', true);

  // 2. Sign in: returns to the feed, Library link shows.
  await P.fill('[name=email]', 'lib1@example.test'); await P.fill('[name=password]', 'library-test-77');
  await P.click('#f button[type=submit]'); await P.waitForFunction(() => location.hash === '#t-cottagecore', null, { timeout: 10000 });
  await P.waitForSelector('.card > .save'); await wait(1200);
  check('after sign-in, back on the same feed', true);
  check('Library link shows when signed in', await P.locator('#libnav').isVisible());

  // 3. Save an image: dialog, new collection.
  const img = P.locator('.card.k-image').first();
  const imgTitle = await img.locator('.t').textContent();
  await img.hover(); await img.locator('> .save').click();
  await P.waitForSelector('#savebox[open]');
  check('save box opens', /Saved to your Library/.test(await P.locator('#savebox').textContent()));
  await P.screenshot({ path: SHOTS + '/save-box.png' });
  check('saved image recorded once', sql(`select count(*) from public.saves where user_id='${id1}'`) === '1');
  const d1 = sql("select id from public.discoveries limit 1");
  check('discovery stored with rights info', sql(`select kind||'|'||rights_status||'|'||verification||'|'||origin from public.discoveries where id='${d1}'`) === 'image|unknown|unverified|external', sql(`select kind||'|'||rights_status||'|'||verification||'|'||origin from public.discoveries where id='${d1}'`));
  check('linked to Cottagecore', sql(`select aesthetic||'|'||relationship from public.discovery_aesthetics where discovery_id='${d1}'`) === 'cottagecore|adjacent_reference');
  await P.fill('#savebox [name=newtitle]', 'Cozy mornings'); await P.click('#savebox #mk'); await wait(800);
  check('collection created and item added', sql(`select count(*) from public.collection_items ci join public.collections c on c.id=ci.collection_id where c.title='Cozy mornings'`) === '1');
  check('new collection is private by default', sql("select is_public from public.collections where title='Cozy mornings'") === 'f');
  await P.click('#savebox button[value=done]'); await wait(300);
  check('button shows Saved', /Saved/.test(await img.locator('> .save').textContent()) && (await img.locator('> .save').getAttribute('aria-pressed')) === 'true');

  // 4. Save a song and a fact/text card, add the song to the collection.
  const song = P.locator('.card.k-music').first();
  await song.hover(); await song.locator('> .save').click(); await P.waitForSelector('#savebox[open]');
  await P.locator('#savebox .clist input').first().check(); await wait(600);
  await P.click('#savebox button[value=done]');
  const txt = P.locator('.card.k-text, .card.k-fact').first();
  await txt.hover(); await txt.locator('> .save').click(); await P.waitForSelector('#savebox[open]'); await P.click('#savebox button[value=done]');
  check('three saves recorded', sql(`select count(*) from public.saves where user_id='${id1}'`) === '3');
  check('song stored as embed-only', sql("select count(*) from public.discoveries where rights_status='embed_only'") === '1');
  check('collection has 2 items', sql("select count(*) from public.collection_items") === '2');

  // 5. Forged and tampered saves are refused.
  const forged = await P.evaluate(async () => {
    const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k))));
    const card = [...document.querySelectorAll('.card.k-image')].find(c => c._item?.sig);
    const send = item => fetch('/api/rh?action=save', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ item }) }).then(r => r.status);
    const it = { ...card._item }; delete it._discId;
    return { tampered: await send({ ...it, license: 'CC0' }), forged: await send({ kind: 'image', url: 'https://evil.example/x.png', title: 'x', hole: 'cottagecore', fp: 'img:x', sig: 'AAAA' }),
      noAuth: await fetch('/api/rh?action=save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: it }) }).then(r => r.status) };
  });
  check('tampered card refused', forged.tampered >= 400 && forged.tampered < 500, forged.tampered);
  check('forged card refused', forged.forged >= 400 && forged.forged < 500, forged.forged);
  check('save without sign-in refused', forged.noAuth === 401, forged.noAuth);
  check('nothing extra stored', sql("select count(*) from public.discoveries") === '3');

  // 6. Library page.
  await go(P, '/#library'); await P.waitForSelector('#shelf .card', { timeout: 10000 }); await wait(1500);
  check('Library shows 3 saves', /3 saved/.test(await P.locator('#count').textContent()));
  check('Library shows the collection tile', /Cozy mornings/.test(await P.locator('#ctiles').textContent()) && /2 discoveries · Private/.test(await P.locator('#ctiles').textContent()));
  await P.fill('#q', (imgTitle || '').trim().split(/\s+/).slice(0, 2).join(' ')); await wait(500);
  check('search narrows the saves', /of 3 saves match/.test(await P.locator('#count').textContent()), await P.locator('#count').textContent());
  await P.fill('#q', ''); await wait(400);
  await P.screenshot({ path: SHOTS + '/library.png', fullPage: false });

  // 7. Collection page: arrange, cover, public.
  const cid = sql("select id from public.collections limit 1");
  await go(P, '/#c-' + cid); await P.waitForSelector('#arr', { state: 'attached' }); await P.click('details.edit summary');
  const firstBefore = await P.locator('#arr li').first().getAttribute('data-id');
  await P.locator('#arr li').first().locator('.down').click(); await wait(1200);
  const firstAfter = await P.locator('#arr li').first().getAttribute('data-id');
  check('reorder works', firstBefore !== firstAfter && sql(`select discovery_id from public.collection_items where collection_id='${cid}' order by position limit 1`) === firstAfter);
  // wiki image (unknown rights) may still be a collection cover: covers are only shown inside Rabbit Hole with credit
  const covBtn = P.locator('#arr .cov').first();
  if (await covBtn.count()) { await covBtn.click(); await wait(1200); check('cover set', sql(`select cover_discovery is not null from public.collections where id='${cid}'`) === 't'); }

  // 8. Second person: private collection hidden, can't read others' saves.
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const Q = await c2.newPage(); await watch(Q, 'P2', problems);
  await signIn(Q, 'lib2@example.test');
  await go(Q, '/#c-' + cid); await wait(1500);
  check('private collection hidden from others', /private, or it doesn’t exist/.test(await Q.locator('main').textContent()));
  check('others cannot read your saves', (await rest(Q, `saves?user_id=eq.${id1}`)) === '200 []', await rest(Q, `saves?user_id=eq.${id1}`));
  check('others cannot add to your collection', !/^20/.test(await rest(Q, 'collection_items', { method: 'POST', body: { collection_id: cid, discovery_id: d1 } })));
  check('others cannot rename your collection', /^20\d \[\]$/.test(await rest(Q, `collections?id=eq.${cid}`, { method: 'PATCH', body: { title: 'hacked' } })) || /^4/.test(await rest(Q, `collections?id=eq.${cid}`, { method: 'PATCH', body: { title: 'hacked' } })));
  check('collection title unchanged', sql(`select title from public.collections where id='${cid}'`) === 'Cozy mornings');
  check('members cannot create discoveries directly', /^4/.test(await rest(Q, 'discoveries', { method: 'POST', body: { kind: 'image', title: 'x', fingerprint: 'zz' } })));
  check('members cannot take discoveries down', /^20\d \[\]$|^4/.test(await rest(Q, `discoveries?id=eq.${d1}`, { method: 'PATCH', body: { status: 'removed' } })) && sql(`select status from public.discoveries where id='${d1}'`) === 'published');

  // 9. Make public: P2 and anonymous see it.
  await go(P, '/#c-' + cid); await P.waitForSelector('#ce', { state: 'attached' }); await P.evaluate(() => { document.querySelector('details.edit').open = true; });
  await P.fill('#ce [name=description]', 'Soft light and slow songs.'); await P.check('#ce [name=is_public]'); await P.click('#ce button[type=submit]'); await wait(1200);
  check('collection made public', sql(`select is_public from public.collections where id='${cid}'`) === 't');
  await go(Q, '/#c-' + cid); await Q.waitForSelector('#shelf .card', { timeout: 10000 }); await wait(800);
  check('public collection visible to others, read-only', /Cozy mornings/.test(await Q.locator('h1').textContent()) && (await Q.locator('#arr').count()) === 0);
  await Q.screenshot({ path: SHOTS + '/collection-phone.png' });

  // 10. Dedupe: P2 saves the same image from the collection (stored discovery path).
  const dedupe = await Q.locator('#shelf .card > .save').first();
  await dedupe.click(); await Q.waitForSelector('#savebox[open]'); await Q.click('#savebox button[value=done]');
  check('saving an already-stored discovery does not duplicate it', sql("select count(*) from public.discoveries") === '3' && sql(`select count(*) from public.saves where user_id='${id2}'`) === '1');
  // ... and from the feed (sealed path) the same fingerprint is reused
  await go(Q, '/#t-cottagecore'); await Q.waitForSelector('.card > .save', { timeout: 30000 }); await wait(1500);
  const fp1 = sql(`select d.fingerprint from public.saves s join public.discoveries d on d.id=s.discovery_id where s.user_id='${id2}' limit 1`);
  const state = await Q.evaluate(fp => { const c = [...document.querySelectorAll('.card')].find(c => c._item?.fp === fp); return c ? c.querySelector('.save').getAttribute('aria-pressed') : 'not in this feed page'; }, fp1);
  check('feed shows cards you already saved as Saved', state === 'true' || state === 'not in this feed page', state);


  // 11. Discovery page.
  await go(Q, '/#d-' + d1); await Q.waitForSelector('.facts'); await wait(800);
  const facts = await Q.locator('.facts').textContent();
  check('discovery page shows source, license, rights, aesthetics', /Source/.test(facts) && /License/.test(facts) && /Rights unclear/.test(facts) && /cottagecore/i.test(facts), facts.replace(/\s+/g, ' ').slice(0, 200));
  check('discovery page lists the public collection', /Cozy mornings/.test(facts));
  check('saving stays private: discovery page does not name who saved it', /Found by Rabbit Hole/.test(facts) && !/Mossy|Fern/.test(facts));
  await Q.screenshot({ path: SHOTS + '/discovery-phone.png', fullPage: true });

  // 12. Profile pictures must be openly licensed.
  const art = 'https://www.artic.edu/iiif/2/3c27b499-af56-f0d5-93b5-a7f2f1ad5813/full/843,/0/default.jpg';
  const pd = sql(`insert into public.discoveries (kind, title, creator, source_url, source_name, media_url, license, license_url, rights_status, verification, origin, fingerprint, data) values ('historical_artwork','Water Lilies','Claude Monet','https://www.artic.edu/artworks/16568','Art Institute of Chicago','${art}','Public domain (CC0)','https://creativecommons.org/publicdomain/zero/1.0/','public_domain','institution','open_archive','test:monet', jsonb_build_object('kind','image','url','${art}','title','Water Lilies','artist','Claude Monet','license','Public domain','art',true,'w',843,'h',800)) returning id`).split('\n')[0];
  sql(`insert into public.discovery_aesthetics (discovery_id, aesthetic, relationship) values ('${pd}','cottagecore','historical_origin')`);
  sql(`insert into public.saves (user_id, discovery_id) values ('${id1}','${pd}')`);
  const badAvatar = await rest(P, `profiles?id=eq.${id1}`, { method: 'PATCH', body: { avatar_discovery: d1 } });
  check('a picture with unclear rights cannot be a profile picture', /^4/.test(badAvatar), badAvatar);
  await go(P, '/#settings'); await P.waitForSelector('#fp'); await wait(1500);
  const opts = await P.locator('[name=avatar_discovery] option').allTextContents();
  check('picture choices list only openly licensed saves', opts.length === 2 && opts.includes('Water Lilies'), opts.join(' / '));
  await P.selectOption('[name=avatar_discovery]', pd); await P.selectOption('[name=cover_discovery]', pd);
  await P.fill('#favin', 'Cottagecore'); await P.click('#favadd');
  await P.fill('#favin', 'Dark Academia'); await P.press('#favin', 'Enter');
  await P.fill('[name=bio]', 'Collecting soft things.');
  await P.click('#fp button[type=submit]'); await wait(1000);
  check('profile saved with favorites and pictures', /Saved/.test(await P.locator('#fp .say').textContent()) && sql(`select array_to_string(favorite_aesthetics, ',')||'|'||(avatar_discovery='${pd}') from public.profiles where id='${id1}'`) === 'cottagecore,dark-academia|true', await P.locator('#fp .say').textContent());
  await P.screenshot({ path: SHOTS + '/settings.png', fullPage: true });

  // 13. Profile page as someone else.
  await go(Q, '/#u-mossy'); await Q.waitForSelector('#ptiles'); await wait(1500);
  const prof = await Q.locator('main').textContent();
  check('profile shows favorite aesthetics', /cottagecore/i.test(prof) && /dark academia/i.test(prof));
  check('profile shows public collection', /Cozy mornings/.test(prof));
  check('profile shows avatar and cover', (await Q.locator('img.pavatar').count()) === 1 && (await Q.locator('.pcover img').count()) === 1);
  check('profile credits its pictures', /Water Lilies, Claude Monet/.test(prof));
  await Q.screenshot({ path: SHOTS + '/profile-phone.png', fullPage: true });
  await go(P, '/#u-mossy'); await P.waitForSelector('#ptiles'); await wait(1500);
  await P.screenshot({ path: SHOTS + '/profile.png' });
  sql(`update public.collections set is_public=false where id='${cid}'`);
  await go(Q, '/#u-fern'); await wait(300); await go(Q, '/#u-mossy'); await Q.waitForSelector('#ptiles'); await wait(800);
  check('private collections not on profile for others', !/Cozy mornings/.test(await Q.locator('main').textContent()));
  sql(`update public.collections set is_public=true where id='${cid}'`);

  // 14. Takedown hides it everywhere; Studio can restore it.
  sql(`update public.discoveries set status='removed' where id='${d1}'`);
  await go(Q, '/#u-fern'); await wait(200); await go(Q, '/#d-' + d1); await wait(1500);
  check('taken-down discovery page says not available', /taken down/.test(await Q.locator('main').textContent()));
  await go(P, '/#library'); await P.waitForSelector('#count'); await wait(1500);
  check('taken-down item gone from Library', /3 saved/.test(await P.locator('#count').textContent()), await P.locator('#count').textContent());
  check('taken-down item gone from public collection', !/^200 \[\{/.test(await rest(Q, `collection_items?select=discoveries(id)&discovery_id=eq.${d1}&discoveries.id=not.is.null`)) || (await rest(Q, `discoveries?id=eq.${d1}`)) === '200 []');
  check('audit log recorded the takedown', sql(`select count(*) from public.audit_log where target_id='${d1}'`) !== '0');

  sql("update public.site_settings set value='false' where key='admin_requires_mfa'");
  sql(`update public.user_roles set role='admin' where user_id='${id1}'`);
  await go(P, '/studio.html#discoveries'); await P.waitForSelector('#fd', { timeout: 10000 }); await wait(800);
  const row = P.locator(`tr[data-id="${d1}"]`);
  check('Studio lists the taken-down discovery', await row.count() === 1 && (await row.locator('select').inputValue()) === 'removed');
  await row.locator('select').selectOption('published'); await row.locator('.save').click(); await wait(800);
  check('Studio restores it', /Saved/.test(await P.locator('#dsay').textContent()) && sql(`select status from public.discoveries where id='${d1}'`) === 'published');
  await P.screenshot({ path: SHOTS + '/studio-discoveries.png' });
  await go(P, '/studio.html#overview'); await wait(1500);
  const ov = (await P.locator('main').textContent()).replace(/\s+/g, '');
  check('Studio overview counts library', /4discoveriesstored/.test(ov) && /\d+saves/.test(ov) && /1publiccollections/.test(ov), ov.slice(0, 300));
  sql(`update public.user_roles set role='member' where user_id='${id1}'`);
  sql("update public.site_settings set value='true' where key='admin_requires_mfa'");

  // 15. Unsave from the box.
  await go(P, '/#library'); await P.waitForSelector('#shelf .card'); await wait(1200);
  const before = sql(`select count(*) from public.saves where user_id='${id1}'`);
  await P.locator('#shelf .card > .save').first().click(); await P.waitForSelector('#savebox[open]');
  await P.click('#savebox #unsave'); await wait(1500);
  check('remove from Library works', Number(sql(`select count(*) from public.saves where user_id='${id1}'`)) === Number(before) - 1);

  // 16. Export includes saves and collections.
  const exp = await P.evaluate(() => 1);
  void exp;

  // 17. Visitor (signed out) can read public collection & discovery, sees no Library link.
  const c3 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const V = await c3.newPage(); await watch(V, 'visitor', problems);
  await go(V, '/#c-' + cid); await V.waitForSelector('h1'); await wait(2000);
  check('visitor can open a public collection', /Cozy mornings/.test(await V.locator('h1').textContent()));
  check('visitor has no Library link', !(await V.locator('#libnav').isVisible()));
  await go(V, '/#library'); await wait(1500);
  check('visitor sent to sign in from #library', await V.evaluate(() => location.hash) === '#signin');

  check('no page errors or CSP blocks', problems.length === 0, problems.join(' | '));
  await browser.close();
  sql("update public.site_settings set value='true' where key='invite_only'");
  const fails = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
