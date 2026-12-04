// Mode dev "Semua Gratis": tombol di beranda (di samping Control) untuk membuka semua fitur Premium sementara.
// ON  = semua batas Free dicabut, Claudex S / Claudex Doc terbuka, mode hemat token mati (sama seperti Premium aktif).
// OFF = perilaku normal (ikut kode premium asli, kalau ada).
// Cara kerja: membungkus window.Premium, jadi relay.js / chat.js / control.js tidak perlu diubah logikanya.
// Muat file ini SEBELUM control.js dan relay.js. Untuk rilis: hapus <script src="devmode.js"> dan tombol #devBtn di index.html.
(() => {
  'use strict';
  const KEY = 'devFreeMode';
  const orig = window.Premium || null;   // modul lisensi asli (kalau ada)

  const read = () => { try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; } };   // default ON; toggle tetap bisa OFF
  let on = read();

  const real = () => { try { return !!(orig && orig.active && orig.active()); } catch (_) { return false; } };

  window.Premium = {
    active: () => on || real(),
    realActive: real,                                  // status lisensi asli, tanpa mode dev
    licensed: !!orig,                                  // false = tidak ada modul lisensi, jadi panel kode di Control disembunyikan
    exp: () => (orig && orig.exp ? orig.exp() : null),
    has: (f) => on || !!(orig && orig.has && orig.has(f)),                         // mode dev: semua fitur terbuka
    vip: () => on || !!(orig && orig.vip && orig.vip()),
    extraAccounts: () => (on ? Infinity : (orig && orig.extraAccounts ? orig.extraAccounts() : 0)),   // mode dev: akun tanpa batas
    summary: () => (orig && orig.summary ? orig.summary() : []),
    hasCode: () => !!(orig && orig.hasCode && orig.hasCode()),
    refresh: () => (orig && orig.refresh ? orig.refresh() : Promise.resolve({ ok: false, err: 'Modul premium tidak tersedia.' })),
    activate: (c) => (orig && orig.activate ? orig.activate(c) : Promise.resolve({ ok: false, err: 'Modul premium tidak tersedia.' })),
    remove: () => (orig && orig.remove ? orig.remove() : Promise.resolve()),
    dev: () => on,
    setDev(v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (_) { /* tetap berlaku untuk sesi ini */ }
      window.dispatchEvent(new Event('premiumchange'));
      return on;
    },
  };

  // ---------- Tombol ----------
  const ICON_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>';
  const ICON_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  function say(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.hidden = false;
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(say.t);
    say.t = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { t.hidden = true; }, 250); }, 4500);
  }

  function paint(btn) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? 'Mode dev Semua Gratis: aktif. Ketuk untuk mematikan' : 'Mode dev Semua Gratis: mati. Ketuk untuk menyalakan');
    btn.title = on ? 'Semua Gratis: ON (semua fitur premium terbuka)' : 'Semua Gratis: OFF';
    btn.innerHTML = on ? ICON_OPEN : ICON_LOCK;
  }

  function init() {
    const btn = document.getElementById('devBtn');
    if (!btn) return;
    paint(btn);
    btn.addEventListener('click', () => {
      window.Premium.setDev(!on);
      paint(btn);
      say(on
        ? 'Mode dev: Semua Gratis ON. Semua batas Free dan fitur Premium terbuka sementara.'
        : 'Mode dev: Semua Gratis OFF. Batas Free berlaku lagi' + (real() ? ' (kode premium Anda tetap aktif).' : '.'));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
