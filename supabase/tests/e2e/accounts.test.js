const { chromium } = require('playwright');
const fs = require('fs'), crypto = require('crypto'), { execSync } = require('child_process');
const BASE = 'http://localhost:8080', MAIL = __dirname + '/mail';
const sql = q => execSync(`psql -h 127.0.0.1 -p 54329 -U postgres -d rh2 -tAqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
function totp(secret) {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += a.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[19] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const newestMailFor = async (to, since) => {
  for (let i = 0; i < 40; i++) {
    const files = fs.readdirSync(MAIL).filter(f => parseFloat(f) > since).sort();
    for (const f of files.reverse()) { const t = fs.readFileSync(MAIL + '/' + f, 'utf8'); if (t.includes('To: ' + to) || t.includes(to)) return t; }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('no mail for ' + to);
};
const linkIn = t => { const flat = t.replace(/=\r?\n/g, '').replace(/=3D/g, '='); return flat.match(/https?:\/\/localhost:8080\/auth\/v1\/verify\?[^"'\s<>]+/)[0].replace(/&amp;/g, '&'); };

async function watch(page, label, bag) {
  page.on('pageerror', e => bag.push(label + ' pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_TUNNEL|net::/.test(m.text())) bag.push(label + ' console: ' + m.text()); });
  await page.exposeFunction('cspHit', v => bag.push(label + ' CSP blocked: ' + v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => window.cspHit(e.violatedDirective + ' ' + e.blockedURI)));
}

(async () => {
  const deletionsBefore = Number(sql("select count(*) from public.audit_log where action='account.deleted'"));   // the log can't be cleared, so count only this run's
  fs.readdirSync(MAIL).forEach(f => fs.unlinkSync(MAIL + '/' + f));
  const browser = await chromium.launch(); const problems = [];
  const ctxA = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const A = await ctxA.newPage(); await watch(A, 'A', problems);

  // 1. visitor
  await A.goto(BASE + '/'); await A.waitForTimeout(1500);
  check('visitor sees a Sign in link', await A.locator('#acct').isVisible() && (await A.locator('#acct').textContent()) === 'Sign in');
  check('Supabase library NOT loaded for a plain visitor', !(await A.evaluate(() => !!window.supabase)));

  // 2. join without / with bad invite
  await A.goto(BASE + '/#join'); await A.waitForSelector('#f');
  await A.fill('[name=invite]', 'not-a-code'); await A.fill('[name=email]', 'alex@example.test'); await A.fill('[name=password]', 'garden-party-88'); await A.check('[name=adult]');
  await A.click('button[type=submit]'); await A.waitForTimeout(800);
  check('bad invite code refused with a clear message', /isn’t valid/.test(await A.locator('.say').textContent()));
  await A.fill('[name=invite]', ''); await A.click('button[type=submit]'); await A.waitForTimeout(300);
  check('missing invite code caught', /Enter your invite code/.test(await A.locator('.say').textContent()));
  sql("insert into public.invites(code,max_uses,note) values ('beta-one',2,'test')");
  const t0 = Date.now() / 1000;
  await A.fill('[name=invite]', 'beta-one'); await A.uncheck('[name=adult]'); await A.click('button[type=submit]'); await A.waitForTimeout(300);
  check('18+ box required', /adults/.test(await A.locator('.say').textContent()));
  await A.check('[name=adult]'); await A.click('button[type=submit]');
  await A.waitForSelector('text=Check your email', { timeout: 8000 });
  check('sign-up asks to check email', true);
  check('database: account created, not yet confirmed', sql("select count(*) from auth.users where email='alex@example.test' and email_confirmed_at is null") === '1');
  check('database: invite use counted', sql("select uses from public.invites where code='beta-one'") === '1');
  check('database: adult confirmation recorded', sql("select count(*) from public.profiles p join auth.users u on u.id=p.id where u.email='alex@example.test' and adult_confirmed_at is not null") === '1');

  // 3. confirm email via the link in the email
  const mail1 = await newestMailFor('alex@example.test', t0);
  await A.goto(linkIn(mail1)); await A.waitForSelector('#fp', { timeout: 10000 });
  check('confirmation link signs in and opens settings', /confirmed/.test(await A.locator('.say.ok').first().textContent()));
  check('address bar cleaned (no one-time code left)', !A.url().includes('code='), A.url());

  // 4. profile
  await A.fill('[name=username]', 'Rabbit Fan'); 
  check('username typed with capitals/space is normalised', (await A.inputValue('[name=username]')) === 'rabbit_fan');
  await A.fill('[name=display_name]', 'Alex'); await A.fill('[name=bio]', 'Collector of rococo teacups.\nSecond line.'); await A.fill('[name=website]', 'http://insecure.example');
  await A.click('#fp button[type=submit]'); await A.waitForTimeout(400);
  check('non-https website refused', /https/.test(await A.locator('#fp .say').textContent()));
  await A.fill('[name=website]', 'https://alex.example/portfolio'); await A.click('#fp button[type=submit]'); await A.waitForTimeout(800);
  check('profile saved', (await A.locator('#fp .say').textContent()) .startsWith('Saved.') && /pick your interests/.test(await A.locator('#fp .say').textContent()));
  check('nav shows @username', (await A.locator('#acct').textContent()) === '@rabbit_fan');
  check('database: profile stored', sql("select username||'|'||display_name||'|'||website from public.profiles where username='rabbit_fan'") === 'rabbit_fan|Alex|https://alex.example/portfolio');
  await A.goto(BASE + '/#u-rabbit_fan'); await A.waitForSelector('.acct.profile');
  check('public profile page renders', (await A.locator('h1').textContent()) === 'Alex' && (await A.locator('.bio').textContent()).includes('teacups'));
  await A.screenshot({ path: __dirname + '/shot-profile.png' });

  // 5. sign out / sign in
  await A.goto(BASE + '/#settings'); await A.waitForSelector('#out'); await A.click('#out'); await A.waitForTimeout(800);
  check('signed out: nav back to Sign in', (await A.locator('#acct').textContent()) === 'Sign in');
  await A.goto(BASE + '/#settings'); await A.waitForTimeout(800);
  check('settings while signed out redirects to sign in', A.url().endsWith('#signin'));
  await A.fill('[name=email]', 'alex@example.test'); await A.fill('[name=password]', 'wrong-password'); await A.click('button[type=submit]'); await A.waitForTimeout(800);
  check('wrong password: friendly error', /don’t match/.test(await A.locator('.say').textContent()));
  await A.fill('[name=password]', 'garden-party-88'); await A.click('button[type=submit]'); await A.waitForTimeout(1200);
  check('right password signs in and returns to settings', A.url().endsWith('#settings') && (await A.locator('#acct').textContent()) === '@rabbit_fan');

  // 6. password reset by email
  await A.click('#out'); await A.waitForTimeout(500);
  const t1 = Date.now() / 1000;
  await A.goto(BASE + '/#forgot'); await A.fill('[name=email]', 'alex@example.test'); await A.click('button[type=submit]'); await A.waitForTimeout(800);
  check('reset request confirms without revealing if account exists', /If there’s an account/.test(await A.locator('.say').textContent()));
  await A.goto(linkIn(await newestMailFor('alex@example.test', t1))); await A.waitForSelector('text=Choose a new password', { timeout: 10000 });
  await A.fill('[name=password]', 'velvet-ribbon-99'); await A.fill('[name=again]', 'velvet-ribbon-98'); await A.click('button[type=submit]'); await A.waitForTimeout(300);
  check('mismatched new passwords caught', /don’t match/.test(await A.locator('.say').textContent()));
  await A.fill('[name=again]', 'velvet-ribbon-99'); await A.click('button[type=submit]'); await A.waitForSelector('#fp');
  check('password changed via reset link', /password has been changed/.test(await A.locator('.say.ok').first().textContent()));
  await A.click('#out'); await A.waitForTimeout(1000); await A.goto(BASE + '/#signin'); await A.fill('[name=email]', 'alex@example.test'); await A.fill('[name=password]', 'velvet-ribbon-99'); await A.click('button[type=submit]'); await A.waitForTimeout(1200);
  check('new password works', (await A.locator('#acct').textContent()) === '@rabbit_fan');

  // 7. second person B (different browser), username clash, privacy
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const B = await ctxB.newPage(); await watch(B, 'B', problems);
  const t2 = Date.now() / 1000;
  await B.goto(BASE + '/#join?code=beta-one'); await B.waitForSelector('#f');
  check('invite link fills in the code', (await B.inputValue('[name=invite]')) === 'beta-one');
  await B.fill('[name=email]', 'blue@example.test'); await B.fill('[name=password]', 'blue-moon-1234'); await B.check('[name=adult]'); await B.click('button[type=submit]');
  await B.waitForSelector('text=Check your email'); await B.screenshot({ path: __dirname + '/shot-join-phone.png' });
  await B.goto(linkIn(await newestMailFor('blue@example.test', t2))); await B.waitForSelector('#fp');
  await B.fill('[name=username]', 'rabbit_fan'); await B.click('#fp button[type=submit]'); await B.waitForTimeout(800);
  check('taken username refused', /taken/.test(await B.locator('#fp .say').textContent()));
  await B.fill('[name=username]', 'admin'); await B.click('#fp button[type=submit]'); await B.waitForTimeout(800);
  check('reserved username refused', /reserved/.test(await B.locator('#fp .say').textContent()));
  await B.fill('[name=username]', 'blue_moon'); await B.uncheck('[name=is_public]'); await B.click('#fp button[type=submit]'); await B.waitForTimeout(800);
  await B.screenshot({ path: __dirname + '/shot-settings-phone.png', fullPage: true });
  await A.goto(BASE + '/#u-blue_moon'); await A.waitForTimeout(1200);
  check('private profile hidden from others', /no public profile/.test(await A.locator('.lede').textContent()));
  await B.goto(BASE + '/#u-blue_moon'); await B.waitForTimeout(1200);
  check('private profile visible to its owner, marked private', /only you can see/.test(await B.locator('.handle').textContent()));
  check('third use of a 2-use invite impossible', sql("select uses||'/'||max_uses from public.invites where code='beta-one'") === '2/2');

  // 8. B tries to get around the interface
  const hack = await B.evaluate(async () => {
    const c = window.supabase.createClient(location.origin, (await (await fetch('/api/rh?action=config')).json()).key, { auth: { storageKey: Object.keys(localStorage).find(k => /auth-token$/.test(k)).replace(/^sb-|-auth-token$/g, '') && undefined } });
    const out = {};
    const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k))));
    const h = { apikey: (await (await fetch('/api/rh?action=config')).json()).key, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json', Prefer: 'return=representation' };
    const j = async r => r.status + ' ' + (await r.text()).slice(0, 80);
    out.selfAdmin = await j(await fetch('/rest/v1/user_roles?user_id=eq.' + s.user.id, { method: 'PATCH', headers: h, body: JSON.stringify({ role: 'admin' }) }));
    out.rpcRole = await j(await fetch('/rest/v1/rpc/set_user_role', { method: 'POST', headers: h, body: JSON.stringify({ target: s.user.id, new_role: 'admin' }) }));
    out.stats = await j(await fetch('/rest/v1/rpc/admin_stats', { method: 'POST', headers: h, body: '{}' }));
    out.users = await j(await fetch('/rest/v1/rpc/admin_users', { method: 'POST', headers: h, body: '{}' }));
    out.audit = await j(await fetch('/rest/v1/audit_log?select=*', { headers: h }));
    out.invites = await j(await fetch('/rest/v1/invites?select=*', { headers: h }));
    out.editOther = await j(await fetch('/rest/v1/profiles?username=eq.rabbit_fan', { method: 'PATCH', headers: h, body: JSON.stringify({ bio: 'hacked' }) }));
    out.flip = await j(await fetch('/rest/v1/site_settings?key=eq.invite_only', { method: 'PATCH', headers: h, body: JSON.stringify({ value: false }) }));
    out.wiki = await j(await fetch('/rest/v1/aesthetics?select=slug', { headers: h }));
    out.delOther = await j(await fetch('/api/rh?action=delete-account', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer not-a-real-token-1234567890' }, body: JSON.stringify({ confirm: 'DELETE' }) }));
    return out;
  });
  check('B cannot make themself admin (table)', /^4\d\d/.test(hack.selfAdmin) || hack.selfAdmin.endsWith('[]'), hack.selfAdmin);
  check('B cannot make themself admin (function)', /Not allowed/.test(hack.rpcRole), hack.rpcRole);
  check('B cannot read Studio stats', /Not allowed/.test(hack.stats), hack.stats);
  check('B cannot list members/emails', /Not allowed/.test(hack.users), hack.users);
  check('B cannot read the audit log', hack.audit === '200 []', hack.audit);
  check('B cannot read invites', hack.invites === '200 []', hack.invites);
  check('B cannot edit A’s profile', (hack.editOther === '200 []' || /permission denied/.test(hack.editOther)) && sql("select coalesce(bio, '') from public.profiles where username='rabbit_fan'") !== 'hacked', hack.editOther);
  check('B cannot flip a site switch', hack.flip === '200 []', hack.flip);
  check('B cannot read raw wiki imports', hack.wiki === '200 []' || /^403/.test(hack.wiki), hack.wiki);
  check('fake token cannot delete an account', /^401/.test(hack.delOther), hack.delOther);
  check('database: B still a member, switches unchanged', sql("select r.role from public.user_roles r join public.profiles p on p.id=r.user_id where p.username='blue_moon'") === 'member' && sql("select value from public.site_settings where key='invite_only'") === 'true');
  await B.goto(BASE + '/studio.html'); await B.waitForTimeout(2500);
  check('Studio page refuses a non-admin', /only for administrators/.test(await B.locator('main').textContent()));

  // 9. A becomes admin (as the founder would, in the SQL editor) and opens Studio
  sql("update public.user_roles set role='admin' where user_id=(select id from public.profiles where username='rabbit_fan')");
  await A.goto(BASE + '/studio.html'); await A.waitForTimeout(2500);
  check('admin without two-step sign-in is sent to set it up', /Two-step sign-in is required/.test(await A.locator('main').textContent()));
  await A.goto(BASE + '/#settings'); await A.waitForSelector('#mfaon'); await A.click('#mfaon'); await A.waitForSelector('code.secret');
  check('QR code shown for authenticator app', await A.locator('img.qr').count() === 1);
  const secret = await A.locator('code.secret').textContent();
  await A.fill('#fmfa [name=code]', '000000'); await A.click('#fmfa button[type=submit]'); await A.waitForTimeout(800);
  check('wrong two-step code refused', /didn’t work/.test(await A.locator('#fmfa .say').textContent()));
  await A.fill('#fmfa [name=code]', totp(secret)); await A.click('#fmfa button[type=submit]'); await A.waitForSelector('#mfaoff');
  check('two-step sign-in turned on', true);
  await A.click('#out'); await A.waitForTimeout(500);
  await A.goto(BASE + '/#signin'); await A.fill('[name=email]', 'alex@example.test'); await A.fill('[name=password]', 'velvet-ribbon-99'); await A.click('button[type=submit]'); await A.waitForTimeout(1200);
  const statsAal1 = await A.evaluate(async () => { const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /auth-token$/.test(k)))); const k = (await (await fetch('/api/rh?action=config')).json()).key;
    const r = await fetch('/rest/v1/rpc/admin_stats', { method: 'POST', headers: { apikey: k, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' }); return r.status + ' ' + (await r.text()).slice(0, 120); });
  check('admin password alone (no code) cannot read Studio data', /Not allowed/.test(statsAal1), statsAal1);
  await A.goto(BASE + '/studio.html'); await A.waitForSelector('#f2');
  await A.fill('#f2 [name=code]', totp(secret)); await A.click('#f2 button'); await A.waitForSelector('text=Live numbers');
  const ov = await A.locator('main').textContent();
  check('Studio overview shows real counts', /2accounts/.test(ov.replace(/\s+/g, '')) && /1administrators/.test(ov.replace(/\s+/g, '')), ov.replace(/\s+/g, ' ').slice(0, 160));
  await A.screenshot({ path: __dirname + '/shot-studio.png', fullPage: true });
  await A.click('#tabs a[href="#switches"]'); await A.waitForSelector('.switch');
  const paused = A.locator('form.switch', { hasText: 'registrations_paused' });
  await paused.locator('input[type=checkbox]').check(); await paused.locator('button').click(); await A.waitForTimeout(800);
  check('switch saved', /Saved/.test(await paused.locator('.say').textContent()) && sql("select value from public.site_settings where key='registrations_paused'") === 'true');
  const fw = A.locator('form.switch', { hasText: 'feed_weights' });
  await fw.locator('[name=w_new]').fill('20'); await fw.locator('button').click(); await A.waitForTimeout(500);
  check('feed weights must add to 100', /add up to 100/.test(await fw.locator('.say').textContent()));
  await A.click('#tabs a[href="#invites"]'); await A.waitForSelector('#fi');
  await A.fill('#fi [name=note]', 'for Sam'); await A.fill('#fi [name=uses]', '1'); await A.click('#fi button'); await A.waitForTimeout(1000);
  check('invite created in Studio', /for Sam/.test(await A.locator('table').textContent()) && sql("select count(*) from public.invites where note='for Sam'") === '1');
  await A.locator('tr', { hasText: 'for Sam' }).locator('.close').click(); await A.waitForTimeout(800);
  check('invite closed', sql("select (expires_at <= now())::text from public.invites where note='for Sam'") === 'true');
  await A.click('#tabs a[href="#members"]'); await A.waitForSelector('#fs');
  check('members list shows both people', (await A.locator('tbody tr').count()) === 2);
  const rowB = A.locator('tr', { hasText: 'blue_moon' }); await rowB.locator('select').selectOption('curator'); await rowB.locator('.save').click(); await A.waitForTimeout(800);
  check('admin makes B a curator', sql("select r.role from public.user_roles r join public.profiles p on p.id=r.user_id where p.username='blue_moon'") === 'curator');
  check('admin cannot edit own role in Studio', await A.locator('tr', { hasText: 'rabbit_fan' }).locator('select').isDisabled());
  await A.click('#tabs a[href="#log"]'); await A.waitForSelector('h1:has-text("Activity log")');
  const logText = await A.locator('table').textContent();
  check('activity log records sign-ups, switch and role changes', /account.created/.test(logText) && /setting.changed/.test(logText) && /role.changed/.test(logText));

  // 10. sign-ups paused now
  const ctxC = await browser.newContext(); const C = await ctxC.newPage(); await watch(C, 'C', problems);
  await C.goto(BASE + '/#join'); await C.waitForTimeout(1500);
  check('join page says sign-ups are paused', /paused/.test(await C.locator('main').textContent()));
  sql("update public.site_settings set value='false' where key='registrations_paused'");

  // 11. export + delete (B)
  await B.goto(BASE + '/#settings'); await B.waitForSelector('#export');
  const [dl] = await Promise.all([B.waitForEvent('download'), B.click('#export')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check('data export contains account, profile and role', data.account.email === 'blue@example.test' && data.profile.username === 'blue_moon' && data.role.role === 'curator');
  await B.fill('#fdel [name=confirm]', 'delete'); await B.click('#fdel button'); await B.waitForTimeout(300);
  check('delete needs DELETE typed exactly', /capitals/.test(await B.locator('#fdel .say').textContent()));
  await B.fill('#fdel [name=confirm]', 'DELETE'); await B.click('#fdel button'); await B.waitForSelector('text=Account deleted', { timeout: 8000 });
  check('database: B fully removed (account, profile, role)', sql("select count(*) from auth.users where email='blue@example.test'") === '0' && sql("select count(*) from public.profiles where username='blue_moon'") === '0');
  check('deletion logged without personal details', Number(sql("select count(*) from public.audit_log where action='account.deleted' and details='{}'::jsonb")) === deletionsBefore + 1);

  // 12. accounts switched off (site without the publishable key)
  const ctxD = await browser.newContext(); const D = await ctxD.newPage(); await watch(D, 'D', problems);
  await D.route('**/api/rh?action=config', r => r.fulfill({ json: { enabled: false } }));
  await D.goto(BASE + '/'); await D.waitForTimeout(1200);
  check('accounts off: Sign in link hidden', !(await D.locator('#acct').isVisible()));
  await D.goto(BASE + '/#settings'); await D.waitForTimeout(800);
  check('accounts off: account pages say so plainly', /aren’t switched on/.test(await D.locator('main').textContent()));
  await D.goto(BASE + '/#t-rococo'); await D.waitForTimeout(6000);
  check('aesthetic feed still works next to accounts', (await D.locator('#feed > *').count()) > 5, (await D.locator('#feed > *').count()) + ' cards');

  // keyboard: sign-in form reachable and usable without a mouse
  await D.unroute('**/api/rh?action=config');
  const ctxE = await browser.newContext(); const E = await ctxE.newPage(); await watch(E, 'E', problems);
  await E.goto(BASE + '/#signin'); await E.waitForSelector('#f');
  check('heading focused on open (screen readers announce the page)', await E.evaluate(() => document.activeElement?.tagName) === 'H1');
  await E.keyboard.press('Tab'); check('Tab moves to the email field', await E.evaluate(() => document.activeElement?.name) === 'email');
  await E.keyboard.type('alex@example.test'); await E.keyboard.press('Tab'); await E.keyboard.type('velvet-ribbon-99'); await E.keyboard.press('Enter'); await E.waitForTimeout(1500);
  check('keyboard-only sign-in works', (await E.locator('#acct').textContent()) === '@rabbit_fan');

  await E.goto(BASE + '/#settings'); await E.waitForSelector('#out'); await E.click('#out'); await E.waitForTimeout(1000);
  await E.goto(BASE + '/#t-rococo'); await E.waitForTimeout(1500); await E.click('#acct'); await E.waitForSelector('#f');
  await E.fill('[name=email]', 'alex@example.test'); await E.fill('[name=password]', 'velvet-ribbon-99'); await E.click('#f button[type=submit]'); await E.waitForTimeout(1500);
  check('signing in from an aesthetic returns you to it', E.url().endsWith('#t-rococo'), E.url());
  console.log('\nproblems (page errors / blocked by security rules):', problems.length ? problems : 'none');
  console.log(results.filter(r => r[0] === 'PASS').length + ' passed, ' + results.filter(r => r[0] === 'FAIL').length + ' failed');
  await browser.close();
})().catch(e => { console.error('TEST CRASHED:', e.message); process.exit(1); });
