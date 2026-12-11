/* Rabbit Hole: Open Archives (migration 0013).
 *
 *   #archives   requests the founder posted for real gaps, open ones first. Signed-in members
 *               see the ones matching their interests or followed aesthetics at the top.
 *
 * Also: a short note on an aesthetic's page when it has open requests, and a small
 * "Open Archives for you" strip on Discover → For you (only real matches, never filler).
 * Answering a request goes through Contribute (#contribute/archive/<id>), so the usual
 * screening and review apply. Only an admin can mark a request as filled. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const INTERESTS = { art_history: 'Art history', fashion: 'Fashion', architecture: 'Architecture', music: 'Music', graphic_design: 'Graphic design',
    internet_culture: 'Internet culture', interior_design: 'Interior design', subcultures: 'Subcultures', nature: 'Nature' };
  const WANTS = { any: 'Any kind of contribution', upload: 'Pictures', link: 'Links: music, video, articles, books…', knowledge: 'Knowledge: history or facts, with sources' };
  const PRIORITY = { 1: 'Most wanted', 2: '', 3: '' };

  const client = async () => { const acc = ACC(); const cfg = await acc?.ready; if (!cfg?.enabled) return null; return acc.client().catch(() => null); };
  async function load(sb, slug = null) {
    const { data, error } = await sb.rpc('archive_requests', slug ? { slug } : {});
    return error ? null : data || [];
  }
  // Why a request suits this member: an interest they chose, or an aesthetic they follow.
  async function matcher(sb) {
    const acc = ACC(); if (!acc?.session) return () => '';
    if (!acc.me) await acc.refreshMe?.();
    const interests = new Set(acc.me?.personalize === false ? [] : acc.me?.interests || []);
    const { data } = acc.me?.personalize === false ? { data: [] } : await sb.from('aesthetic_marks').select('aesthetic').eq('kind', 'follow').limit(1000);
    const follows = new Set((data || []).map(m => m.aesthetic));
    return r => follows.has(r.aesthetic) ? 'You follow ' + r.aesthetic_title : interests.has(r.interest) ? 'You like ' + INTERESTS[r.interest].toLowerCase() : '';
  }

  const item = (r, why = '') => `<li class="oa ${r.status}">
      <p class="oa-aes"><a href="#t-${esc(r.aesthetic)}" data-title="${esc(r.aesthetic_title)}">${esc(r.aesthetic_title)}</a>${r.status === 'open' && PRIORITY[r.priority] ? ` <span class="pill">${PRIORITY[r.priority]}</span>` : ''}${why ? ` <span class="pill match">${esc(why)}</span>` : ''}</p>
      <h3>${esc(r.title)}</h3>
      ${r.detail ? `<p>${esc(r.detail)}</p>` : ''}
      <p class="muted small">${esc(WANTS[r.wants])}${r.interest ? ' · ' + esc(INTERESTS[r.interest]) : ''}</p>
      ${r.status === 'open'
        ? `<p><a class="btn" href="#contribute/archive/${esc(r.id)}">Answer this</a></p>`
        : `<p class="oa-filled">✓ Filled${r.filled_by_username ? ` by <a href="#u-${esc(r.filled_by_username)}">@${esc(r.filled_by_username)}</a>` : ''}${r.filled_discovery ? ` · <a href="#d-${esc(r.filled_discovery)}">See what they shared</a>` : ''}</p>`}
    </li>`;

  async function page() {
    const acc = ACC(); const sb = await client();
    if (!sb) return acc.page('Open Archives', '<p class="lede">Open Archives isn’t available right now.</p>');
    const rows = await load(sb);
    if (!rows) return acc.page('Open Archives', '<p class="lede">Open Archives isn’t set up yet.</p>');
    const why = await matcher(sb);
    const open = rows.filter(r => r.status === 'open').map(r => [r, why(r)]);
    const mine = open.filter(x => x[1]), rest = open.filter(x => !x[1]);
    const filled = rows.filter(r => r.status === 'fulfilled');
    acc.page('Open Archives', `${window.RH_CONTRIBUTE?.tabs?.('archives') || ''}
      <p class="lede">Things the archive is genuinely missing. If you know a good picture, link, or piece of history for one of these, share it: it’s reviewed like any contribution, and if it fills the request you’re credited on your profile.</p>
      ${!acc.session ? '<p class="muted"><a href="#signin">Sign in</a> to answer a request, and to see the ones that match your interests first.</p>' : ''}
      ${mine.length ? `<h2 class="subh">For you</h2><ul class="oalist">${mine.map(([r, w]) => item(r, w)).join('')}</ul>` : ''}
      ${rest.length ? `${mine.length ? '<h2 class="subh">Other open requests</h2>' : ''}<ul class="oalist">${rest.map(([r]) => item(r)).join('')}</ul>` : ''}
      ${!open.length ? '<p class="muted">No open requests right now. The founder posts them when an aesthetic is missing something.</p>' : ''}
      ${filled.length ? `<h2 class="subh">Filled</h2><ul class="oalist">${filled.slice(0, 30).map(r => item(r)).join('')}</ul>` : ''}`, true);
  }

  // A line on an aesthetic's page when it has open requests. Uses the world's own colours.
  async function forAesthetic(hero, slug) {
    if (!hero) return;
    const sb = await client(); if (!sb) return;
    const rows = (await load(sb, slug) || []).filter(r => r.status === 'open');
    if (!rows.length || !hero.isConnected) return;
    const p = document.createElement('p'); p.className = 'poa';
    p.innerHTML = `<b>Open Archives:</b> ${rows.slice(0, 3).map(r => `<a href="#contribute/archive/${esc(r.id)}">${esc(r.title)}</a>`).join(' · ')}${rows.length > 3 ? ` · <a href="#archives">${rows.length - 3} more</a>` : ''}`;
    hero.append(p);
  }

  // Discover → For you: up to three open requests that match this member. Nothing if none match.
  async function discoverStrip(before) {
    const sb = await client(); if (!sb || !ACC()?.session || !before?.isConnected) return;
    const rows = (await load(sb) || []).filter(r => r.status === 'open');
    if (!rows.length) return;
    const why = await matcher(sb);
    const picks = rows.map(r => [r, why(r)]).filter(x => x[1]).slice(0, 3);
    if (!picks.length || !before.isConnected) return;
    const sec = document.createElement('section'); sec.className = 'oastrip'; sec.setAttribute('aria-labelledby', 'h-oastrip');
    sec.innerHTML = `<h2 id="h-oastrip" class="subh">Open Archives for you</h2><ul class="oalist">${picks.map(([r, w]) => item(r, w)).join('')}</ul><p><a href="#archives">All open requests</a></p>`;
    before.before(sec);
  }

  // The request a contribution answers (for the Contribute form).
  async function request(id) {
    const sb = await client(); if (!sb) return null;
    return (await load(sb) || []).find(r => r.id === id) || null;
  }

  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => h === 'archives' || !!prev?.match(h),
    render: h => h === 'archives' ? page() : prev.render(h)
  };
  window.RH_ARCHIVES = { page, forAesthetic, discoverStrip, request, WANTS };
})();
