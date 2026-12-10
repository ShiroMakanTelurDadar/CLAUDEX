// Mode Catat: pilih akun dan timer, lalu tombol overlay (Mulai, Kirim, Batal) muncul di atas aplikasi lain.
// window.AnswerMode.active hanya true saat catatan sedang dikirim (fitur lain dijeda sebentar).
(function () {
  'use strict';
  const G = () => (typeof P !== 'undefined' && P.GeckoBrowser) || null;
  let sending = false, modal = null;
  const close = () => { if (modal) { modal.remove(); modal = null; } };
  const settings = (what) => { const g = G(); if (g && g.bgOpen) g.bgOpen({ what }).catch(() => {}); };

  async function stop() {
    const g = G();
    if (g && g.answerStop) await g.answerStop().catch(() => {});
    close();
    toast('Tombol Mode Catat ditutup.');
  }

  function open() {
    const g = G();
    if (!native || !g || !g.answerStart) { toast('Mode Catat butuh APK terbaru.'); return; }
    if (modal) return;
    const num = (max, label) => el('input', { type: 'number', min: '0', max: String(max), value: '0', 'aria-label': label });
    const h = num(12, 'Jam'), m = num(59, 'Menit'), s = num(59, 'Detik');
    const excl = el('input', { type: 'text', placeholder: 'mis. Telegram, Gmail', 'aria-label': 'Aplikasi dikecualikan' });
    async function start(a) {
      const sec = (Number(h.value) || 0) * 3600 + (Number(m.value) || 0) * 60 + (Number(s.value) || 0);
      if (sec && (sec < 20 || sec > 43200)) { toast('Timer minimal 20 detik, maksimal 12 jam.'); return; }
      try {
        await g.answerStart({ accountId: a.id, email: typeof loginEmail === 'function' ? loginEmail(a) : '', seconds: sec, exclude: excl.value });
        close();
        if (sec > 21600) toast('Timer di atas 6 jam: sebaiknya sambil dicas.', 8000);
      } catch (e) {
        const why = String((e && e.message) || e);
        if (why === 'overlay' || why === 'a11y') { toast('Izinkan dulu, lalu pilih akun lagi.', 6000); settings(why); }
        else toast('Mode Catat gagal: ' + why, 6000);
      }
    }
    const list = (typeof accounts !== 'undefined' ? accounts : []).map((a) =>
      el('button', { type: 'button', class: 'anspick', onclick: () => start(a) },
        el('b', { text: typeof shortName === 'function' ? shortName(a.name) : a.name })));
    const box = el('div', { class: 'ansbox', role: 'dialog', 'aria-label': 'Mode Catat' },
      el('h3', { text: '📝 Mode Catat' }),
      el('p', { class: 'anshelp', text: 'Timer (jam, menit, detik). Semua 0 = manual. Beri tahu peserta lain kalau meeting dicatat.' }),
      h, m, s,
      el('p', { class: 'anshelp', text: 'Kecualikan juga (WhatsApp dan bank umum sudah otomatis):' }),
      excl,
      el('p', { class: 'anshelp', text: 'Pilih akun tujuan:' }),
      ...list,
      el('button', { type: 'button', class: 'ansfix', text: 'Matikan tombol overlay', onclick: stop }),
      el('button', { type: 'button', class: 'ansno', text: 'Batal', onclick: close }));
    modal = el('div', { class: 'ansmodal' }, box);
    document.body.append(modal);
  }

  window.AnswerMode = { get active() { return sending; }, open, stop };
  const g0 = G();
  if (native && g0 && g0.addListener) {
    g0.addListener('answerState', (e) => { sending = !!(e && e.active); });
    g0.addListener('answerClosed', () => { sending = false; });
    if (g0.answerState) g0.answerState().then((r) => { sending = !!r.active; }).catch(() => {});
  }
})();
