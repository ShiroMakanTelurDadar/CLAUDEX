// Mode Jawab: tombol ▶ kecil di pojok kiri atas layar (di atas aplikasi soal). Ketuk ▶ = AI membaca soal di layar dan menandai jawabannya
// dengan gelembung di atas pilihan yang benar. Tahan ▶ 1 detik = keluar dari Mode Jawab.
// Selama aktif, semua fitur lain dijeda: cek akun, cek otomatis, pancingan, auto-continue, jadwal, dan estafet.
// Native: MainActivity.AnswerOverlay (sesi Claude tak terlihat) dan AnswerA11y (layanan Aksesibilitas: baca layar, tombol, gelembung).
// Dibuka dari ikon 💬 (tahan tombol ikon aplikasi 0,5 detik, chat.js). File ini: pemilih akun, izin, keburaman, penanda "aktif", dan bendera
// window.AnswerMode.active yang dibaca app.js dan relay.js untuk menjeda diri.
(function () {
  'use strict';
  const G = () => (typeof P !== 'undefined' && P.GeckoBrowser) || null;
  const state = { active: false, name: '', alpha: 0.7 };
  let modalEl = null, bannerEl = null;

  const pct = (a) => Math.round(Math.max(0.1, Math.min(1, a)) * 100);

  // Geser keburaman tombol dan gelembung (10..100%). Berlaku langsung kalau Mode Jawab sedang aktif.
  function alphaSlider() {
    const val = el('span', { class: 'ansval', text: pct(state.alpha) + '%' });
    const rng = el('input', { type: 'range', min: '10', max: '100', step: '5', class: 'ansrange', 'aria-label': 'Keburaman tombol dan gelembung' });
    rng.value = String(pct(state.alpha));
    rng.addEventListener('input', () => {
      state.alpha = Number(rng.value) / 100;
      val.textContent = rng.value + '%';
      const g = G();
      if (g && g.answerAlpha) g.answerAlpha({ alpha: state.alpha }).catch(() => {});
    });
    return el('label', { class: 'ansalpha' }, el('span', { text: 'Keburaman' }), rng, val);
  }

  function drawBanner() {
    if (!state.active) { if (bannerEl) { bannerEl.remove(); bannerEl = null; } return; }
    if (!bannerEl) {
      bannerEl = el('div', { class: 'ansbanner', role: 'status' },
        el('div', { class: 'ansrow' },
          el('span', { class: 'anstxt' }),
          el('button', { type: 'button', class: 'ansoff', text: 'Matikan', onclick: stop })),
        alphaSlider());
      document.body.append(bannerEl);
    }
    bannerEl.querySelector('.anstxt').textContent = `🎯 Mode Jawab aktif${state.name ? ' · ' + (typeof shortName === 'function' ? shortName(state.name) : state.name) : ''}. Ketuk ▶ di kiri atas layar: teks layar disalin jadi file .md dan dikirim ke chat Claude, layar chat terbuka otomatis. Ketuk 💬 untuk buka/tutup layar chat. Tahan ▶ 1 detik untuk keluar. Fitur lain dijeda.`;
  }

  function setActive(on, name) {
    state.active = !!on;
    if (name !== undefined) state.name = name || '';
    document.body.classList.toggle('answer-on', state.active);
    drawBanner();
  }

  function closePicker() { if (modalEl) { modalEl.remove(); modalEl = null; } }

  async function openSettings(what) {
    const g = G();
    try { if (g && g.bgOpen) await g.bgOpen({ what }); } catch (_) { /* abaikan */ }
  }

  async function start(a) {
    const g = G();
    if (!native || !g || !g.answerStart) { toast('Mode Jawab butuh APK terbaru.'); return; }
    if (window.Relay && Relay.isRunning && Relay.isRunning()) { toast('Proyek estafet sedang berjalan. Hentikan dulu, lalu buka Mode Jawab.', 6500); return; }
    if (typeof checking !== 'undefined' && checking && typeof cancelChecks === 'function') cancelChecks();
    try {
      await g.answerStart({ accountId: a.id, email: typeof loginEmail === 'function' ? loginEmail(a) : '', alpha: state.alpha });
      setActive(true, a.name);
      toast('Mode Jawab aktif. Buka halaman materimu, lalu ketuk ▶ di pojok kiri atas.', 6000);
    } catch (e) {
      const m = String((e && e.message) || e);
      if (m === 'overlay') {
        toast('Izinkan "Tampil di atas aplikasi lain" untuk Claudex, lalu pilih akun lagi.', 8000);
        openSettings('overlay');
      } else if (m === 'a11y') {
        toast('Nyalakan layanan "Claudex Mode Jawab" di Aksesibilitas, lalu pilih akun lagi. Kalau tombolnya abu-abu: Info aplikasi > ⋮ > Izinkan setelan terbatas.', 11000);
        openSettings('a11y');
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

  async function open() {
    if (state.active) { toast('Mode Jawab sedang aktif. Ketuk Matikan di bawah, atau tahan ▶ 1 detik.'); return; }
    if (modalEl) return;
    const g = G();
    let st = { a11y: false, overlay: false };
    try { if (g && g.answerState) { st = await g.answerState(); if (typeof st.alpha === 'number') state.alpha = st.alpha; } } catch (_) { /* abaikan */ }
    if (modalEl) return;

    const perm = (ok, label, what, btn) => el('div', { class: 'ansperm' },
      el('span', { class: ok ? 'ansok' : 'ansno2', text: (ok ? '✓ ' : '✗ ') + label }),
      ok ? null : el('button', { type: 'button', class: 'ansfix', text: btn, onclick: () => openSettings(what) }));

    const list = (typeof accounts !== 'undefined' ? accounts : []).map((a) =>
      el('button', {
        type: 'button', class: 'anspick',
        onclick: () => { closePicker(); start(a); },
      }, el('b', { text: typeof shortName === 'function' ? shortName(a.name) : a.name }),
        el('span', { class: 'anssub', text: a.status === 'limit' ? 'Limit' : 'Free' })));
    const box = el('div', { class: 'ansbox', role: 'dialog', 'aria-label': 'Mode Jawab' },
      el('h3', { text: '🎯 Mode Jawab' }),
      el('p', { class: 'anshelp', text: 'Pilih SATU akun. Di atas aplikasi soal muncul tombol ▶ kecil di pojok kiri atas. Ketuk ▶: AI membaca soal di layar lalu menandai jawabannya dengan gelembung. Ketuk ▶: AI menyalin teks materi di layar jadi file .md, mengirimnya ke chat akun ini, dan layar chat terbuka otomatis (geser lewat bilah atas, ubah ukuran dengan menarik ◢, tutup dengan ✕; ketuk 💬 untuk buka/tutup manual). Tahan ▶ 1 detik untuk keluar. Fitur lain dijeda selama aktif.' }),
      perm(!!st.overlay, 'Tampil di atas aplikasi lain', 'overlay', 'Izinkan'),
      perm(!!st.a11y, 'Layanan Aksesibilitas "Claudex Mode Jawab"', 'a11y', 'Nyalakan'),
      st.a11y ? null : el('p', { class: 'anshelp', text: 'Android 13+: kalau layanan tidak bisa dinyalakan (abu-abu), buka Info aplikasi Claudex, ketuk ⋮ lalu "Izinkan setelan terbatas".' }),
      st.a11y ? null : el('button', { type: 'button', class: 'ansfix', text: 'Buka Info aplikasi', onclick: () => openSettings('app') }),
      alphaSlider(),
      ...(list.length ? list : [el('p', { class: 'anshelp', text: 'Belum ada akun.' })]),
      el('button', { type: 'button', class: 'ansno', text: 'Batal', onclick: closePicker }));
    modalEl = el('div', { class: 'ansmodal', onclick: (e) => { if (e.target === modalEl) closePicker(); } }, box);
    document.body.append(modalEl);
  }

  async function sync() {
    const g = G();
    if (!native || !g || !g.answerState) return;
    try {
      const r = await g.answerState();
      if (typeof r.alpha === 'number') state.alpha = r.alpha;
      if (!!r.active !== state.active) setActive(!!r.active, r.active ? state.name : '');
    } catch (_) { /* abaikan */ }
  }

  window.AnswerMode = {
    get active() { return state.active; },
    open, stop, sync,
  };

  const g0 = G();
  if (native && g0 && g0.addListener) {
    g0.addListener('answerClosed', (e) => {
      if (state.active) toast(e && e.why === 'a11y' ? 'Layanan Aksesibilitas mati. Mode Jawab ditutup.' : 'Mode Jawab ditutup. Fitur lain jalan lagi.', 5000);
      setActive(false);
    });
    g0.addListener('answerState', (e) => { if (e && typeof e.active === 'boolean') setActive(e.active); });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();
})();
