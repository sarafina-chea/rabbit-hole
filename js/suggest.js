/* Rabbit Hole: suggested edits to aesthetic pages (Phase 5, migration 0011).
 *
 *   #suggest/<aesthetic>   suggest a fact, a correction, a related aesthetic, the decade or the intro
 *
 * Nothing changes on the page until the founder accepts it in Studio → Edits. Accepted
 * suggestions credit the member on the page. The member's suggestions, and the founder's
 * replies, are listed under Contribute → Your contributions. */
(() => {
  'use strict';
  const ACC = () => window.RH_ACCOUNT, APP = () => window.RH_APP;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const KINDS = [
    ['add_fact', 'Add a fact', 'Something true about it, with a source, or your own reading of it.'],
    ['correct_fact', 'Correct a fact', 'Fix a fact already on the page.'],
    ['related', 'Related aesthetic', 'Another aesthetic it’s connected to.'],
    ['decade', 'Decade or period', 'When it began or was most popular.'],
    ['intro', 'Introduction', 'A better short description at the top of the page.']
  ];
  const STATUS = { pending: ['Waiting for review', 'info'], accepted: ['Accepted', 'ok'], declined: ['Not accepted', 'error'], withdrawn: ['Withdrawn', 'muted'] };
  const KINDNAME = Object.fromEntries(KINDS.map(([k, t]) => [k, t]));

  const api = async (action, body) => {
    const s = ACC()?.session;
    const r = await fetch('/api/rh?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: 'Something went wrong' }));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { problems: j.problems || [j.error] });
    return j;
  };

  async function form(s) {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    if (!acc.me || !acc.role) await acc.refreshMe?.();
    const names = await APP().getDirectory();
    const title = names.find(n => slug(n) === s);
    if (!title) return acc.page('Suggest an edit', '<p class="lede">That aesthetic wasn’t found.</p>');
    if (!acc.me?.username) return acc.page('Suggest an edit', '<p class="lede">Choose a username first, so your improvements can be credited to you.</p><p><a class="btn" href="#settings">Go to Settings</a></p>');
    let page = null;
    try { const r = await fetch('/api/rh?action=page&slug=' + encodeURIComponent(s)); if (r.ok) page = (await r.json()).page; } catch {}
    const facts = page?.facts || [];
    acc.page('Suggest an edit', `
      <p class="lede">Help make the <a href="#t-${esc(s)}">${esc(title)}</a> page better. The founder reads every suggestion; accepted ones are credited to you on the page.</p>
      <form class="aform cform sform" id="sf" novalidate data-kind="add_fact">
        <fieldset class="kinds"><legend>What would you like to change?</legend>
          ${KINDS.map(([k, t, h], i) => `<label class="kind"><input type="radio" name="kind" value="${k}" ${i === 0 ? 'checked' : ''} ${k === 'correct_fact' && !facts.length ? 'disabled' : ''}><b>${t}</b><small>${k === 'correct_fact' && !facts.length ? 'This page has no facts yet.' : h}</small></label>`).join('')}
        </fieldset>
        <label class="field only-correct"><span>Which fact?</span><select name="fact_index"><option value="">Choose one</option>${facts.map((f, i) => `<option value="${i}">${esc(f.text.length > 110 ? f.text.slice(0, 110) + '…' : f.text)}</option>`).join('')}</select></label>
        <label class="field only-text"><span class="lab-text">The fact</span><textarea name="text" rows="3" maxlength="1200"></textarea><small class="only-decade">For example “1970s”, or “1920s–1930s”.</small></label>
        <fieldset class="only-fact"><legend>What kind of fact is it?</legend>
          <label class="opt"><input type="radio" name="fact_kind" value="documented"> <span><b>Documented</b>: a fact you can back up with a source.</span></label>
          <label class="opt"><input type="radio" name="fact_kind" value="interpretation"> <span><b>Interpretation</b>: a reading, opinion or modern take.</span></label>
        </fieldset>
        <label class="field only-related"><span>Related aesthetic</span><input name="related" list="snames" autocomplete="off" placeholder="Start typing…"><datalist id="snames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
        <label class="field only-source"><span>Source (a link that backs it up)</span><input name="source" type="url" maxlength="500" placeholder="https://…"><small>Needed for documented facts. Museums, archives, books and encyclopedias are best.</small></label>
        <label class="field"><span class="lab-note">Why? (optional, for the founder)</span><textarea name="note" rows="2" maxlength="1000"></textarea></label>
        <div class="say" role="status" aria-live="polite"></div>
        <p><button type="submit" class="btn">Send suggestion</button> <a class="btn quiet" href="#t-${esc(s)}">Cancel</a></p>
      </form>`);
    const f = $('#sf');
    const sync = () => {
      const k = f.kind.value; f.dataset.kind = k;
      f.querySelector('.lab-text').textContent = { add_fact: 'The fact', correct_fact: 'How it should read', decade: 'Decade or period', intro: 'The introduction' }[k] || '';
      f.querySelector('.lab-note').textContent = k === 'related' ? 'How are they related?' : 'Why? (optional, for the founder)';
      if (k === 'decade' && !f.text.value) f.text.value = page?.decade || '';
      if (k === 'intro' && !f.text.value) f.text.value = page?.intro || '';
    };
    f.querySelectorAll('[name=kind]').forEach(x => x.onchange = () => { f.text.value = ''; sync(); });
    f.fact_index.onchange = () => { const x = facts[+f.fact_index.value]; if (x) { f.text.value = x.text; f.querySelector(`[name=fact_kind][value=${x.kind}]`).checked = true; f.source.value = x.source || ''; } };
    sync();
    f.onsubmit = async e => {
      e.preventDefault();
      const out = f.querySelector('.say'), btn = f.querySelector('button[type=submit]');
      const k = f.kind.value;
      btn.disabled = true;
      try {
        await api('suggest', { aesthetic: s, kind: k, text: f.text.value, fact_kind: f.querySelector('[name=fact_kind]:checked')?.value || null,
          fact_index: f.fact_index.value === '' ? null : +f.fact_index.value, source: f.source.value.trim(), related: f.related.value, note: f.note.value });
        f.outerHTML = `<div class="say ok" role="status"><b>Sent. Thank you!</b> The founder will look at it. You’ll see the decision under <a href="#contribute/mine">Your contributions</a>.</div><p><a class="btn quiet" href="#t-${esc(s)}">Back to ${esc(title)}</a> <a class="btn quiet" href="#suggest/${esc(s)}">Suggest something else</a></p>`;
      } catch (err) {
        out.className = 'say error';
        out.innerHTML = `<b>Not sent yet:</b><ul>${(err.problems || [err.message]).map(p => `<li>${esc(p)}</li>`).join('')}</ul>`;
        btn.disabled = false;
      }
    };
  }

  // The member's own suggestions, for Contribute → Your contributions.
  async function mineList(sb, userId) {
    const { data, error } = await sb.from('page_suggestions').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(200);
    if (error || !data?.length) return '';
    const live = data.filter(x => x.status !== 'withdrawn');
    if (!live.length) return '';
    return `<h2 class="subh">Your suggested edits</h2><ul class="sublist suglist">${live.map(x => {
      const [label, cls] = STATUS[x.status] || [x.status, ''];
      return `<li data-sid="${esc(x.id)}"><div></div><div><b>${esc(KINDNAME[x.kind] || x.kind)}</b> on <a href="#t-${esc(x.aesthetic)}">${esc(x.aesthetic.replace(/-/g, ' '))}</a> <span class="pill ${cls}">${label}</span><br>
        <small class="muted">${esc((x.text || '').slice(0, 160))}${(x.text || '').length > 160 ? '…' : ''} · sent ${new Date(x.created_at).toLocaleDateString()}</small>
        ${x.review_note ? `<p class="revnote"><b>The founder:</b> ${esc(x.review_note)}</p>` : ''}
        ${x.status === 'pending' ? '<p class="acts"><button type="button" class="btn quiet swd">Withdraw</button></p>' : ''}</div></li>`;
    }).join('')}</ul>`;
  }
  function wire(after) {
    document.querySelectorAll('.suglist .swd').forEach(b => b.onclick = async () => {
      if (!confirm('Withdraw this suggestion?')) return;
      try { await api('suggest-withdraw', { id: b.closest('li').dataset.sid }); after(); } catch (e) { alert(e.message); }
    });
  }

  const prev = window.RH_EXTRA_ROUTES;
  const mine = h => /^suggest\/[a-z0-9-]{1,120}$/.test(h);
  window.RH_EXTRA_ROUTES = {
    match: h => mine(h) || !!prev?.match(h),
    render: h => mine(h) ? form(h.slice(8)) : prev.render(h)
  };
  window.RH_SUGGEST = { form, mineList, wire };
})();
