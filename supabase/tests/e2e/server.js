// Local stand-in for Vercel + Supabase's gateway. Serves the repo with vercel.json headers.
const http = require('http'), fs = require('fs'), path = require('path'), url = require('url');
const ROOT = '/home/user/rabbit-hole';
const keys = JSON.parse(fs.readFileSync(__dirname + '/keys.json'));
process.env.SUPABASE_URL = 'http://localhost:8080';
process.env.SUPABASE_PUBLISHABLE_KEY = process.env.NO_ACCOUNTS ? '' : keys.anon;
process.env.SUPABASE_SECRET_KEY = keys.service;
const vercel = JSON.parse(fs.readFileSync(ROOT + '/vercel.json'));
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
function headersFor(p) {
  const out = {};
  for (const h of vercel.headers) {
    const re = new RegExp('^' + h.source.replace('(.*)', '.*') + '$');
    if (re.test(p)) for (const x of h.headers) out[x.key] = x.value;
  }
  return out;
}
function proxy(req, res, port, strip) {
  const p = req.url.replace(strip, '') || '/';
  const r = http.request({ host: '127.0.0.1', port, path: p, method: req.method, headers: { ...req.headers, host: '127.0.0.1:' + port } }, up => { res.writeHead(up.statusCode, up.headers); up.pipe(res); });
  r.on('error', e => { res.writeHead(502); res.end(e.message); });
  req.pipe(r);
}
// A small stand-in for Supabase Storage: the few calls api/_contribute.js makes.
// Only the secret key may write, read private files or sign links; "contrib-public" is public.
const crypto = require('crypto');
const STORE = process.env.RH_STORAGE_DIR || '/tmp/rh-test-storage';
const PUBLIC_BUCKETS = new Set(['contrib-public']);
const signTok = p => crypto.createHmac('sha256', keys.service).update(p).digest('hex').slice(0, 32);
async function storageApi(req, res, u) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const isService = req.headers.apikey === keys.service;
  const rest = decodeURIComponent(u.pathname.replace(/^\/storage\/v1\/object\//, ''));
  const file = (b, p) => { const f = path.join(STORE, b, path.normalize(p)); if (!f.startsWith(path.join(STORE, b) + '/')) throw Error('bad path'); return f; };
  const serve = f => { if (!fs.existsSync(f)) return send(404, { error: 'not_found' }); const ext = path.extname(f).slice(1); res.writeHead(200, { 'Content-Type': { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); };
  let m;
  if (req.method === 'GET' && (m = rest.match(/^public\/([^/]+)\/(.+)$/))) return PUBLIC_BUCKETS.has(m[1]) ? serve(file(m[1], m[2])) : send(400, { error: 'not public' });
  if (req.method === 'GET' && (m = rest.match(/^sign\/([^/]+)\/(.+)$/))) return u.query.token === signTok(m[1] + '/' + m[2]) ? serve(file(m[1], m[2])) : send(400, { error: 'bad token' });
  if (!isService) return send(403, { error: 'Unauthorized' });
  if (req.method === 'POST' && (m = rest.match(/^sign\/([^/]+)\/(.+)$/))) {
    if (!fs.existsSync(file(m[1], m[2]))) return send(404, { error: 'not_found' });
    return send(200, { signedURL: `/object/sign/${m[1]}/${m[2].split('/').map(encodeURIComponent).join('/')}?token=${signTok(m[1] + '/' + m[2])}` });
  }
  if (req.method === 'GET' && (m = rest.match(/^authenticated\/([^/]+)\/(.+)$/))) return serve(file(m[1], m[2]));
  if (req.method === 'POST' && (m = rest.match(/^([^/]+)\/(.+)$/))) {
    const f = file(m[1], m[2]);
    if (fs.existsSync(f) && req.headers['x-upsert'] !== 'true') return send(400, { error: 'Duplicate' });
    const chunks = []; for await (const c of req) chunks.push(c);
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.concat(chunks));
    return send(200, { Key: m[1] + '/' + m[2] });
  }
  if (req.method === 'DELETE' && (m = rest.match(/^([^/]+)$/))) {
    let body = ''; for await (const c of req) body += c;
    const { prefixes = [] } = JSON.parse(body || '{}');
    for (const p of prefixes) { try { fs.unlinkSync(file(m[1], p)); } catch {} }
    return send(200, prefixes.map(p => ({ name: p })));
  }
  return send(404, { error: 'unknown storage call' });
}

const site = async (req, res) => {
  const u = url.parse(req.url, true);
  if (u.pathname.startsWith('/storage/v1/object/')) return storageApi(req, res, u).catch(e => { res.writeHead(500); res.end(e.message); });
  if (u.pathname.startsWith('/auth/v1')) return proxy(req, res, 9999, /^\/auth\/v1/);
  if (u.pathname.startsWith('/rest/v1')) return proxy(req, res, 3000, /^\/rest\/v1/);
  if (u.pathname.startsWith('/api/')) {
    const name = u.pathname.slice(5).replace(/[^a-z-]/g, '');
    let body = ''; for await (const c of req) body += c;
    const r = { method: req.method, query: u.query, headers: req.headers, body: body ? (() => { try { return JSON.parse(body); } catch { return body; } })() : undefined };
    const s = { statusCode: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.statusCode = c; return this; },
      json(o) { res.writeHead(this.statusCode, { ...this.h, 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); } };
    try { delete require.cache[require.resolve(ROOT + '/api/' + name + '.js')]; await require(ROOT + '/api/' + name + '.js')(r, s); }
    catch (e) { res.writeHead(500); res.end(e.message); }
    return;
  }
  let p = u.pathname === '/' ? '/index.html' : u.pathname;
  const f = path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', ...headersFor(u.pathname) });
  fs.createReadStream(f).pipe(res);
};
http.createServer(site).listen(8080, () => console.log('test site on http://localhost:8080'));
// The database only accepts https addresses for pictures, so published test pictures are served
// over https on port 8443 with a throwaway certificate (made by: openssl req -x509 ... in RH_TLS_DIR).
const TLS = process.env.RH_TLS_DIR || __dirname + '/tls';
if (fs.existsSync(TLS + '/cert.pem')) {
  process.env.STORAGE_PUBLIC_URL = 'https://localhost:8443';
  require('https').createServer({ key: fs.readFileSync(TLS + '/key.pem'), cert: fs.readFileSync(TLS + '/cert.pem') }, (req, res) => {
    if (!req.url.startsWith('/storage/v1/object/public/')) { res.writeHead(404); return res.end(); }
    site(req, res);
  }).listen(8443, () => console.log('test pictures on https://localhost:8443'));
}
