/* Rabbit Hole: Appreciate and New to me (migration 0010).
 *
 * Two small private reactions on every card and discovery page:
 *   ♥ Appreciate   "I love this"
 *   ✦ New to me    "I'd never seen this before"
 * Nobody sees who reacted and there are no public counts. Members see private totals for
 * their own posts (Contribute → Your contributions). A live feed card is stored first
 * (/api/rh?action=store); the reaction itself is written under the database's own rules. */
(() => {
  'use strict';
  const ACC = () => window.RH_ACCOUNT, LIB = () => window.RH_LIBRARY;
  const KINDS = {
    appreciate: { label: 'Appreciate', on: 'Appreciated', icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>' },
    new_to_me: { label: 'New to me', on: 'New to me', icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 3l2 6.5L20.5 12 14 14l-2 7-2-7-6.5-2L10 9.5z"/></svg>' }
  };
  // What this person has reacted to: by discovery id, and by fingerprint for live cards.
  const mine = { appreciate: { ids: new Set(), fps: new Set() }, new_to_me: { ids: new Set(), fps: new Set() } };
  const has = (k, it) => !!((it._discId && mine[k].ids.has(it._discId)) || (it.fp && mine[k].fps.has(it.fp)));

  function buttons(it, cls) {
    const w = document.createElement('div'); w.className = cls;
    for (const k of Object.keys(KINDS)) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.k = k;
      b.innerHTML = KINDS[k].icon + `<span>${KINDS[k].label}</span>`;
      w.appendChild(b);
    }
    mark(w, it);
    return w;
  }
  function mark(w, it) {
    w.querySelectorAll('button[data-k]').forEach(b => {
      const k = b.dataset.k, on = has(k, it);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', KINDS[k].label + ': “' + (it.title || it.heading || it.big || 'this') + '”');
      b.title = on ? KINDS[k].on + ' (press to undo)' : KINDS[k].label;
      b.querySelector('span').textContent = on ? KINDS[k].on : KINDS[k].label;
    });
  }
  const markAll = () => document.querySelectorAll('.react, .dreact').forEach(w => { const it = w._item || w.closest('.card')?._item; if (it) mark(w, it); });

  // The two buttons on a card (bottom left).
  function decorate(el, it) {
    if (!it || it.lead || (!it.sig && !it._discId)) return;
    el.appendChild(buttons(it, 'react'));
  }
  // The same buttons on a discovery's own page.
  function bar(it) { const w = buttons(it, 'dreact'); w._item = it; return w; }

  async function load() {
    const acc = ACC(); if (!acc) return;
    for (const k in mine) { mine[k].ids.clear(); mine[k].fps.clear(); }
    const sb = await acc.client().catch(() => null);
    if (sb && acc.session) {
      const { data } = await sb.from('reactions').select('kind, discovery_id, discoveries(fingerprint)').limit(10000);
      for (const r of data || []) { mine[r.kind]?.ids.add(r.discovery_id); if (r.discoveries?.fingerprint) mine[r.kind]?.fps.add(r.discoveries.fingerprint); }
    }
    markAll();
  }

  // Which stored discovery is this? A live card is stored first.
  async function idOf(sb, it) {
    if (it._discId) return it._discId;
    if (it.fp) { const { data } = await sb.from('discoveries').select('id').eq('fingerprint', it.fp).maybeSingle(); if (data?.id) return data.id; }
    if (!it.sig) throw new Error('This can’t be marked.');
    const token = ACC().session.access_token;
    const { _discId, ...item } = it;
    const r = await fetch('/api/rh?action=store', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ item }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
    return j.id;
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('.react button[data-k], .dreact button[data-k]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const w = b.parentElement, it = w._item || w.closest('.card')?._item; if (!it) return;
    const acc = ACC(), cfg = await acc.ready; if (!cfg?.enabled) return;
    const sb = await acc.client();
    if (!acc.session) { sessionStorage.setItem('rh-back', location.hash || '#'); location.hash = '#signin'; return; }
    const k = b.dataset.k, turnOn = !has(k, it);
    b.disabled = true;
    try {
      const id = await idOf(sb, it);
      if (!it._discId) it._discId = id;
      const me = acc.session.user.id;
      const r = turnOn
        ? await sb.from('reactions').insert({ user_id: me, discovery_id: id, kind: k })
        : await sb.from('reactions').delete().eq('user_id', me).eq('discovery_id', id).eq('kind', k);
      if (r.error && !/duplicate/.test(r.error.message)) throw new Error('Couldn’t save that. Please try again.');
      if (turnOn) { mine[k].ids.add(id); if (it.fp) mine[k].fps.add(it.fp); }
      else { mine[k].ids.delete(id); if (it.fp) mine[k].fps.delete(it.fp); }
      markAll();
      if (turnOn && !localStorage.getItem('rh-react-told')) { localStorage.setItem('rh-react-told', '1'); LIB()?.toast?.('Only you can see what you appreciate or mark as new. Find them in your Library.'); }
    } catch (err) { LIB()?.toast?.(err.message); }
    b.disabled = false;
  }, true);

  window.RH_REACTIONS = { decorate, bar, load, markAll, KINDS };
})();
