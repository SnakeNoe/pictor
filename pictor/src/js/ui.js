// Small UI helpers: queries, toasts, modals, popovers.
(function () {
  const PS = window.PS;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let toastTimer = null;
  function toast(msg, ms = 3200) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
  }

  // modal({title, html, buttons:[{label, value, primary}]}) -> Promise<value | null>
  function modal({ title, html, buttons, onOpen }) {
    return new Promise((resolve) => {
      const root = $('#modalRoot');
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `<div class="modal" role="dialog" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="modal-body">${html || ''}</div><div class="btns"></div></div>`;
      const btns = back.querySelector('.btns');
      const close = (v) => { document.removeEventListener('keydown', onKey, true); back.remove(); resolve(v); };
      (buttons || [{ label: 'OK', value: true, primary: true }]).forEach((b) => {
        const el = document.createElement('button');
        el.className = 'btn' + (b.primary ? ' primary' : '');
        el.textContent = b.label;
        el.addEventListener('click', () => close(b.value));
        btns.appendChild(el);
      });
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      };
      document.addEventListener('keydown', onKey, true);
      root.appendChild(back);
      if (onOpen) onOpen(back);
      const prim = back.querySelector('.btn.primary');
      if (prim) prim.focus();
    });
  }

  // Popovers: any [data-pop="id"] button toggles #id. Click outside closes.
  function closePopovers(except) {
    $$('.popover.open').forEach((p) => { if (p !== except) p.classList.remove('open'); });
    $$('.mbtn.open').forEach((b) => { if (!except || b.dataset.pop !== except.id) b.classList.remove('open'); });
  }
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-pop]');
    if (trigger) {
      const pop = document.getElementById(trigger.dataset.pop);
      const willOpen = !pop.classList.contains('open');
      closePopovers(pop);
      pop.classList.toggle('open', willOpen);
      const mb = document.querySelector(`.mbtn[data-pop="${trigger.dataset.pop}"]`);
      if (mb) mb.classList.toggle('open', willOpen);
      if (willOpen) pop.dispatchEvent(new CustomEvent('popopen'));
    }
  });
  // Close on press outside (pointerdown runs before any re-render of the popover).
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.popover') || e.target.closest('[data-pop]')) return;
    closePopovers(null);
  });

  Object.assign(PS, { $, $$, esc, toast, modal, closePopovers });
})();
