/* Rabbit Hole: reports and copyright notices (Phase 5, migration 0009).
 *
 *   A small "Report" button on every card, and on each discovery's own page.
 *   #copyright              a copyright notice: "this is my work" (no account needed)
 *   #copyright/<id>         the same, for one discovery
 *
 * The server (api/_reports.js) checks everything; the founder decides in Studio → Reports. */
(() => {
  'use strict';
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const REASONS = [
    ['hate', 'Hate or extremism', 'Attacks people for who they are, or praises hate movements.'],
    ['harassment', 'Harassment or bullying', 'Targets a real person.'],
    ['sexual', 'Sexual content', 'Nudity or sexual content that doesn’t belong here.'],
    ['violence', 'Violence or gore', 'Graphic or glorified violence.'],
    ['self_harm', 'Self-harm', 'Encourages hurting yourself.'],
    ['spam', 'Spam or a scam', 'Advertising, scams or misleading links.'],
    ['misinformation', 'Wrong information', 'A false date, creator or fact. Please say what’s wrong.'],
    ['wrong_aesthetic', 'Wrong aesthetic', 'Doesn’t belong in this aesthetic.'],
    ['other', 'Something else', 'Please say what’s wrong.']
  ];
  const FLAG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 21V4m0 0h11l-2 4 2 4H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

  const api = async (action, body) => {
    const s = ACC()?.session;
    const r = await fetch('/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: 'Something went wrong' }));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { problems: j.problems || [j.error], status: r.status });
    return j;
  };
  // What a report is about: a stored discovery, or a sealed live card (the server stores it first).
  // Members' own public things (migration 0017): a shared trail, a public collection, a profile.
  const THING_COL = { trail: 'trail_id', collection: 'collection_id', profile: 'profile_id', publication: 'publication_id' };
  const targetOf = it => it._subject ? { [THING_COL[it._subject]]: it._id } : it._discId ? { discovery_id: it._discId, hole: it.hole || null } : { item: it, hole: it.hole || null };
  const titleOf = it => it.title || it.heading || it.big || it.q || 'this';
  const KEEP = 'rh-report-target';

  // ---------- the button on cards ----------
  function decorate(el, it) {
    if (!it || it.lead || (!it.sig && !it._discId)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rep';
    b.setAttribute('aria-label', 'Report “' + titleOf(it) + '”');
    b.title = 'Report';
    b.innerHTML = FLAG;
    el.appendChild(b);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('.card > .rep'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const it = b.closest('.card')._item; if (it) open(it, b);
  }, true);

  // ---------- the report box ----------
  async function open(it, opener) {
    let d = $('#reportbox');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'reportbox'; d.setAttribute('aria-labelledby', 'reportbox-h');
      d.addEventListener('click', e => { if (e.target === d) d.close(); });
      document.body.appendChild(d);
    }
    d.onclose = () => opener?.focus?.();
    const signedIn = !!ACC()?.session;
    const reasons = it._subject ? REASONS.filter(([k]) => k !== 'wrong_aesthetic') : REASONS;
    const copyrightLink = it._subject ? '' : `<p class="crlink">Is this <b>your</b> work, shared without your permission? <a href="#copyright" id="gocr">Send a copyright notice</a> (no account needed).</p>`;
    d.innerHTML = `<form method="dialog" class="sbox rbox">
      <h2 id="reportbox-h">Report</h2><p class="what">${esc(titleOf(it))}</p>
      ${signedIn ? `<fieldset><legend>What’s wrong with it?</legend>
        ${reasons.map(([k, t, h]) => `<label class="opt"><input type="radio" name="reason" value="${k}"> <span><b>${esc(t)}</b><small>${esc(h)}</small></span></label>`).join('')}
      </fieldset>
      <label class="field"><span>Anything else we should know? (optional)</span><textarea name="details" rows="3" maxlength="2000"></textarea></label>
      <p class="muted small">Reports are private: the person who shared it isn’t told who reported it. The founder reviews every report.</p>`
      : `<p>Please <a href="#signin" id="gosignin">sign in</a> to report something. This keeps reports from being misused.</p>`}
      ${copyrightLink}
      <p class="say" role="status" aria-live="polite"></p>
      <div class="row"><button class="btn quiet" value="cancel">Cancel</button>${signedIn ? '<button type="submit" class="btn" id="rsend" value="send">Send report</button>' : ''}</div>
    </form>`;
    const f = d.querySelector('form');
    const say = (m, ok) => { const o = d.querySelector('.say'); o.textContent = m; o.className = 'say ' + (ok ? 'ok' : 'error'); };
    if (d.querySelector('#gocr')) d.querySelector('#gocr').onclick = () => { sessionStorage.setItem(KEEP, JSON.stringify({ ...targetOf(it), title: titleOf(it) })); d.close(); };
    d.querySelector('#gosignin')?.addEventListener('click', () => d.close());
    f.addEventListener('change', () => say(''));
    f.onsubmit = async e => {
      if (e.submitter?.value !== 'send') return;
      e.preventDefault();
      const reason = f.reason.value;
      if (!reason) return say('Choose what’s wrong with it.');
      const btn = d.querySelector('#rsend'); btn.disabled = true;
      try {
        const j = await api('report', { ...targetOf(it), reason, details: f.details.value });
        f.innerHTML = `<h2 id="reportbox-h">Thank you</h2><p>${j.hidden ? 'Several people reported this, so it’s hidden until the founder has looked at it.' : 'The founder will look at it. If it breaks the rules, it will be taken down.'}</p><div class="row"><button class="btn" value="done">Done</button></div>`;
      } catch (err) { say(err.message); btn.disabled = false; }
    };
    if (!d.open) d.showModal();
    d.querySelector('input, a, button')?.focus();
  }

  // ---------- #copyright: a notice from the owner ----------
  async function copyrightPage(id) {
    const acc = ACC();
    if (!(await acc?.needAccounts?.())) return;
    let t = null;
    try { t = JSON.parse(sessionStorage.getItem(KEEP)); } catch {}
    if (id) t = { discovery_id: id, title: '' };
    if (id && acc.client) {
      try { const sb = await acc.client(); const { data } = await sb.from('discoveries').select('title').eq('id', id).maybeSingle(); if (data) t.title = data.title; } catch {}
    }
    acc.page('Copyright notice', `
      <p class="lede">If something on Rabbit Hole is your work and was shared without your permission, tell us here and we’ll review it, usually within a few days. You don’t need an account.</p>
      <form class="aform crform" id="crf" novalidate>
        <fieldset><legend>What on Rabbit Hole is it?</legend>
          ${t ? `<p class="what"><b>${esc(t.title || 'The item you chose')}</b></p>` : ''}
          <label class="field"><span>${t ? 'Or paste a different Rabbit Hole link' : 'Paste the link of its Rabbit Hole page'}</span><input name="where" type="url" placeholder="${esc(location.origin)}/#d-…"><small>Open the item, choose “Details”, and copy the address. Or press “Report” on it and choose “Send a copyright notice”.</small></label>
        </fieldset>
        <label class="field"><span>Describe your work, and how this copies it</span><textarea name="work" rows="4" maxlength="2000" required></textarea></label>
        <label class="field"><span>Link to your original (optional)</span><input name="original_url" type="url" maxlength="1000" placeholder="https://…"></label>
        <div class="row2">
          <label class="field"><span>Your full name</span><input name="name" maxlength="200" autocomplete="name" required></label>
          <label class="field"><span>Your email</span><input name="email" type="email" maxlength="320" autocomplete="email" required><small>Only the founder sees it, to reply to you.</small></label>
        </div>
        <label class="opt"><input type="checkbox" name="good_faith"> <span>I believe in good faith that this use of the work isn’t authorised by the owner, their agent or the law.</span></label>
        <label class="opt"><input type="checkbox" name="accurate"> <span>The information in this notice is accurate, and I am the owner or allowed to act for the owner.</span></label>
        <label class="field"><span>Signature: type your full name</span><input name="signature" maxlength="200" required></label>
        <p class="muted small">If we take it down and the person who shared it believes it was a mistake, they can dispute it, and we may then put it back.</p>
        <div class="say" role="status" aria-live="polite"></div>
        <p><button type="submit" class="btn">Send notice</button></p>
      </form>`);
    const f = $('#crf');
    f.onsubmit = async e => {
      e.preventDefault();
      const out = f.querySelector('.say');
      let target = t ? { discovery_id: t.discovery_id, item: t.item, hole: t.hole || null } : null;
      const m = /#d-([0-9a-f-]{36})/.exec(f.where.value);
      if (m && ID.test(m[1])) target = { discovery_id: m[1] };
      if (!target) { out.className = 'say error'; out.textContent = 'Paste the link of the item’s Rabbit Hole page (it contains “#d-”).'; return; }
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await api('copyright', { ...target, work: f.work.value, original_url: f.original_url.value.trim(), name: f.name.value, email: f.email.value.trim(), good_faith: f.good_faith.checked, accurate: f.accurate.checked, signature: f.signature.value });
        sessionStorage.removeItem(KEEP);
        f.outerHTML = '<div class="say ok" role="status"><b>Notice sent.</b> Thank you. The founder will review it and reply by email.</div><p><a class="btn quiet" href="#">Back to Rabbit Hole</a></p>';
      } catch (err) {
        out.className = 'say error';
        out.innerHTML = `<b>Not sent yet:</b><ul>${(err.problems || [err.message]).map(p => `<li>${esc(p)}</li>`).join('')}</ul>`;
        btn.disabled = false;
      }
    };
  }

  // ---------- routes ----------
  const prev = window.RH_EXTRA_ROUTES;
  const mine = h => h === 'copyright' || /^copyright\/[0-9a-f-]{36}$/.test(h);
  window.RH_EXTRA_ROUTES = {
    match: h => mine(h) || !!prev?.match(h),
    render: h => mine(h) ? copyrightPage(h.slice(10) || null) : prev.render(h)
  };
  // A "Report" button for a member's public trail, collection or profile.
  const thingButton = (kind, id, title) => THING_COL[kind] && ID.test(id) ? `<button type="button" class="btn quiet rthing" data-rk="${kind}" data-rid="${esc(id)}" data-rt="${esc(title)}" aria-label="Report this ${kind === 'publication' ? 'post' : kind}: ${esc(title)}">${FLAG} Report</button>` : '';
  document.addEventListener('click', e => {
    const b = e.target.closest('.rthing'); if (!b) return;
    e.preventDefault();
    open({ _subject: b.dataset.rk, _id: b.dataset.rid, title: b.dataset.rt }, b);
  });

  window.RH_REPORTS = { decorate, open, api, thingButton };
})();
