/* Rabbit Hole: the invite-only beta (Phase 8, migration 0018).
 *
 *   #feedback   send the founder an idea, a problem or a kind word, and see your earlier
 *               feedback with any reply.
 *
 * A small "Feedback" tab sits in the corner for signed-in members. Feedback is private: only
 * the member and the founder see it. If they agree, it notes which page they were on (its
 * address only, nothing else about their device). */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const ACC = () => window.RH_ACCOUNT;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KINDS = [
    ['idea', 'An idea', 'Something you wish Rabbit Hole did.'],
    ['problem', 'Something’s wrong', 'A bug, something confusing, or something that didn’t work.'],
    ['praise', 'Something you love', 'What’s working for you.'],
    ['other', 'Something else', '']
  ];
  const STATUS = { new: 'Sent', read: 'Read by the founder', done: 'Done' };
  const FROM = 'rh-feedback-from';
  const when = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  // ---------- the corner tab ----------
  function tab() {
    let t = $('#fbtab');
    if (!t) {
      t = document.createElement('a'); t.id = 'fbtab'; t.className = 'fbtab'; t.href = '#feedback'; t.textContent = 'Feedback';
      t.onclick = () => { if (location.hash !== '#feedback') sessionStorage.setItem(FROM, location.hash || '#'); };
      document.body.appendChild(t);
    }
    t.hidden = !ACC()?.session || location.hash === '#feedback';
  }
  addEventListener('hashchange', tab);
  ACC()?.ready?.then(() => setTimeout(tab, 0));
  const poll = setInterval(() => { if (ACC()?.session !== undefined) tab(); }, 1500);
  setTimeout(() => clearInterval(poll), 15000);

  // ---------- #feedback ----------
  async function page(msg = '') {
    const acc = ACC(); const sb = await acc?.needSignIn?.(); if (!sb) return;
    tab();
    const from = sessionStorage.getItem(FROM) || '';
    const mine = await sb.from('feedback').select('*').eq('user_id', acc.session.user.id).order('created_at', { ascending: false }).limit(50);
    if (mine.error) return acc.page('Feedback', '<p class="lede">Feedback isn’t set up yet.</p>');
    acc.page('Send feedback', `<p class="lede">Rabbit Hole is in a small, invite-only beta. Tell the founder what’s working, what isn’t, and what you’d like. Only the founder reads it.</p>
      <form class="aform" id="fbf" novalidate>
        <fieldset><legend>What is it?</legend>
          ${KINDS.map(([k, t, h], i) => `<label class="opt"><input type="radio" name="kind" value="${k}" ${i === 0 ? 'checked' : ''}> <span><b>${esc(t)}</b>${h ? `<small>${esc(h)}</small>` : ''}</span></label>`).join('')}
        </fieldset>
        <label class="field"><span>Your message</span><textarea name="message" rows="5" maxlength="2000" required></textarea></label>
        ${from && from !== '#' ? `<label class="check"><input type="checkbox" name="page" checked> <span>Include the page I was on (<code>${esc(from.slice(0, 120))}</code>). Only its address is sent.</span></label>` : ''}
        <button class="btn" type="submit">Send</button>
        <p class="say ${msg ? 'ok' : ''}" role="status" aria-live="polite">${esc(msg)}</p>
      </form>
      ${from && from !== '#' ? `<p><a href="${esc(from)}">Back to where you were</a></p>` : ''}
      <section aria-labelledby="h-fbmine"><h2 id="h-fbmine">Your feedback</h2>
        ${(mine.data || []).length ? `<ul class="fblist">${mine.data.map(f => `<li>
          <p class="muted">${esc(KINDS.find(k => k[0] === f.kind)?.[1] || f.kind)} · ${when(f.created_at)} · <span class="pill ${f.status === 'new' ? 'info' : 'ok'}">${esc(STATUS[f.status] || f.status)}</span></p>
          <p>${esc(f.message)}</p>
          ${f.reply ? `<p class="fbreply"><b>The founder replied</b> (${when(f.replied_at)}): ${esc(f.reply)}</p>` : ''}</li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>'}
      </section>`);
    const f = $('#fbf'), say = f.querySelector('.say');
    f.onsubmit = async e => {
      e.preventDefault();
      const message = f.message.value.trim();
      if (message.length < 5) { say.className = 'say error'; say.textContent = 'Write a little more, please (at least a few words).'; f.message.focus(); return; }
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      const { error } = await sb.from('feedback').insert({ user_id: acc.session.user.id, kind: f.kind.value, message, page: f.page?.checked ? from.slice(0, 200) : null });
      if (error) { say.className = 'say error'; say.textContent = error.message; btn.disabled = false; return; }
      page('Thank you! The founder will read it.');
    };
  }

  const prev = window.RH_EXTRA_ROUTES;
  window.RH_EXTRA_ROUTES = {
    match: h => h === 'feedback' || !!prev?.match(h),
    render: h => h === 'feedback' ? page() : prev.render(h)
  };
  window.RH_BETA = { tab };
})();
