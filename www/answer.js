// Mode Jawab: buka SATU akun sebagai jendela overlay transparan (di atas aplikasi lain) untuk menjawab soal.
// Selama aktif, semua fitur lain dijeda: cek akun, cek otomatis, pancingan, auto-continue, jadwal, dan estafet.
// Jendela dan tombol Tempel dibuat native (MainActivity.AnswerOverlay). Dibuka dari ikon 💬 (tahan tombol ikon aplikasi 0,5 detik, chat.js). File ini: pemilih akun, penanda "aktif", dan bendera
// window.AnswerMode.active yang dibaca app.js dan relay.js untuk menjeda diri.
(function () {
  'use strict';
  const G = () => (typeof P !== 'undefined' && P.GeckoBrowser) || null;
  const state = { active: false, name: '' };
  let modalEl = null, bannerEl = null;

  function drawBanner() {
    if (!state.active) { if (bannerEl) { bannerEl.remove(); bannerEl = null; } return; }
    if (!bannerEl) {
      bannerEl = el('div', { class: 'ansbanner', role: 'status' },
        el('span', { class: 'anstxt' }),
        el('button', { type: 'button', class: 'ansoff', text: 'Matikan', onclick: stop }));
      document.body.append(bannerEl);
    }
    bannerEl.querySelector('.anstxt').textContent = `🎯 Mode Jawab aktif${state.name ? ' · ' + (typeof shortName === 'function' ? shortName(state.name) : state.name) : ''}. Fitur lain dijeda.`;
  }

  function setActive(on, name) {
    state.active = !!on;
    if (name !== undefined) state.name = name || '';
    document.body.classList.toggle('answer-on', state.active);
    drawBanner();
  }

  function closePicker() { if (modalEl) { modalEl.remove(); modalEl = null; } }

  async function start(a) {
    const g = G();
    if (!native || !g || !g.answerStart) { toast('Mode Jawab butuh APK terbaru.'); return; }
    if (window.Relay && Relay.isRunning && Relay.isRunning()) { toast('Proyek estafet sedang berjalan. Hentikan dulu, lalu buka Mode Jawab.', 6500); return; }
    if (typeof checking !== 'undefined' && checking && typeof cancelChecks === 'function') cancelChecks();
    try {
      await g.answerStart({ accountId: a.id, email: typeof loginEmail === 'function' ? loginEmail(a) : '' });
      setActive(true, a.name);
      toast('Mode Jawab aktif. Buka aplikasi soalmu: jendela Claude tampil di atasnya.', 6000);
    } catch (e) {
      const m = String((e && e.message) || e);
      if (m === 'overlay') {
        toast('Izinkan "Tampil di atas aplikasi lain" untuk Claudex, lalu ketuk 🎯 lagi.', 8000);
        try { await g.bgOpen({ what: 'overlay' }); } catch (_) { /* abaikan */ }
      } else {
        toast('Mode Jawab gagal dibuka: ' + m, 6500);
      }
    }
  }

  async function stop() {
    const g = G();
    try { if (g && g.answerStop) await g.answerStop(); } catch (_) { /* abaikan */ }
    setActive(false);
  }

  function open() {
    if (state.active) { toast('Mode Jawab sedang aktif. Ketuk Matikan di bawah untuk menutup.'); return; }
    if (modalEl) return;
    const list = (typeof accounts !== 'undefined' ? accounts : []).map((a) =>
      el('button', {
        type: 'button', class: 'anspick',
        onclick: () => { closePicker(); start(a); },
      }, el('b', { text: typeof shortName === 'function' ? shortName(a.name) : a.name }),
        el('span', { class: 'anssub', text: a.status === 'limit' ? 'Limit' : 'Free' })));
    const box = el('div', { class: 'ansbox', role: 'dialog', 'aria-label': 'Mode Jawab' },
      el('h3', { text: '🎯 Mode Jawab' }),
      el('p', { class: 'anshelp', text: 'Pilih SATU akun. Jendela chat transparan muncul di atas aplikasi lain, hanya dengan tombol Tempel. Semua fitur lain dijeda sampai kamu menutupnya.' }),
      ...(list.length ? list : [el('p', { class: 'anshelp', text: 'Belum ada akun.' })]),
      el('button', { type: 'button', class: 'ansno', text: 'Batal', onclick: closePicker }));
    modalEl = el('div', { class: 'ansmodal', onclick: (e) => { if (e.target === modalEl) closePicker(); } }, box);
    document.body.append(modalEl);
  }

  async function sync() {
    const g = G();
    if (!native || !g || !g.answerState) return;
    try { const r = await g.answerState(); if (!!r.active !== state.active) setActive(!!r.active, r.active ? state.name : ''); } catch (_) { /* abaikan */ }
  }

  window.AnswerMode = {
    get active() { return state.active; },
    open, stop, sync,
  };

  const g0 = G();
  if (native && g0 && g0.addListener) {
    g0.addListener('answerClosed', () => { if (state.active) toast('Mode Jawab ditutup. Fitur lain jalan lagi.', 5000); setActive(false); });
    g0.addListener('answerState', (e) => { if (e && typeof e.active === 'boolean') setActive(e.active); });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();
})();
