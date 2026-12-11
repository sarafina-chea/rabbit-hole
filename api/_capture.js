// Shared by api/feed.js and api/rh.js (files starting with "_" are not public endpoints).
//
// The feed seals every savable card with a signature. When someone saves a card, the server
// checks the seal before storing it, so a stored discovery is always exactly what the feed
// showed, with its real creator, source and license. Nobody can invent one.
const crypto = require('crypto');

const SAVABLE = new Set(['image', 'music', 'video', 'embed', 'fact', 'text']);

function key() {
  const s = process.env.SUPABASE_SECRET_KEY;            // already set; a derived key, never the secret itself
  return s ? crypto.createHmac('sha256', s).update('rabbit-hole capture v1').digest() : null;
}

// The same object always gives the same text, whatever order its keys arrive in.
function canon(o) {
  if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
  if (o && typeof o === 'object') {
    return '{' + Object.keys(o).filter(k => k !== 'sig' && k !== 'id' && o[k] !== undefined).sort()
      .map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}';
  }
  return JSON.stringify(o ?? null);
}
const hash = s => crypto.createHash('sha256').update(s).digest('base64url').slice(0, 32);

// What makes two cards "the same thing", so it is stored only once.
function fingerprint(it) {
  switch (it.kind) {
    case 'image': return 'img:' + String(it.source || it.url).replace(/[?#].*$/, '').toLowerCase();
    case 'music': return 'music:' + (it.link ? String(it.link).replace(/#.*$/, '') : hash((it.artist || '') + '|' + (it.title || '')));
    case 'video': return 'yt:' + it.id;
    case 'embed': return it.provider + ':' + it.id;
    case 'fact':  return 'fact:' + hash(canon({ big: it.big, label: it.label, source: it.source }));
    case 'text':  return 'text:' + hash(canon({ body: it.body, source: it.source }));
    default:      return null;
  }
}

function sign(item, hole) {
  const k = key();
  if (!k || !SAVABLE.has(item.kind)) return item;
  const fp = fingerprint(item);
  if (!fp) return item;
  const sealed = { ...item, fp, hole };
  return { ...sealed, sig: crypto.createHmac('sha256', k).update(canon(sealed)).digest('base64url') };
}

function verify(item) {
  const k = key();
  if (!k || !item || typeof item !== 'object' || typeof item.sig !== 'string' || !SAVABLE.has(item.kind)) return false;
  const want = Buffer.from(crypto.createHmac('sha256', k).update(canon(item)).digest('base64url'));
  const got = Buffer.from(item.sig);
  return got.length === want.length && crypto.timingSafeEqual(got, want) && item.fp === fingerprint(item);
}

// ---------- turning a card into a discovery record ----------
function licenseUrl(l) {
  const s = String(l || '');
  if (/cc0|zero/i.test(s)) return 'https://creativecommons.org/publicdomain/zero/1.0/';
  if (/public domain|^pd/i.test(s)) return 'https://creativecommons.org/publicdomain/mark/1.0/';
  const m = /cc[ -]?(by(?:-sa)?)\s*([0-9.]+)?/i.exec(s);
  if (m) return `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2] || '4.0'}/`;
  return null;
}
const clip = (s, n) => (s == null || s === '' ? null : String(s).slice(0, n));
const httpsOnly = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u.slice(0, 1000) : null);

function toDiscovery(it) {
  const { sig, hole, fp, id, ...data } = it;
  if (['video', 'embed'].includes(it.kind) && id) data.mediaId = id;   // the YouTube or Spotify id
  const base = { fingerprint: fp, captured_from: 'feed', data, status: 'published', discovered_by: null };
  switch (it.kind) {
    case 'image': {
      const museum = !!it.art, wiki = !!it.wiki;
      const pd = museum || /public domain|cc0|^pd/i.test(it.license || '');
      const openverse = /^Openverse/.test(it.via || '');
      return { ...base,
        kind: museum ? 'historical_artwork' : 'image',
        title: clip(it.title, 300) || 'Untitled image', creator: clip(it.artist, 300),
        source_url: httpsOnly(it.source), source_name: clip(it.via, 120), media_url: httpsOnly(it.url),
        width: Number.isFinite(it.w) ? Math.round(it.w) : null, height: Number.isFinite(it.h) ? Math.round(it.h) : null,
        license: clip(it.license, 120), license_url: wiki ? null : licenseUrl(it.license),
        attribution: clip([it.title, it.artist && 'by ' + it.artist, it.license, it.via && 'via ' + it.via].filter(Boolean).join(', '), 600),
        rights_status: wiki ? 'unknown' : pd ? 'public_domain' : 'open_license',
        verification: museum ? 'institution' : wiki ? 'unverified' : 'source_declared',
        commercial_ok: wiki ? false : openverse ? null : true,       // Openverse: not until reviewed (spec §24)
        modification_ok: wiki ? false : true,
        origin: wiki ? 'external' : 'open_archive' };
    }
    case 'music':
      return { ...base, kind: 'music_track', title: clip(it.title, 300) || 'Untitled track', creator: clip(it.artist, 300),
        source_url: httpsOnly(it.link), source_name: 'Apple Music', media_url: httpsOnly(it.art), width: 600, height: 600,
        date_label: clip(it.year, 80), note: it.album ? clip('From ' + it.album, 4000) : null,
        license: 'Official 30-second preview', rights_status: 'embed_only', verification: 'source_declared',
        commercial_ok: null, modification_ok: false, origin: 'external',
        attribution: clip(`${it.title} by ${it.artist}, preview courtesy of Apple Music`, 600) };
    case 'video':
      return { ...base, kind: 'video', title: clip(it.title, 300) || 'Video', creator: clip(it.channel, 300),
        source_url: httpsOnly(it.source), source_name: 'YouTube', media_url: httpsOnly(it.thumb), width: 480, height: 360,
        license: 'YouTube embed', rights_status: 'embed_only', verification: 'source_declared',
        commercial_ok: null, modification_ok: false, origin: 'external', attribution: clip(`${it.title}, ${it.channel} on YouTube`, 600) };
    case 'embed':
      return { ...base, kind: 'playlist', title: clip(it.heading, 300) || 'Playlist', source_url: httpsOnly(it.source),
        source_name: 'Spotify', license: 'Spotify embed', rights_status: 'embed_only', verification: 'source_declared',
        commercial_ok: null, modification_ok: false, origin: 'external' };
    case 'fact':
    case 'text': {
      const fromWiki = /Aesthetics Wiki/.test(it.credit || '');
      return { ...base, kind: it.kind === 'fact' ? 'historical_fact' : 'article',
        title: clip(it.kind === 'fact' ? `${it.big}: ${it.label}` : (it.heading || String(it.body || '').split(/(?<=[.!?])\s/)[0]), 300) || 'Note',
        note: clip(it.kind === 'fact' ? it.label : it.body, 4000),
        source_url: httpsOnly(it.source), source_name: fromWiki ? 'Aesthetics Wiki' : 'Wikipedia',
        license: fromWiki ? 'CC BY-SA 3.0' : 'CC BY-SA 4.0',
        license_url: fromWiki ? 'https://creativecommons.org/licenses/by-sa/3.0/' : 'https://creativecommons.org/licenses/by-sa/4.0/',
        attribution: clip(`Text from ${fromWiki ? 'the Aesthetics Wiki' : 'Wikipedia'} (${fromWiki ? 'CC BY-SA 3.0' : 'CC BY-SA 4.0'}), shortened by Rabbit Hole`, 600),
        rights_status: 'open_license', verification: 'source_declared', commercial_ok: true, modification_ok: true, origin: 'external' };
    }
  }
  return null;
}

// How this kind of card relates to the aesthetic it was found on (spec §9).
function relationshipFor(it) {
  if (it.kind === 'image') return it.art ? 'historical_origin' : 'adjacent_reference';
  return 'cultural_context';
}

module.exports = { sign, verify, toDiscovery, relationshipFor, fingerprint, canon, SAVABLE };
