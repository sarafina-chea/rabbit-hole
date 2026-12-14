/* Rabbit Hole front end.
 *
 * Flow:  lobby  ->  #t-city-pop (a themed world with an endless feed)  ->  link cards  ->  next world
 *
 * Data comes from /api/feed (live Wikipedia + Wikimedia Commons).
 * If that endpoint cannot be reached, the page falls back to snapshot.json so the
 * design can still be previewed. */
(() => {
  'use strict';

  // ---------- small helpers ----------
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const hash32 = s => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  // Approved contributors' pictures come from the site's own Supabase storage (or this site).
  const OWN_HOSTS = () => [window.RH_ACCOUNT?.storageHost].filter(Boolean);
  const safeUrl = (u, hosts) => { try { const x = new URL(u, location.href); if (x.origin === location.origin && x.pathname.startsWith('/storage/v1/object/public/')) return x.href; return x.protocol === 'https:' && (!hosts || [...hosts, ...OWN_HOSTS()].some(h => x.hostname === h || x.hostname.endsWith('.' + h))) ? x.href : ''; } catch { return ''; } };
  // Every outside address is checked against these lists. Add a host here when
  // adding a source, or its cards will silently disappear.
  const IMG_HOSTS = ['static.wikia.nocookie.net', 'wikimedia.org', 'wikipedia.org', 'api.openverse.org', 'artic.edu', 'clevelandart.org', 'mzstatic.com', 'ytimg.com', 'tmdb.org', 'metmuseum.org', 'supabase.co'];
  const LINK_HOSTS = ['wikimedia.org', 'wikipedia.org', 'youtube.com', 'openverse.org', 'artic.edu', 'clevelandart.org', 'apple.com', 'aesthetics.fandom.com', 'spotify.com', 'themoviedb.org', 'metmuseum.org'];
  const AUDIO_HOSTS = ['itunes.apple.com'];

  // ---------- state ----------
  const S = {
    themes: window.__THEMES__ || {},
    snapshot: window.__SNAPSHOT__ || null,
    mode: 'live',               // 'live' or 'snapshot'
    trail: [],                  // the rabbit hole path: [{slug, title}]
    titles: new Map(),          // slug -> display title
    topic: null, cursor: null, loading: false, done: false, token: 0, page: 0,
    nodes: [], cols: [], colCount: 0, seed: 1
  };

  async function loadJSON(path, fallback) {
    try { const r = await fetch(path); if (!r.ok) throw 0; return await r.json(); } catch { return fallback; }
  }

  // ---------- data access ----------
  async function liveFeed(title, cursor) {
    const q = new URLSearchParams({ topic: title });
    if (cursor) q.set('cursor', cursor);
    const r = await fetch('/api/feed?' + q, { headers: { Accept: 'application/json' } });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.includes('json')) {
      let msg = 'Feed unavailable';
      try { msg = (await r.json()).error || msg; } catch {}
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return r.json();
  }

  // The preview has a short list of real items. It loops them (re-ordered) so the
  // endless scroll can be felt even without the live endpoint.
  function snapFeed(title, cursor) {
    const entry = S.snapshot?.[slug(title)];
    if (!entry) { const e = new Error('This preview only contains a few topics. The live site opens any aesthetic.'); e.status = 404; throw e; }
    const n = Number(cursor) || 0;
    const r = rng(hash32(title) + n * 13);
    let items = entry.items.map(x => ({ ...x }));
    if (n > 0) {
      items = items.sort(() => r() - 0.5).map(x => ({ ...x, kind: x.kind === 'links' || x.kind === 'media' ? x.kind : x.kind }));
    }
    items = items.map((x, i) => ({ ...x, id: `${x.id}-${n}` }));
    return Promise.resolve({ topic: entry.topic, items, next: n >= 40 ? null : String(n + 1) });
  }

  async function getFeed(title, cursor) {
    if (S.mode === 'live') {
      try { return await liveFeed(title, cursor); }
      catch (e) {
        if (e.status === 404 && /No article/.test(e.message)) throw e;
        if (e.status === 451) throw e;   // not available: never fall back to the preview
        if (S.snapshot) { S.mode = 'snapshot'; return snapFeed(title, cursor); }
        throw e;
      }
    }
    return snapFeed(title, cursor);
  }

  // ---------- themes ----------
  const FONT_PAIRS = [
    ['Playfair Display', 'Lora'], ['Bebas Neue', 'Work Sans'], ['Fraunces', 'Source Serif 4'],
    ['Space Grotesk', 'Inter'], ['Abril Fatface', 'Libre Baskerville'], ['Archivo Black', 'Archivo'],
    ['DM Serif Display', 'DM Sans'], ['Syne', 'Karla']
  ];
  const clamp = (v, a, b, d) => (typeof v === 'number' && isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
  const fontName = (v, d) => (typeof v === 'string' && /^[A-Za-z0-9 ]{2,60}$/.test(v) ? v : d);

  // Same fields the art director (api/art-director.js) already produces.
  function normalizeTheme(d, title) {
    const base = legacyTheme(title);
    if (!d) return base;
    const t = {
      background: hex(d.background, base.background), foreground: hex(d.foreground, base.foreground),
      accent: hex(d.accent, base.accent), secondary: hex(d.secondary, base.secondary), surface: hex(d.surface, base.surface),
      headingFont: fontName(d.headingFont, base.headingFont), bodyFont: fontName(d.bodyFont, base.bodyFont),
      accentFont: fontName(d.accentFont, d.headingFont || base.accentFont),
      borderRadius: clamp(d.borderRadius, 0, 40, 14), spacing: clamp(d.spacing, .6, 2, 1),
      texture: d.texture || 'none', patternScale: clamp(d.patternScale, 12, 160, 48), patternOpacity: clamp(d.patternOpacity, 0, .25, .1),
      hero: ['sunset', 'arch'].includes(d.hero) ? d.hero : 'poster',
      density: ['airy', 'balanced', 'maximalist'].includes(d.density) ? d.density : 'balanced',
      decorations: Array.isArray(d.decorations) ? d.decorations : [], imageTreatment: d.imageTreatment || 'natural',
      rationale: String(d.rationale || '').slice(0, 600),
      layout: d.layout === 'classic' ? 'classic' : 'modern',
      titleWeight: clamp(d.titleWeight, 300, 800, 400), titleTracking: clamp(d.titleTracking, -.05, .1, -.015),
      nativeTitle: typeof d.nativeTitle === 'string' ? d.nativeTitle.slice(0, 60) : '', nativeLang: /^[a-z]{2,3}$/.test(d.nativeLang || '') ? d.nativeLang : 'ja',
      accentActions: d.accentActions === true,
      titleStyle: d.titleStyle === 'italic' ? 'italic' : 'normal', leadFont: d.leadFont === 'body' ? 'body' : 'heading',
      family: typeof d.family === 'string' ? d.family : ''
    };
    t.fontSpecs = Array.isArray(d.fontSpecs) ? d.fontSpecs.filter(f => /^[A-Za-z0-9+:;,@.\- ]{2,120}$/.test(f)) : [t.headingFont, t.bodyFont, t.accentFont].map(f => f.replace(/ /g, '+'));
    return t;
  }

  // A topic with no saved design gets one from the house designer (js/designer.js): a palette and
  // typefaces that suit its name, the same every time.
  function deriveTheme(title) {
    const d = window.RH_DESIGNER?.design(title);
    return d ? normalizeTheme(d, title) : legacyTheme(title);
  }
  // The old look for a topic with no design: random but stable colours and fonts.
  function legacyTheme(title) {
    const r = rng(hash32(title));
    const h = Math.floor(r() * 360), h2 = (h + 150 + Math.floor(r() * 60)) % 360;
    const pair = FONT_PAIRS[Math.floor(r() * FONT_PAIRS.length)];
    const hsl = (hh, s, l) => `hsl(${hh} ${s}% ${l}%)`;
    const dark = r() < .3;
    return {
      background: dark ? hsl(h, 28, 12) : hsl(h, 38, 91), foreground: dark ? hsl(h, 20, 92) : hsl(h, 40, 14),
      accent: hsl(h2, 70, dark ? 62 : 40), secondary: hsl((h + 40) % 360, 60, dark ? 40 : 76), surface: dark ? hsl(h, 24, 17) : hsl(h, 40, 97),
      headingFont: pair[0], bodyFont: pair[1], accentFont: pair[0],
      fontSpecs: pair.map(f => f.replace(/ /g, '+')),
      borderRadius: [4, 12, 20, 28][Math.floor(r() * 4)], spacing: 1, texture: ['none', 'dots', 'grid', 'stripes'][Math.floor(r() * 4)], patternScale: 40, patternOpacity: .08,
      hero: 'poster', density: 'balanced', decorations: [['rules'], ['shapes'], ['labels']][Math.floor(r() * 3)], imageTreatment: 'natural',
      rationale: ''
    };
  }

  async function themeFor(title) {
    const key = slug(title);
    if (S.themes[key]) return normalizeTheme(S.themes[key], title);
    if (S.mode === 'live') {                       // a design the art director already saved?
      try {
        const r = await fetch('/api/art-director?name=' + encodeURIComponent(title));
        if (r.ok) { const j = await r.json(); if (j.design) return normalizeTheme(j.design, title); }
      } catch {}
    }
    return deriveTheme(title);
  }

  const loadedFonts = new Set();
  function loadFonts(specs) {
    const fresh = specs.filter(s => !loadedFonts.has(s));
    if (!fresh.length) return;
    fresh.forEach(s => loadedFonts.add(s));
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?' + fresh.map(s => 'family=' + s).join('&') + '&display=swap';
    document.head.appendChild(l);
  }

  function textureCss(t) {
    const c = `color-mix(in srgb, var(--accent) ${Math.round(t.patternOpacity * 100 * 1.6)}%, transparent)`;
    const s = t.patternScale;
    switch (t.texture) {
      case 'grid': return [`linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`, `${s}px ${s}px`];
      case 'dots': return [`radial-gradient(${c} 14%, transparent 15%)`, `${s / 2}px ${s / 2}px`];
      case 'stripes': return [`repeating-linear-gradient(90deg, ${c} 0 ${s / 4}px, transparent ${s / 4}px ${s}px)`, 'auto'];
      case 'diagonal': return [`repeating-linear-gradient(45deg, ${c} 0 ${s / 4}px, transparent ${s / 4}px ${s}px)`, 'auto'];
      case 'checkerboard': return [`conic-gradient(${c} 25%, transparent 0 50%, ${c} 0 75%, transparent 0)`, `${s}px ${s}px`];
      case 'paper': return [`radial-gradient(circle at 20% 30%, color-mix(in srgb, var(--secondary) 28%, transparent), transparent 45%), radial-gradient(circle at 85% 70%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 40%)`, 'auto'];
      case 'grain': return [`radial-gradient(${c} 1px, transparent 1.5px)`, '6px 6px'];
      default: return ['none', 'auto'];
    }
  }

  // ---------- readable theme colours ----------
  // Each world keeps its own colours. These only pick, from the theme itself, a text colour that
  // reads on the accent (--on-accent) and a deeper or lighter shade of the accent for when it is
  // used as text (--accent-ink), so every theme meets WCAG AA contrast.
  const colourCtx = document.createElement('canvas').getContext('2d');
  function rgbOf(c) {
    colourCtx.fillStyle = '#000'; colourCtx.fillStyle = String(c || '#000');
    const s = colourCtx.fillStyle;
    if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
    return (s.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
  }
  const lum = rgb => { const [r, g, b] = rgb.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const toHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  function readableColours(t) {
    const acc = rgbOf(t.accent), bg = rgbOf(t.background), fg = rgbOf(t.foreground), surf = rgbOf(t.surface || t.background);
    const choices = [bg, fg, [255, 255, 255], [24, 20, 18]];
    const on = choices.find(c => ratio(c, acc) >= 4.5) || choices.slice().sort((p, q) => ratio(q, acc) - ratio(p, acc))[0];
    // A mid-tone accent that no text colour quite reads on: behind text, use a slightly deeper
    // (or lighter) shade of the same accent.
    let fill = acc;
    const away = lum(on) > .5 ? [0, 0, 0] : [255, 255, 255];
    for (let k = .04; k <= 1.0001 && ratio(on, fill) < 4.5; k += .04) fill = acc.map((v, i) => v + (away[i] - v) * k);
    // The accent as text has to read on every card background the theme uses (see .card.v1–v3).
    const mix = (x, y, w) => x.map((v, i) => v * w + y[i] * (1 - w));
    const grounds = [bg, surf, mix(rgbOf(t.secondary), surf, .38), mix(acc, surf, .12)];
    const reads = c => Math.min(...grounds.map(g => ratio(c, g))) >= 4.5;
    let ink = null;
    for (const toward of lum(bg) > .35 ? [[0, 0, 0], [255, 255, 255]] : [[255, 255, 255], [0, 0, 0]]) {
      for (let k = 0; k <= 1.0001 && !ink; k += .05) { const c = acc.map((v, i) => v + (toward[i] - v) * k); if (reads(c)) ink = c; }
      if (ink) break;
    }
    if (!ink) ink = fg;   // no shade of the accent reads everywhere: use the theme's own text colour
    return { "on-accent": toHex(on), "accent-fill": toHex(fill), "accent-ink": toHex(ink) };
  }

  // The modern look (Phase 1 pilot): one calm, shared interface, and the aesthetic shows through its
  // pictures, title type and palette. A theme opts in with "layout": "modern" in themes.json.
  // To compare: ?look=modern shows any aesthetic in the new look, ?look=classic shows the old one.
  const LOOK = new URLSearchParams(location.search).get('look');
  const isModern = t => LOOK === 'modern' || (LOOK !== 'classic' && t.layout !== 'classic');

  function applyTheme(el, t) {
    if (isModern(t)) {
      const v = { bg: t.background, fg: t.foreground, accent: t.accent, secondary: t.secondary, surface: t.surface, hf: `"${t.headingFont}", Georgia, serif`, bf: `"${t.bodyFont}", Georgia, serif`, af: `"${t.headingFont}", Georgia, serif`, radius: '10px', space: 1, tw: t.titleWeight || 400, tt: (t.titleTracking ?? -.015) + 'em', ts: t.titleStyle || 'normal', lf: t.leadFont === 'body' ? `"${t.bodyFont}", sans-serif` : `"${t.headingFont}", Georgia, serif`, ...readableColours(t) };
      for (const [k, val] of Object.entries(v)) el.style.setProperty('--' + k, val);
      el.style.backgroundImage = 'none';
      el.className = 'world modern' + (t.accentActions ? ' accent-actions' : '');
      loadFonts(t.fontSpecs);
      return;
    }
    const v = { bg: t.background, fg: t.foreground, accent: t.accent, secondary: t.secondary, surface: t.surface, hf: `"${t.headingFont}", Georgia, serif`, bf: `"${t.bodyFont}", Georgia, serif`, af: `"${t.accentFont}", "${t.headingFont}", Georgia, serif`, radius: t.borderRadius + 'px', space: t.spacing, ...readableColours(t) };
    for (const [k, val] of Object.entries(v)) el.style.setProperty('--' + k, val);
    const [img, size] = textureCss(t);
    el.style.backgroundImage = img; el.style.backgroundSize = size;
    el.className = 'world ' + t.decorations.map(d => 'deco-' + d).join(' ') + ' treat-' + t.imageTreatment;
    loadFonts(t.fontSpecs);
  }

  // ---------- generated art tile (preview mode only) ----------
  function artTile(it, seedKey) {
    const r = rng(hash32(seedKey + it.label));
    const w = 400, ratio = it.ratio || 1, h = Math.round(w / ratio);
    let shapes = '';
    for (let i = 0; i < 6; i++) {
      const kind = Math.floor(r() * 3), x = r() * w, y = r() * h, s = 40 + r() * 140;
      const fill = ['var(--accent)', 'var(--secondary)', 'var(--fg)', 'var(--bg)'][Math.floor(r() * 4)];
      const op = (0.35 + r() * 0.5).toFixed(2);
      shapes += kind === 0 ? `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(s / 2).toFixed(0)}" fill="${fill}" opacity="${op}"/>`
        : kind === 1 ? `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${s.toFixed(0)}" height="${(s / 3).toFixed(0)}" rx="${(s / 6).toFixed(0)}" fill="${fill}" opacity="${op}"/>`
          : `<path d="M${x.toFixed(0)} ${y.toFixed(0)}q${(s / 2).toFixed(0)} ${(-s).toFixed(0)} ${s.toFixed(0)} 0z" fill="${fill}" opacity="${op}"/>`;
    }
    return `<figure><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Placeholder for an image: ${esc(it.label)}"><rect width="${w}" height="${h}" fill="color-mix(in srgb, var(--accent) 18%, var(--surface))"/>${shapes}</svg><figcaption>Image slot: Wikimedia Commons search “${esc(it.label)}”. Live images appear on the deployed site.</figcaption></figure>`;
  }

  // ---------- item rendering ----------
  // Small helpers for the card markup.
  const ext = (u, label, hosts = LINK_HOSTS) => { const s = safeUrl(u, hosts); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener noreferrer">${label}</a>` : ''; };
  const hole = (title, inner, cls = '') => `<a class="${cls}" href="#t-${slug(title)}" data-title="${esc(title)}">${inner}</a>`;
  const credit = it => it.source ? `<p class="src">${ext(it.source, esc(it.credit || 'Source'))}</p>` : '';

  // Some pictures arrive titled with their file name ("F4b5a076d2ac67…", "Old-books-436498 480").
  // Tidy what can be tidied; when nothing readable is left, show no title rather than invent one.
  function cleanTitle(raw) {
    let t = String(raw || '').trim().replace(/\.(jpe?g|png|gif|webp|tiff?|svg)$/i, '');
    // A random-looking word ("oetnhnECsIlv0jfsto7"): long, with digits, and case flipping more than once.
    const random = w => w.length >= 10 && /\d/.test(w) && ((w.match(/[a-z][A-Z]/g) || []).length >= 2 || w.length >= 16);
    const parts = t.split(/([\s_-]+)/);
    if (parts.some(random)) t = parts.filter(w => !random(w)).join('').replace(/([\s_-]+\d{3,4})+\s*$/, '');
    const tail = t.match(/([\s_-]+\d+)+$/);
    if (tail && /\d{5,}/.test(tail[0])) t = t.slice(0, tail.index);
    if (!/\s/.test(t)) t = t.replace(/[_-]+/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    const words = t.match(/[A-Za-z\u00C0-\u024F]{3,}/g) || [];
    const letters = words.join('').length;
    if (!words.length || (/[0-9a-f]{10,}/i.test(t.replace(/\s/g, '')) && letters < t.length / 2)
      || (/^(img|dsc|dscn|dcim|image|photo|pxl|screenshot|untitled|tumblr|pinterest|pin|download)\b/i.test(t) && words.length <= 2)) return '';
    return t[0].toUpperCase() + t.slice(1);
  }

  const SHOWN = new WeakMap();
  const shownTitle = it => (SHOWN.has(it) ? SHOWN.get(it) : it.title);

  function renderItem(it) {
    const el = document.createElement('article');
    const r = rng(hash32(it.id || JSON.stringify(it).slice(0, 60)));
    el.className = `card k-${it.kind} v${Math.floor(r() * 4)}`;
    el._item = it; el._r = r();                 // a stable random number for sizing
    let html = '';
    switch (it.kind) {
      case 'text':
        if (it.lead) el.classList.add('lead');
        html = `<div class="pad">${it.heading ? `<h3>${esc(it.heading)}</h3>` : ''}<p>${esc(it.body)}</p>${credit({ ...it, credit: it.credit || 'Wikipedia, CC BY-SA 4.0' })}</div>`; break;
      case 'notes':   // the founder's facts for this aesthetic (js/pages.js)
        html = `<div class="pad"><h3>${esc(it.heading || 'Notes from Rabbit Hole')}</h3><ul class="facts">${(it.facts || []).map(f =>
          `<li><span class="fk ${f.kind === 'documented' ? 'doc' : 'int'}">${f.kind === 'documented' ? 'Documented' : 'Interpretation'}</span> ${esc(f.text)}${f.source && safeUrl(f.source) ? ` <a class="fsrc" href="${esc(safeUrl(f.source))}" target="_blank" rel="noopener noreferrer">source</a>` : ''}${credits(f)}</li>`).join('')}</ul>${(it.credits || []).length ? `<p class="pcredits">Improved by ${it.credits.filter(u => /^[a-z0-9_]{3,30}$/.test(u)).map(u => `<a href="#u-${esc(u)}">@${esc(u)}</a>`).join(', ')}</p>` : ''}</div>`; break;
      case 'dna': {   // Aesthetic DNA (js/pages.js, migration 0015): grouped by facet, each entry marked
        const FACET = { palette: 'Colour palette', typography: 'Typography', motifs: 'Motifs', materials: 'Materials', textures: 'Textures', silhouettes: 'Silhouettes',
          architecture: 'Architecture', periods: 'Periods', artists: 'Artists', designers: 'Designers', influences: 'Influences', music: 'Music' };
        const KIND = { documented: ['doc', 'Documented'], interpretation: ['int', 'Interpretation'], editorial: ['ed', 'Editorial suggestion'] };
        const groups = Object.keys(FACET).map(f => [f, (it.dna || []).filter(d => d.facet === f)]).filter(([, l]) => l.length);
        html = `<div class="pad"><h3>${esc(it.heading || 'Aesthetic DNA')}</h3><dl class="dna">${groups.map(([f, l]) => `<dt>${FACET[f]}</dt>${l.map(d => {
          const [c, t] = KIND[d.kind] || KIND.interpretation, src = d.source && safeUrl(d.source);
          return `<dd><span class="fk ${c}">${t}</span> ${esc(d.text)}${src ? ` <a class="fsrc" href="${esc(src)}" target="_blank" rel="noopener noreferrer">source</a>` : ''}</dd>`; }).join('')}`).join('')}</dl></div>`;
        break;
      }
      case 'quote':
        html = `<blockquote>“${esc(it.text)}”<cite>${esc(it.context || '')} ${it.source ? '· ' + ext(it.source, 'source') : ''}</cite></blockquote>`; break;
      case 'fact':
        html = `<div class="pad"><p class="big">${esc(it.big)}</p><p>${esc(it.label)}</p>${credit(it)}</div>`; break;
      case 'image': {
        const u = safeUrl(it.url, IMG_HOSTS);
        if (!u) return null;
        const ratio = Math.max(.5, Math.min(2.2, (it.w || 4) / (it.h || 3)));
        el._ratio = ratio; el._n = S.imgN = (S.imgN || 0) + 1;
        if (it.feature) el.classList.add('feature');
        if (!SHOWN.has(it)) SHOWN.set(it, cleanTitle(it.title));   // kept off the card itself: its fields are sealed by the server
        const shown = SHOWN.get(it), name = shown || 'Untitled picture' + (it.about ? ' from ' + it.about : '');
        html = `<figure><button class="ph" type="button" aria-label="Open image: ${esc(name)}" style="aspect-ratio:${ratio.toFixed(3)}"><img src="${esc(u)}" alt="${esc(name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></button><figcaption>${shown ? `<span class="t">${esc(shown)}</span>` : ''}<span class="l">${it.artist ? esc(it.artist) + ' · ' : ''}${esc(it.license)} · ${ext(it.source, 'Source', [...IMG_HOSTS, ...LINK_HOSTS])}</span></figcaption></figure>`;
        break;
      }
      case 'music': {
        const art = safeUrl(it.art, IMG_HOSTS), audio = safeUrl(it.preview, AUDIO_HOSTS);
        if (!audio) return null;
        el.dataset.preview = audio;
        const play = `<button class="play" type="button" aria-label="Play a preview of ${esc(it.title)} by ${esc(it.artist)}"><span aria-hidden="true">▶</span></button>`;
        // The song is a rabbit hole too: "Rock Lobster" -> its own page -> The B-52's -> new wave...
        const song = String(it.title).replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '').trim() || it.title;
        const meta = `<b>${hole(song + ' (' + it.artist + ' song)', esc(it.title), 'songlink')}</b><small>${hole(it.artist, esc(it.artist))}${it.year ? ' · ' + esc(it.year) : ''}</small>`;
        const apple = `<p class="src">Preview ${ext(it.link, 'on Apple Music')}</p>`;
        el.classList.add(r() < .45 ? 'cover' : 'row');
        html = el.classList.contains('cover')
          ? `<div class="art">${art ? `<img src="${esc(art)}" alt="Album cover: ${esc(it.album || it.title)}" loading="lazy">` : ''}${play}</div><div class="pad">${meta}${apple}</div>`
          : `<div class="pad"><div class="line">${art ? `<img src="${esc(art)}" alt="" loading="lazy">` : ''}<div class="meta">${meta}</div>${play}</div>${apple}</div>`;
        break;
      }
      case 'embed': {
        const type = ['playlist', 'album', 'track', 'episode'].includes(it.type) ? it.type : 'playlist';
        const mid = it.mediaId || it.id;   // stored cards keep the Spotify id in mediaId
        const src = it.provider === 'spotify' && /^[A-Za-z0-9]{10,30}$/.test(mid) ? `https://open.spotify.com/embed/${type}/${mid}?utm_source=generator` : '';
        if (!src) return null;
        html = `<div class="pad"><h3>${esc(it.heading || 'Playlist')}</h3><iframe title="${esc(it.heading || 'Playlist')}" src="${esc(src)}" height="${type === 'track' || type === 'episode' ? 152 : 352}" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe></div>`;
        break;
      }
      case 'link': {   // a member's link to an article, website, book...: opens the original
        const u = safeUrl(it.url);
        if (!u) return null;
        html = `<div class="pad"><a class="extlink" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow ugc"><b>${esc(it.title)}</b><small>${esc(it.site || new URL(u).hostname)} ↗</small></a>${it.body ? `<p>${esc(it.body)}</p>` : ''}</div>`;
        break;
      }
      case 'knowledge': {   // history, a fact or a correction, with its sources
        const srcs = (it.sources || []).map(x => safeUrl(x)).filter(Boolean);
        html = `<div class="pad">${it.heading ? `<h3>${esc(it.heading)}</h3>` : ''}<p>${esc(it.body)}</p>${srcs.length ? `<p class="src">Sources: ${srcs.map((x, i) => `<a href="${esc(x)}" target="_blank" rel="noopener noreferrer nofollow ugc">${esc(new URL(x).hostname.replace(/^www\./, ''))}</a>`).join(', ')}</p>` : ''}</div>`;
        break;
      }
      case 'video': {
        const thumb = safeUrl(it.thumb, IMG_HOSTS);
        const vid = it.mediaId || it.id;   // stored cards keep the YouTube id in mediaId
        if (it.provider !== 'youtube' || !/^[\w-]{11}$/.test(vid || '')) return null;
        el.dataset.video = vid;
        html = `<button class="ph vid" type="button" aria-label="Play video: ${esc(it.title)}" style="aspect-ratio:16/9">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : ''}<span class="big-play" aria-hidden="true">▶</span></button><div class="pad"><b>${esc(it.title)}</b><p class="src">${esc(it.channel || '')} · ${ext(it.source, 'YouTube')}</p></div>`;
        break;
      }
      case 'chips':
        if (it.swatch) el.classList.add('swatches');
        html = `<div class="pad"><h3>${esc(it.heading)}</h3><ul class="chips">${(it.chips || []).map(c => {
          const dots = it.swatch ? c.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && CSS.supports('color', w)).slice(0, 5).map(w => `<i style="background:${w}"></i>`).join('') : '';
          return `<li>${hole(c.split(' · ')[0], dots + esc(c))}</li>`;
        }).join('')}</ul>${credit(it)}</div>`; break;
      case 'screen':
        html = `<div class="pad"><h3>${esc(it.heading || 'On screen')}</h3><ul class="screen">${(it.items || []).map(s => {
          const poster = safeUrl(s.poster, IMG_HOSTS);
          return `<li>${hole(s.title, `${poster ? `<img src="${esc(poster)}" alt="Poster: ${esc(s.title)}" loading="lazy">` : `<span class="noposter">${esc(s.title.charAt(0))}</span>`}<span><b>${esc(s.title)}</b><small>${esc([s.year, { film: 'Film', tv: 'TV', anime: 'Anime' }[s.type]].filter(Boolean).join(' · '))}</small></span>`)}</li>`;
        }).join('')}</ul>${(it.items || []).some(s => s.poster) ? '<p class="src">Posters from TMDB</p>' : ''}</div>`; break;
      case 'art':
        html = artTile(it, S.topic?.title || 'x'); break;
      case 'links':
        if (it.style) el.classList.add('s-' + it.style);
        html = `<div class="pad"><h3>${esc(it.heading || 'Fall further')}</h3><ul class="tiles">${(it.links || []).map(l => {
          const slg = slug(l.title);
          const available = S.mode === 'live' || (S.snapshot && S.snapshot[slg]);
          const thumb = safeUrl(l.thumb, IMG_HOSTS);
          const inner = `<span class="th">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : esc(l.title.charAt(0))}</span><span><b>${esc(l.title)}</b><small>${esc(l.blurb || '')}${available ? '' : ' · live site only'}</small></span>${available ? '<span class="arrow">↓</span>' : ''}`;
          return available ? `<li><a class="tile" href="#t-${slg}" data-title="${esc(l.title)}">${inner}</a></li>` : `<li><span class="tile off">${inner}</span></li>`;
        }).join('')}</ul>${(it.links || []).some(l => l.thumb) ? '<p class="src">Photos: Wikimedia Commons, via Wikipedia</p>' : ''}</div>`; break;
      case 'media':
        html = `<div class="pad"><h3>${esc(it.heading || 'Listen and watch')}</h3><ul class="tiles">${(it.links || []).map(l => { const u = safeUrl(l.url, LINK_HOSTS); return u ? `<li><a class="tile" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span class="th">▶</span><span><b>${esc(l.label)}</b><small>Search on YouTube</small></span><span class="arrow">↗</span></a></li>` : ''; }).join('')}</ul></div>`; break;
      default: return null;
    }
    // Contributions credit the member who shared them, linking to their profile.
    if (it.by && /^[a-z0-9_]{3,30}$/.test(it.by)) html += `<p class="byline">Shared by <a href="#u-${esc(it.by)}">@${esc(it.by)}</a></p>`;
    el.innerHTML = html;
    window.RH_LIBRARY?.decorate(el, it);          // the Save button (js/library.js)
    window.RH_REACTIONS?.decorate(el, it);        // Appreciate and New to me (js/reactions.js)
    window.RH_REPORTS?.decorate(el, it);          // the Report button (js/reports.js)
    return el;
  }

  // Who added or improved a fact on an aesthetic page (suggested edits, migration 0011).
  function credits(f) {
    const ok = u => typeof u === 'string' && /^[a-z0-9_]{3,30}$/.test(u);
    const by = ok(f.by) ? [f.by] : [], imp = (Array.isArray(f.improved_by) ? f.improved_by : []).filter(ok);
    if (!by.length && !imp.length) return '';
    const link = u => `<a href="#u-${esc(u)}">@${esc(u)}</a>`;
    return ` <small class="fby">${by.length ? 'added by ' + link(by[0]) : ''}${by.length && imp.length ? ', ' : ''}${imp.length ? 'improved by ' + imp.map(link).join(', ') : ''}</small>`;
  }

  // ---------- sizes: some things big, some small ----------
  // Columns are about 250px wide and fill the whole screen. Each card spans 1 to
  // 3 columns, chosen from what it is and a stable random number, so the page has
  // rhythm instead of a grid of equal tiles.
  function spanFor(el) {
    const it = el._item, c = S.colCount, r = el._r;
    const wide = c >= 3 ? 2 : c, huge = c >= 5 ? 3 : wide;
    switch (it.kind) {
      case 'image': {
        const ratio = el._ratio || 1;
        el.classList.toggle('crop', false);
        if (it.feature) return ratio > 1.25 ? huge : wide;
        // A rhythm that keeps going all the way down, not only at the top: every few
        // pictures one is shown large, now and then a wide one fills the whole row like a
        // magazine spread, and some are small squares. (_n counts pictures on this page.)
        const n = el._n || 0;
        if (c <= 2) return n % 4 === 2 && ratio > 1.15 ? c : 1;      // phone: every 4th wide picture runs full width
        if (n % 9 === 5 && ratio >= 1.45 && c >= 4) return c;       // a spread
        if (n % 3 === 1) return ratio > 1.1 ? huge : wide;          // a big one
        if ((it.hi || it.art) && ratio >= 1.15 && r < .3) return wide;
        if (r > .7 && ratio > .7 && ratio < 1.8) el.classList.add('crop'); // a small square
        return 1;
      }
      case 'text': return c <= 2 ? c : el.classList.contains('lead') ? wide : (it.body || '').length > 420 && c >= 5 && r < .35 ? 2 : 1;
      case 'quote': return c >= 4 ? 2 : c <= 2 ? c : 1;
      case 'music': return el.classList.contains('cover') ? (c >= 5 && r < .12 ? 2 : 1) : (c <= 2 ? c : 1);
      case 'embed': case 'video': return wide;
      case 'notes': case 'dna': return c <= 2 ? c : 2;
      case 'link': case 'knowledge': return 1;
      case 'chips': return c <= 2 ? c : (it.chips || []).length > 12 && c >= 4 ? 2 : 1;
      case 'screen': return c <= 2 ? c : (it.items || []).some(s => s.poster) && c >= 4 ? 2 : 1;
      default: return c <= 2 ? c : 1;
    }
  }

  // ---------- masonry grid with virtualization ----------
  const ROW = 6;                                     // grid rows are 6px; a card spans as many as it needs
  const gap = () => { const f = $('#feed'); return (f && parseFloat(getComputedStyle(f).columnGap)) || 16; };
  function columnCountFor(t) {
    const feed = $('#feed'), w = feed ? feed.clientWidth : innerWidth - 32;
    const min = isModern(t) ? 230 : t.density === 'airy' ? 300 : t.density === 'maximalist' ? 210 : 250;
    return Math.max(w < 520 ? 2 : 1, Math.floor((w + 16) / (min + 16)));
  }

  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const el = e.target;
      if (e.isIntersecting && el._parked) {          // came back near the screen: restore
        el.replaceChildren(...el._parked); el._parked = null; el.style.minHeight = '';
      } else if (!e.isIntersecting && !el._parked && el.isConnected && el.offsetHeight > 0 && !el.querySelector('iframe, audio')) {
        el.style.minHeight = el.offsetHeight + 'px'; // far above or below: park the contents
        el._parked = [...el.childNodes]; el.replaceChildren();
      }
    }
  }, { rootMargin: '3000px 0px' });

  function setupGrid(t) {
    const feed = $('#feed');
    S.colCount = columnCountFor(t);
    feed.style.setProperty('--cols', S.colCount);
  }
  // Measure every card first, then set all heights (one layout pass, not one per card).
  function layout(els) {
    const g = gap();
    for (const el of els) el.style.gridColumn = 'span ' + spanFor(el);
    const hs = els.map(el => el.getBoundingClientRect().height);
    els.forEach((el, i) => { el.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((hs[i] + g) / ROW)); });
  }
  // A card's height can change after it is placed (the theme's fonts arrive, a
  // video opens): re-measure it whenever that happens so nothing overlaps.
  const sizeWatch = new ResizeObserver(entries => {
    const g0 = gap();
    for (const e of entries) {
      const el = e.target, h = e.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height;
      if (!h || el._parked) continue;
      const g = (el.parentElement && el.parentElement.id !== 'feed' && parseFloat(getComputedStyle(el.parentElement).columnGap)) || g0;
      const span = 'span ' + Math.max(1, Math.ceil((h + g) / ROW));
      if (el.style.gridRowEnd !== span) el.style.gridRowEnd = span;
    }
  });
  function addNodes(els) {
    const feed = $('#feed');
    for (const el of els) feed.appendChild(el);
    layout(els);
    els.forEach(el => { io.observe(el); sizeWatch.observe(el); });
  }
  // Add cards to the open aesthetic page (js/pages.js): at the top (after the opening card) or the end.
  function addToFeed(items, { top = false, token } = {}) {
    const feed = $('#feed');
    if (!feed || (token !== undefined && token !== S.token)) return [];
    const els = [];
    for (const it of items) {
      if (S.nodes.some(n => n._id === it.id)) continue;
      const el = renderItem(it); if (!el) continue;
      el._id = it.id; els.push(el);
    }
    if (!els.length) return els;
    if (top) {
      const lead = S.nodes[0]?.classList.contains('lead') ? S.nodes[0] : null;
      const ref = lead ? lead.nextSibling : feed.firstChild;
      for (const el of els) feed.insertBefore(el, ref);
      S.nodes.splice(lead ? 1 : 0, 0, ...els);
    } else { for (const el of els) feed.appendChild(el); S.nodes.push(...els); }
    layout(els); els.forEach(el => { io.observe(el); sizeWatch.observe(el); });
    return els;
  }
  function removeFromFeed(el) { el.remove(); S.nodes = S.nodes.filter(n => n !== el); }

  // Draw a list of cards in any box (Library, collections, discovery pages) with the
  // same look and sizing as the feeds. Returns the card elements.
  function mountCards(box, items, opts = {}) {
    box.classList.add('feed');
    const w = box.clientWidth || innerWidth - 32;
    const cols = opts.cols || Math.max(w < 520 ? 2 : 1, Math.floor((w + 14) / 266));
    box.style.setProperty('--cols', cols);
    const els = items.map(renderItem).filter(Boolean);
    if (opts.each) els.forEach(el => opts.each(el, el._item));   // e.g. Discover adds "why you see this"
    for (const el of els) box.appendChild(el);
    const keep = S.colCount; S.colCount = cols;
    for (const el of els) el.style.gridColumn = 'span ' + Math.min(cols, spanFor(el));
    S.colCount = keep;
    const g = parseFloat(getComputedStyle(box).columnGap) || 14;
    const hs = els.map(el => el.getBoundingClientRect().height);
    els.forEach((el, i) => { el.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((hs[i] + g) / ROW)); sizeWatch.observe(el); });
    return els;
  }
  window.RH_APP = { cleanTitle, addToFeed, removeFromFeed, feedNodes: () => S.nodes, token: () => S.token, renderItem, mountCards, safeUrl, IMG_HOSTS, LINK_HOSTS, esc, slug, liveFeed, getDirectory, flagOf: t => flagOf(t), loadFonts, HEADING_FONTS: () => HEADING_FONTS, walk: (s, i) => walk(s, i) };

  function relayoutAll() {
    if (!$('#feed') || !S.theme) return;
    for (const n of S.nodes) if (n._parked) { n.replaceChildren(...n._parked); n._parked = null; n.style.minHeight = ''; }
    setupGrid(S.theme);
    layout(S.nodes);
  }

  // ---------- viewer, music and video ----------
  const audio = new Audio();
  let playing = null;
  audio.addEventListener('ended', () => { playing?.classList.remove('on'); playing = null; });
  function togglePlay(card) {
    if (playing === card) { audio.pause(); card.classList.remove('on'); playing = null; return; }
    playing?.classList.remove('on');
    audio.src = card.dataset.preview; audio.play().catch(() => {});
    card.classList.add('on'); playing = card;
  }

  function openViewer(it) {
    let d = $('#viewer');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'viewer';
      d.addEventListener('click', e => { if (e.target === d || e.target.closest('.x')) d.close(); });
      document.body.appendChild(d);
    }
    d._item = it;
    const u = safeUrl(it.url, IMG_HOSTS);
    d.innerHTML = `<button class="x" type="button" aria-label="Close">×</button><img src="${esc(u)}" alt="${esc(shownTitle(it) || 'Untitled picture')}" referrerpolicy="no-referrer"><div class="info">${shownTitle(it) ? `<b>${esc(shownTitle(it))}</b>` : ''}<span>${it.artist ? esc(it.artist) + ' · ' : ''}${esc(it.license)}${it.via ? ' · ' + esc(it.via) : ''} · ${ext(it.source, 'Source and full credit', [...IMG_HOSTS, ...LINK_HOSTS])}</span>${it.about && S.mode === 'live' ? `<span>${hole(it.about, 'Fall into “' + esc(it.about) + '” ↓', 'fall')}</span>` : ''}</div>`;
    d.showModal();
    // Picture recognition (js/vision.js): what's in the picture, as rabbit holes to fall into.
    if (S.mode === 'live' && window.RH_VISION) window.RH_VISION.forViewer(it).then(r => {
      if (!r?.subjects?.length || !d.open || d._item !== it) return;
      const info = d.querySelector('.info');
      if (!info || info.querySelector('.seen')) return;
      info.insertAdjacentHTML('beforeend', `<span class="seen">In this picture: ${r.subjects.map(x => hole(x.name, esc(x.name) + ' <span aria-hidden="true">↓</span>', 'fall')).join(' ')}</span>`);
    }).catch(() => {});
  }

  document.addEventListener('click', e => {
    const card = e.target.closest('.card');
    if (!card) return;
    if (e.target.closest('.play')) { togglePlay(card); return; }
    if (e.target.closest('.vid') && card.dataset.video) {
      const box = e.target.closest('.vid');
      box.outerHTML = `<iframe title="Video" src="https://www.youtube-nocookie.com/embed/${card.dataset.video}?autoplay=1&rel=0" style="aspect-ratio:16/9" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
      return;
    }
    if (e.target.closest('.k-image .ph') && card._item) openViewer(card._item);
  });

  // ---------- topic page ----------
  async function openTopic(title, s) {
    const token = ++S.token;
    S.cursor = null; S.done = false; S.loading = false; S.nodes = []; S.page = 0;
    audio.pause(); playing = null;
    const idx = S.trail.findIndex(x => x.slug === s);
    if (idx >= 0) S.trail = S.trail.slice(0, idx + 1);
    else { if (!S.viaLink) S.trail = []; S.trail.push({ slug: s, title }); }   // only links inside a feed extend the path
    S.viaLink = false;
    renderTrail();
    $('#viewer')?.close?.();
    $('#app').innerHTML = `<div class="world" id="world"><div class="wrap"><div class="hero"><p class="kicker">Falling…</p><h1>${esc(title)}</h1></div></div></div>`;
    scrollTo(0, 0);

    const unavailable = () => { $('#app').innerHTML = `<div class="wrap lobby"><h1 style="font-size:2.4rem">Not available</h1><p class="lede">This aesthetic isn’t available on Rabbit Hole. Some topics are left out because they promote hate, violence or harm.</p><p><a href="#">Back to the lobby</a></p></div>`; };
    let first;
    try {
      if (S.mode === 'live') {
        await getDirectory();   // knows the latest blocks, even when the feed is cached
        const exact = directory?.find(n => slug(n) === s);   // a shared link: use the aesthetic's real name
        if (exact && exact !== title) { title = exact; S.titles.set(s, exact); }
      }
      if (flagOf(title) === 'blocked' || flagOf(s) === 'blocked') { if (token === S.token) unavailable(); return; }
      first = await getFeed(title, null);
    }
    catch (e) {
      if (token !== S.token) return;
      if (e.status === 451) return unavailable();
      $('#app').innerHTML = `<div class="wrap lobby"><h1 style="font-size:2.4rem">Nothing down this hole</h1><p class="lede">${esc(e.message)}</p><p><a href="#">Back to the lobby</a></p></div>`; return;
    }
    if (token !== S.token) return;
    if (flagOf(first.topic.display || first.topic.title) === 'blocked') return unavailable();

    // Sensitive aesthetics open behind a content note, asked once per visit.
    const note = first.topic.sensitive || (flagOf(first.topic.display || first.topic.title) === 'sensitive' ? 'sensitive themes' : '');
    if (note && !sessionStorage.getItem('rh-cn-' + s)) {
      $('#app').innerHTML = `<div class="wrap lobby cnote-gate"><p class="kicker">Content note</p><h1 style="font-size:2.4rem">${esc(first.topic.display || first.topic.title)}</h1><p class="lede">Heads up: ${esc(note)}. Some pictures or text here may be upsetting.</p><p><button class="btn" id="cn-show">Show it</button> <a href="#">Back to the lobby</a></p></div>`;
      const go = await new Promise(res => { $('#cn-show').onclick = () => res(true); addEventListener('hashchange', () => res(false), { once: true }); });
      if (!go || token !== S.token) return;
      try { sessionStorage.setItem('rh-cn-' + s, '1'); } catch {}
    }

    S.topic = first.topic;
    S.titles.set(s, first.topic.display || first.topic.title);
    S.trail[S.trail.findIndex(x => x.slug === s)].title = first.topic.display || first.topic.title;
    renderTrail();
    const theme = await themeFor(first.topic.display || first.topic.title);
    if (token !== S.token) return;
    S.theme = theme;

    const t = first.topic;
    const fromWiki = t.source === 'aesthetics-wiki';
    const world = document.createElement('div'); world.id = 'world';
    applyTheme(world, theme);
    const orn = `<svg class="orn" viewBox="0 0 120 20" aria-hidden="true"><path d="M2 10h40m36 0h40M60 3c6 0 10 4 10 7s-4 7-10 7-10-4-10-7 4-7 10-7z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="60" cy="10" r="2.5" fill="currentColor"/></svg>`;
    // The first card already opens with the description: don't repeat it in the header.
    const leadCard = first.items.find(i => i.lead);
    const showDesc = t.description && !(leadCard && leadCard.body.startsWith(t.description.slice(0, 40)));
    const heroInner = `<p class="kicker">Rabbit hole${S.trail.length > 1 ? ' · level ' + S.trail.length : ''}${t.decade ? ' · ' + esc(t.decade) : ''}</p><h1>${esc(t.display || t.title)}</h1>${isModern(theme) && theme.nativeTitle ? `<p class="native" lang="${theme.nativeLang}">${esc(theme.nativeTitle)}</p>` : ''}${showDesc ? `<p>${esc(t.description)}</p>` : ''}${theme.rationale ? `<p class="why">${esc(theme.rationale)}</p>` : ''}`;
    const textSource = fromWiki ? `${ext(t.url, 'the Aesthetics Wiki')} (CC BY-SA 3.0)` : `${ext(t.url, 'Wikipedia')} (CC BY-SA 4.0)`;
    world.innerHTML = `${S.mode === 'snapshot' ? '<p class="notice wrap" style="margin-top:0">Preview with sample content. On the deployed site this feed loads live from the Aesthetics Wiki, museums, Wikimedia Commons, Openverse and Apple Music, and never runs out.</p>' : ''}<div class="wrap"><header class="hero ${isModern(theme) ? 'plain' : theme.hero}">${theme.hero === 'arch' && !isModern(theme) ? `<div class="frame">${heroInner}${orn}</div>` : heroInner}</header></div><div class="feed" id="feed"></div><div class="sentinel" id="sentinel" role="status">Loading more…</div><p class="credits wrap">Text from ${textSource}, shortened. Each picture carries its own author and license; open it for the full credit. Song previews courtesy of Apple Music. Reformatted by Rabbit Hole.</p>`;
    $('#app').replaceChildren(world);
    window.RH_DISCOVER?.topicHeader(world.querySelector('header.hero'), t.display || t.title);
    setupGrid(theme); S.imgN = 0;
    ingest(first, token);
    window.RH_PAGES?.open(world, t, s, token);   // founder's notes, saved finds, filters (js/pages.js)
    watchSentinel(token);
    document.fonts?.ready.then(() => { if (token === S.token) layout(S.nodes); });
  }

  function ingest(page, token) {
    if (token !== S.token) return;
    const known = new Set(S.nodes.map(n => n._id));
    // The same picture can come from two sources or two pages: show it once.
    const seen = new Set(S.nodes.map(n => n._src).filter(Boolean));
    const fresh = [];
    for (const it of page.items) {
      if (known.has(it.id)) continue;
      if (window.RH_PAGES && !window.RH_PAGES.allow(it)) continue;   // hidden by the founder
      const src = it.kind === 'image' ? String(it.image || it.full || it.url || '').replace(/\/\d+px-/, '/') : '';
      if (src && seen.has(src)) continue;
      const el = renderItem(it);
      if (!el) continue;
      el._id = it.id; el._src = src; if (src) seen.add(src); S.nodes.push(el); fresh.push(el);
    }
    addNodes(fresh);
    S.cursor = page.next; S.page++;
    window.RH_PAGES?.onPage(token);
    if (!page.next) { S.done = true; const s = $('#sentinel'); if (s) s.textContent = 'You reached the bottom of this hole. Pick a door above to go deeper.'; }
  }

  let sentinelIO = null;
  function watchSentinel(token) {
    sentinelIO?.disconnect();
    const el = $('#sentinel'); if (!el) return;
    sentinelIO = new IntersectionObserver(async es => {
      if (!es.some(e => e.isIntersecting) || S.loading || S.done || token !== S.token) return;
      S.loading = true;
      try {
        const page = await getFeed(S.topic.title, S.cursor);
        ingest(page, token);
      } catch (e) {
        el.innerHTML = `Could not load more (${esc(e.message)}). <button id="retry">Try again</button>`;
        $('#retry').onclick = () => { el.textContent = 'Loading more…'; S.loading = false; sentinelIO.unobserve(el); sentinelIO.observe(el); };
        S.loading = false; return;
      }
      S.loading = false;
      // If the new content did not push the sentinel off-screen, observe again so loading continues.
      sentinelIO.unobserve(el); sentinelIO.observe(el);
    }, { rootMargin: '1600px 0px' });
    sentinelIO.observe(el);
  }

  // ---------- lobby and the "all rabbit holes" page ----------
  const SAMPLE_NAMES = ['City Pop', 'Rococo', 'Cottagecore', 'Dark Academia', 'Vaporwave', 'Art Deco', 'Gothic', 'Bauhaus', 'Y2K', 'Fairycore', 'Brutalism', 'Ukiyo-e', 'Art Nouveau', 'Baroque', 'Memphis Design'];
  const HEADING_FONTS = [...new Set(FONT_PAIRS.map(p => p[0]))].map(f => f.replace(/ /g, '+'));

  async function getCards(params) {
    if (S.mode !== 'live') throw new Error('offline');
    const r = await fetch('/api/cards?' + new URLSearchParams(params));
    if (!r.ok) throw new Error('Cards unavailable');
    return r.json();
  }

  // A title card: the aesthetic's picture, its name in its own colours and font,
  // the decade and a few motifs. With no picture, a pattern in its colours.
  function titleCard(c, i = 0) {
    const t = normalizeTheme(S.themes[slug(c.title)], c.title);
    const img = c.sensitive ? '' : safeUrl(c.image, IMG_HOSTS);
    const r = rng(hash32(c.title));
    const shape = ['tall', 'square', 'tall', 'wide'][Math.floor(r() * 4)];
    const style = `--bg:${t.background};--fg:${t.foreground};--accent:${t.accent};--secondary:${t.secondary};--hf:'${t.headingFont}',Georgia,serif`;
    return `<li class="tcard ${img ? '' : 'noimg'} ${shape}" style="${style};animation-delay:${Math.min(i, 24) * 25}ms"><a href="#t-${slug(c.title)}" data-title="${esc(c.title)}">
      <span class="pic">${img ? `<img src="${esc(img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="pat" aria-hidden="true"></span>`}</span>
      <span class="label"><b>${esc(c.title)}</b>${c.sensitive ? '<small class="cnote">Content note</small>' : ''}${c.decade ? `<small>${esc(c.decade)}</small>` : ''}${c.motifs?.length ? `<span class="motifs">${c.motifs.slice(0, 3).map(m => `<i>${esc(m)}</i>`).join('')}</span>` : ''}</span>
    </a></li>`;
  }
  const cardGrid = (cards, cls = '') => `<ul class="tgrid ${cls}">${cards.map(titleCard).join('')}</ul>`;
  const wikiNote = '<p class="cardnote">Pictures and descriptions from the <a href="https://aesthetics.fandom.com/wiki/List_of_Aesthetics" target="_blank" rel="noopener noreferrer">Aesthetics Wiki</a>. Picture rights belong to their owners; this is a personal, non-commercial project.</p>';

  // Twelve aesthetics a day: the two hand-designed worlds plus ten picked by date.
  function todaysPicks(names) {
    const r = rng(hash32(new Date().toISOString().slice(0, 10)));
    const pool = names.filter(n => !['City Pop', 'Rococo'].includes(n) && flagOf(n) === 'ok'), picks = ['City Pop', 'Rococo'];
    while (picks.length < 12 && pool.length) picks.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
    return picks;
  }

  let directory = null;
  // Safety flags from the server: blocked aesthetics are never shown; sensitive ones get a content note
  // and are left out of suggestions. (The founder can change these in Studio.)
  const flags = { blocked: new Set(), sensitive: new Set() };
  const flagOf = t => { const k = String(t || '').toLowerCase(); return flags.blocked.has(k) || flags.blocked.has(slug(k)) ? 'blocked' : flags.sensitive.has(k) ? 'sensitive' : 'ok'; };
  async function getDirectory() {
    if (directory) return directory;
    try {
      const r = await fetch('/api/directory'); if (!r.ok) throw 0; const j = await r.json();
      for (const t of j.blocked || []) { flags.blocked.add(String(t).toLowerCase()); flags.blocked.add(slug(t)); }
      for (const t of j.sensitive || []) flags.sensitive.add(String(t).toLowerCase());
      if (Array.isArray(j.names) && j.names.length) return (directory = j.names);
    } catch {}
    return (directory = SAMPLE_NAMES);
  }

  function finder(value = '') {
    return `<form class="finder" id="finder" role="search"><input id="q" type="search" placeholder="Search ${directory && directory.length > 100 ? directory.length.toLocaleString() + ' ' : ''}aesthetics, or type any topic" autocomplete="off" aria-label="Search aesthetics" value="${esc(value)}"><button>Search</button></form><ul class="names" id="names" hidden></ul>`;
  }
  function wireFinder() {
    const list = $('#names'), q = $('#q');
    if (!q) return;
    const draw = () => {
      const f = q.value.trim().toLowerCase();
      if (!f || !directory) { list.hidden = true; return; }
      const hits = directory.filter(n => n.toLowerCase().includes(f)).slice(0, 14);
      list.hidden = false;
      list.innerHTML = hits.map(n => `<li><a href="#t-${slug(n)}" data-title="${esc(n)}">${esc(n)}</a></li>`).join('') || '<li class="dim">No aesthetic by that name. Press Search to look for it anyway.</li>';
    };
    q.oninput = draw;
    $('#finder').onsubmit = e => {
      e.preventDefault();
      const v = q.value.trim(); if (!v) return;
      const exact = directory?.find(n => n.toLowerCase() === v.toLowerCase());
      if (exact) { S.titles.set(slug(exact), exact); location.hash = '#t-' + slug(exact); }
      else if (directory?.some(n => n.toLowerCase().includes(v.toLowerCase()))) location.hash = '#all/1/q/' + encodeURIComponent(v);
      else { S.titles.set(slug(v), v); location.hash = '#t-' + slug(v); }
    };
  }

  async function lobby() {
    const token = ++S.token; S.trail = []; sentinelIO?.disconnect(); renderTrail(); audio.pause();
    loadFonts(HEADING_FONTS);
    $('#app').innerHTML = `<section class="lobby wrap"><div class="splash"><h1>Pick an aesthetic.<br>Keep falling.</h1><p class="lede">Every aesthetic is its own world with its own look. Scroll as far as you like, then follow a person, a song or a related aesthetic and fall into that one instead.</p>${finder()}<p class="dlink-home"><a href="#discover">Or let Rabbit Hole mix them for you: open Discover →</a></p></div>
      <div class="shelf-head"><h2>Today's rabbit holes</h2><a class="more" href="#all">Browse all aesthetics →</a></div>
      <div id="picks"><ul class="tgrid">${Array.from({ length: 12 }, () => '<li class="tcard ghost"></li>').join('')}</ul></div>
      <p class="browse"><a class="btn" href="#all" id="browse-all">Browse all aesthetics, A to Z →</a></p></section>`;
    const names = await getDirectory();
    if (token !== S.token) return;
    $('#q').placeholder = `Search ${names.length > 100 ? names.length.toLocaleString() + ' ' : ''}aesthetics, or type any topic`;
    if (names.length > 100) $('#browse-all').textContent = `Browse all ${names.length.toLocaleString()} aesthetics, A to Z →`;
    wireFinder();
    const picks = todaysPicks(names);
    try {
      const j = await getCards({ titles: picks.join('|') });
      if (token === S.token) $('#picks').innerHTML = cardGrid(j.cards) + wikiNote;
    } catch {
      if (token === S.token) $('#picks').innerHTML = cardGrid(picks.map(title => ({ title })));
    }
    window.RH_EDITORIAL?.lobby(token);   // "From the editors" (js/editorial.js), only if something is picked
  }

  // #all            -> page 1, A to Z
  // #all/3          -> page 3
  // #all/1/a/G      -> names starting with G
  // #all/2/q/core   -> names containing "core"
  function pager(page, pages, base) {
    if (pages <= 1) return '';
    const nums = new Set([1, 2, pages - 1, pages, page - 2, page - 1, page, page + 1, page + 2].filter(n => n >= 1 && n <= pages));
    const sorted = [...nums].sort((a, b) => a - b);
    let out = '', prev = 0;
    for (const n of sorted) {
      if (n - prev > 1) out += '<span class="gap">…</span>';
      out += n === page ? `<span class="cur" aria-current="page">${n}</span>` : `<a href="${base(n)}">${n}</a>`;
      prev = n;
    }
    return `<nav class="pager" aria-label="Pages">${page > 1 ? `<a class="step" href="${base(page - 1)}">← Previous</a>` : '<span class="step off">← Previous</span>'}<span class="nums">${out}</span>${page < pages ? `<a class="step" href="${base(page + 1)}">Next →</a>` : '<span class="step off">Next →</span>'}</nav>`;
  }

  async function allPage(page, mode, value) {
    const token = ++S.token; S.trail = []; sentinelIO?.disconnect(); renderTrail(); audio.pause();
    loadFonts(HEADING_FONTS);
    await getDirectory();
    if (token !== S.token) return;
    const params = { page: String(page) };
    if (mode === 'a') params.letter = value;
    if (mode === 'q') params.q = value;
    const base = n => `#all/${n}${mode ? `/${mode}/${encodeURIComponent(value)}` : ''}`;
    const title = mode === 'a' ? `Aesthetics starting with ${value === '#' ? 'a number or symbol' : value}` : mode === 'q' ? `Aesthetics matching “${value}”` : 'All rabbit holes';
    $('#app').innerHTML = `<section class="lobby allpage wrap"><h1>${esc(title)}</h1>${finder(mode === 'q' ? value : '')}<nav class="az" id="az" aria-label="Jump to a letter"></nav><div id="cards"><ul class="tgrid">${Array.from({ length: 24 }, () => '<li class="tcard ghost"></li>').join('')}</ul></div></section>`;
    wireFinder();
    scrollTo(0, 0);
    let j;
    try { j = await getCards(params); }
    catch (e) {
      if (token !== S.token) return;
      const names = (directory || SAMPLE_NAMES).slice((page - 1) * 24, page * 24);
      $('#cards').innerHTML = `<p class="notice">Title cards are unavailable right now (${esc(e.message)}). Here are the names instead.</p>${cardGrid(names.map(title => ({ title })))}`;
      return;
    }
    if (token !== S.token) return;
    const L = j.letters || {};
    $('#az').innerHTML = `<a href="#all" class="${!mode ? 'on' : ''}">All</a>` + ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l =>
      L[l] ? `<a href="#all/1/a/${encodeURIComponent(l)}" class="${mode === 'a' && value === l ? 'on' : ''}" title="${L[l]} aesthetics">${l}</a>` : `<span>${l}</span>`).join('');
    const from = (j.page - 1) * j.per + 1, to = Math.min(j.total, j.page * j.per);
    $('#cards').innerHTML = j.total
      ? `<p class="count">${from}–${to} of ${j.total.toLocaleString()}${mode ? ` · <a href="#all">show all ${j.all.toLocaleString()}</a>` : ''}</p>${cardGrid(j.cards)}${pager(j.page, j.pages, base)}${wikiNote}`
      : `<p class="lede">Nothing matches. <a href="#t-${slug(value)}" data-title="${esc(value)}">Fall into “${esc(value)}” anyway</a> or <a href="#all">see all aesthetics</a>.</p>`;
  }

  function renderTrail() {
    const t = $('#trail'); if (!t) return;
    if (!S.trail.length) { t.innerHTML = ''; window.RH_TRAILS?.onPath([]); return; }
    t.innerHTML = '<span class="sep">Path</span>' + S.trail.map((x, i) => (i === S.trail.length - 1 ? `<span class="here" aria-current="page">${esc(x.title)}</span>` : `<a href="#t-${x.slug}">${esc(x.title)}</a><span class="sep">›</span>`)).join('');
    window.RH_TRAILS?.onPath(S.trail);   // Rabbit Trails (js/trails.js): history and "Save trail"
  }
  // Walk a saved trail: open step i with the steps before it already on the path.
  function walk(steps, i) {
    steps.forEach(x => S.titles.set(x.slug, x.title));
    const target = '#t-' + steps[i].slug;
    S.trail = steps.slice(0, i).map(x => ({ ...x })); S.viaLink = true;   // the next openTopic adds step i
    if (location.hash === target) route(); else location.hash = target;
  }

  // ---------- routing ----------
  function route() {
    const h = location.hash.slice(1);
    $('#viewer')?.open && $('#viewer').close();
    // Account pages (#signin, #settings, #u-name ...) live in js/account.js.
    const ext = window.RH_ROUTES;
    if (ext && ext.match(h)) { ++S.token; S.trail = []; sentinelIO?.disconnect(); renderTrail(); audio.pause(); ext.render(h); return; }
    if (h.startsWith('t-') && h.length > 2) {
      const s = h.slice(2);
      const title = S.titles.get(s) || s.replace(/-/g, ' ');
      openTopic(title, s);
    } else if (h === 'all' || h.startsWith('all/')) {
      const [, page, mode, ...rest] = h.split('/');
      const value = rest.length ? decodeURIComponent(rest.join('/')) : '';
      allPage(Math.max(1, parseInt(page, 10) || 1), ['a', 'q'].includes(mode) && value ? mode : '', value);
    } else lobby();
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-title]');
    if (a) { S.titles.set(slug(a.dataset.title), a.dataset.title); S.viaLink = !!a.closest('#feed, #viewer'); }
  });
  addEventListener('hashchange', route);
  let resizeTimer;
  let lastWidth = innerWidth;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (innerWidth !== lastWidth) { lastWidth = innerWidth; relayoutAll(); } }, 200);
  });

  // ---------- an old copy after "back" ----------
  // Going back from another page (Studio, say) can show this page exactly as it was, kept in the
  // browser's memory. If the site was updated in the meantime, that copy is out of date (old
  // buttons, old looks), so it reloads. If nothing changed, you keep your place.
  const versionOf = () => fetch('app.js', { method: 'HEAD', cache: 'no-cache' }).then(r => r.headers.get('etag') || r.headers.get('last-modified') || '').catch(() => '');
  const loadedVersion = location.protocol.startsWith('http') ? versionOf() : Promise.resolve('');
  addEventListener('pageshow', async e => {
    if (!e.persisted) return;
    const [was, now] = await Promise.all([loadedVersion, versionOf()]);
    if (was && now && was !== now) location.reload();
  });

  // ---------- boot ----------
  (async () => {
    if (!window.__THEMES__) S.themes = await loadJSON('themes.json', {});
    if (!window.__SNAPSHOT__) S.snapshot = await loadJSON('snapshot.json', null);
    loadFonts(['Bricolage+Grotesque:wght@400;600;700', 'Fraunces:opsz,wght@9..144,500;9..144,600']);
    route();
  })();
})();
