// What Rabbit Hole won't show, and what it shows only with a content note.
//
//   blocked   - hidden everywhere: no page, no links, no Discover, can't be saved.
//               Hate and extremism, sexualising minors, glorifying terrorism or real violence.
//   sensitive - reachable by search or the A-Z list, with a content note, but never pushed:
//               not on the home page, in Discover, or in suggestions.
//               Gore, drug glamour, self-harm and trauma, explicit sexual themes.
//
// Three layers, in order of authority:
//   1. The founder's own decisions in Studio (table aesthetic_rules), which always win.
//   2. data/safety.json, made by scripts/safety-audit.js: every aesthetic's title and opening
//      text run through the rules below, so it can be reviewed before it goes live.
//   3. The same rules at request time, for pages that are new since the last audit.
//
// The rules read what a page says it is ("pairs synthwave with fascist imagery"), not single
// words, so history and critique (Swingjugend, "youth who opposed the Nazis") stay available.

const RULES = [
  // ---- blocked ----
  { level: 'blocked', reason: 'hate or extremism', title: /\b(nazi|fasc|fashwave|hyperborea|kkk|ku klux|aryan|white power|white pride|third reich|siegewave|totenkopf)/i,
    text: /\b(fascist|nazi|neo-?nazi|white[- ]nationalist|white[- ]supremacist|far-right|ethno-?nationalist|national socialist|antisemitic)\b[^.]{0,40}\b(imagery|ideolog|iconograph|aesthetic|symbol|propaganda|edits?|uniforms?|insignia|movement|views)|\b(combines|pairs|glorif\w*|romantici[sz]\w*|celebrat\w*)\b[^.]{0,60}\b(fascis\w*|nazi\w*|white[- ](nationalis|supremac)\w*|far-right|extremis\w*)/i },
  { level: 'blocked', reason: 'glorifying terrorism or real violence', title: /\b(terrorwave|larpercore|columbine|school ?shoot|mass ?shoot)/i,
    text: /\b(present|portray|depict)s?\b[^.]{0,40}\b(terrorists?|militants?|mass shooters?|school shooters?)\b[^.]{0,20}\b(as )?(stylish|heroes|heroic|icons?|cool)|nihilistic violent extremism|glorif\w*\b[^.]{0,30}\b(terroris\w*|mass shootings?|school shootings?|real-world violence)/i },
  { level: 'blocked', reason: 'sexualising minors', title: /\b(nymphet|loli(?!ta)\w*|pedo|shota)/i,
    text: /\b(young girls|underage|minors|children|preteens?|schoolgirls)\b[^.]{0,80}\b(sexual\w*|erotic\w*|seductive|provocative|edgy tone)|sexuali[sz]\w*\b[^.]{0,30}\b(minors|children|young girls|underage)/i },
  { level: 'blocked', reason: 'misogynist hate movement', title: /\b(incel|blackpill|dark triad|looksmax)/i,
    text: /\b(blackpill|lookism|manosphere|incel ideology)\b/i },
  // ---- sensitive ----
  { level: 'sensitive', reason: 'gore', title: /\b(gore|guro|cannibal|splatter|meatcore|necro)/i,
    text: /\b(gore|gory|dismember\w*|mutilat\w*|corpses?|viscera|entrails)\b/i },
  { level: 'sensitive', reason: 'drug glamour', title: /\b(heroin|cocaine|xanax)\b/i,
    text: /\b(glamori[sz]\w*|romantici[sz]\w*|celebrat\w*)\b[^.]{0,40}\b(drug use|heroin|cocaine|overdos\w*)/i },
  { level: 'sensitive', reason: 'self-harm, eating disorders or trauma', title: /\b(trauma|self-?harm|pro-?ana|thinspo|suicid)/i,
    text: /\b(self-?harm|suicid\w*|eating disorders?|anorexi\w*|pro-?ana|thinspo\w*|abuse survivors?)\b/i },
  { level: 'sensitive', reason: 'explicit sexual themes', title: /\b(bondage|fetish|bdsm|porn)/i,
    text: /\b(pornograph\w*|bdsm)\b/i },
  { level: 'sensitive', reason: 'real violence footage', title: /\b(military phonk)\b/i,
    text: /\b(real combat (clips|footage)|real-?world violence|fight footage|graphic violence)\b/i }
];
// Wiki categories that mean "handle with care" (the wiki's own, broader "Sensitive Content"
// category is not used: it includes Cottagecore and Dark Academia).
// (Its "Drugs" category isn't used either: it tags whole music scenes such as Indie Sleaze.)
const SENSITIVE_CATEGORIES = {};
// A sentence that is about opposing or resisting something isn't promoting it.
const OPPOSING = /\b(oppos\w*|resist\w*|against|defian\w*|rebell?\w*|persecut\w*|banned by|anti-?(fascis|nazi|racis)\w*|criticis\w*|critique|satir\w*|parod\w*)\b/i;

const ORDER = { ok: 0, sensitive: 1, blocked: 2 };
function classify(title, text = '', categories = []) {
  let out = { level: 'ok', reason: '' };
  const sentences = String(text).slice(0, 900).split(/(?<=[.!?])\s+/).filter(x => !OPPOSING.test(x));
  for (const r of RULES) {
    if (ORDER[r.level] <= ORDER[out.level]) continue;
    if (r.title.test(title)) { out = { level: r.level, reason: r.reason, match: 'title' }; continue; }
    const hit = sentences.map(x => x.match(r.text)).find(Boolean);
    if (hit) out = { level: r.level, reason: r.reason, match: hit[0].slice(0, 120) };
  }
  if (out.level === 'ok') for (const c of categories) if (SENSITIVE_CATEGORIES[c]) { out = { level: 'sensitive', reason: SENSITIVE_CATEGORIES[c] }; break; }
  return out;
}

// ---- the lists, with the founder's decisions on top ----
let audit = {};
try { audit = require('./data/safety.json'); } catch {}
const key = t => String(t || '').trim().toLowerCase();
const fromAudit = new Map(Object.entries(audit.entries || {}).map(([t, v]) => [key(t), v]));

let rulesCache = { at: 0, map: new Map() };
async function founderRules() {
  if (Date.now() - rulesCache.at < 5 * 60 * 1000) return rulesCache.map;
  const url = process.env.SUPABASE_URL, k = process.env.SUPABASE_SECRET_KEY;
  if (!url || !k) return rulesCache.map;
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/aesthetic_rules?select=title,level,note', {
      headers: { apikey: k, ...(k.startsWith('eyJ') ? { Authorization: 'Bearer ' + k } : {}) }, signal: AbortSignal.timeout(4000)
    });
    if (r.ok) rulesCache = { at: Date.now(), map: new Map((await r.json()).map(x => [key(x.title), { level: x.level, reason: x.note || 'set by the founder', founder: true }])) };
    else rulesCache.at = Date.now();   // table not there yet: try again later
  } catch { rulesCache.at = Date.now() - 4 * 60 * 1000; }
  return rulesCache.map;
}

// The verdict for one aesthetic. Pass the page text when you have it.
async function verdict(title, text, categories) {
  const f = (await founderRules()).get(key(title));
  if (f) return f;
  const live = classify(title, text, categories);
  const a = fromAudit.get(key(title));
  return a && ORDER[a.level] >= ORDER[live.level] ? a : live;
}
// Everything not "ok", for filtering lists quickly: Map(lowercase title -> {level, reason}).
async function flagged() {
  const out = new Map(fromAudit);
  for (const [k, v] of await founderRules()) out.set(k, v);   // includes "ok" decisions, which clear a flag
  return out;
}
const levelOf = (map, title) => map.get(key(title))?.level || classify(title).level;

// Is the aesthetic behind a URL-style name ("nazi-chic") blocked?
const slugOf = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function blockedSlug(slug) {
  for (const [t, v] of await flagged()) if (v.level === 'blocked' && slugOf(t) === slug) return true;
  return classify(slug.replace(/-/g, ' ')).level === 'blocked';
}

// The automatic list, for Studio: [{ title, level, reason, because }].
const automatic = () => Object.entries(audit.entries || {}).filter(([, v]) => v.level !== 'ok').map(([title, v]) => ({ title, ...v }));

module.exports = { classify, verdict, flagged, levelOf, blockedSlug, automatic, generated: () => audit.generated || null, RULES };
