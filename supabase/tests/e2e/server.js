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
http.createServer(async (req, res) => {
  const u = url.parse(req.url, true);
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
}).listen(8080, () => console.log('test site on http://localhost:8080'));
