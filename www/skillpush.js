// Pasang satu file .skill ke semua akun Claude yang terdaftar dan sudah login di aplikasi.
// Tiap akun dibuka di sesi tersembunyi (mode "skill" di GeckoBrowser.bait), halaman Skills claude.ai dibuka, file diunggah lewat
// tombol halamannya, lalu hasilnya dibaca dari teks halaman. Tidak ada API resmi, jadi hasilnya dilaporkan per akun dan bisa diulang.
(function () {
  'use strict';
  const RC = window.RelayCore;
  const R = () => window.Relay;
  const g = () => (typeof P !== 'undefined' && P.GeckoBrowser) || null;
  const SKILL_DIR = '_skill';
  // Alamat unggah langsung dicoba dulu (tanpa klik Add > Upload plugin). Kalau tombol/input unggah tidak ketemu di sana
  // (skill-no-upload), otomatis lanjut ke halaman Plugins biasa. Akun ditentukan cookie sesi tersembunyi, jadi alamat sama dipakai semua akun.
  const SKILL_URLS = ['https://claude.ai/plugins/new/upload', 'https://claude.ai/plugins'];
  const TIMEOUT = 150000;
  const SKILL_EXT_RE = /\.(skill|zip|md)$/i;   // format yang diterima claude.ai: .skill, .zip, .md (.skill tidak harus zip)
  let busy = false, cancelReq = false;
  const LOG_KEY = 'cam_skill_log';   // { 'nama-skill': { at: ms, accounts: [nama akun] } } — catatan pemasangan yang berhasil lewat aplikasi ini
  const readLog = () => { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '{}') || {}; } catch (_) { return {}; } };
  const writeLog = (o) => { try { localStorage.setItem(LOG_KEY, JSON.stringify(o)); } catch (_) {} };
  const noteInstall = (skill, accName) => {
    const o = readLog(); const e = o[skill] || { at: 0, accounts: [] };
    e.at = Date.now(); if (!e.accounts.includes(accName)) e.accounts.push(accName);
    o[skill] = e; writeLog(o);
  };

  const ready = () => { const G = g(); return !!(typeof native !== 'undefined' && native && G && G.bait && G.projWrite && R() && R().ready()); };

  // Simpan file dari pemilih file ke Projects/_skill/<nama> per potongan (384 KB, kelipatan 3 supaya base64 tidak berpadding)
  async function saveFile(f) {
    // Nama file harus tetap berakhiran .skill / .zip / .md (RC.safeName membuang titik, claude.ai menolak file tanpa ekstensi)
    let safe = String(f.name || 'skill').split(/[\\/]/).pop().trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '').slice(0, 80);
    if (!SKILL_EXT_RE.test(safe)) safe += '.skill';
    const path = SKILL_DIR + '/' + safe;
    const u8 = new Uint8Array(await f.arrayBuffer());
    const CH = 3 * 128 * 1024;
    const fs = R().fs;
    await fs.del(path).catch(() => {});
    for (let off = 0; off < u8.length; off += CH) {
      const buf = u8.subarray(off, off + CH);
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      await fs.writeB64(path, btoa(bin), off > 0);
    }
    return { path, name: safe, size: u8.length };
  }

  // Pasang ke satu akun. Mengembalikan { ok, kind, msg } dengan kind: ok | has | loggedout | busy | fail
  async function installOne(a, file, skillName, force) {
    const G = g();
    let last = null;
    for (const url of SKILL_URLS) {
      if (cancelReq) return { ok: false, kind: 'fail', msg: 'dibatalkan' };
      let res;
      try { res = await G.bait({ accountId: a.id, url, mode: 'skill', command: force ? 'force' : '', expect: skillName, uploads: [file.path], timeoutMs: TIMEOUT }); }
      catch (e) { res = { state: 'fail', text: 'why:error ' + ((e && e.message) || e) }; }
      last = res;
      const v = RC.skillVerdict(res);
      if (v.kind !== 'fail' || !v.retryUrl) return Object.assign({ ok: v.kind === 'ok' || v.kind === 'has' }, v, { cards: res.cards || '' });
    }
    const v = RC.skillVerdict(last || {});
    return Object.assign({ ok: false }, v, { cards: (last && last.cards) || '' });
  }

  function open() {
    if (!ready()) { toast('Butuh APK terbaru.'); return; }
    if (!accounts.length) { toast('Tambahkan akun dulu.'); return; }
    const outEl = el('pre', { class: 'rlog', text: 'pilih file (.skill / .Zip / .md) untuk dipasang pada semua akun yang terpilih' });
    const nameEl = el('div', { class: 'hint2', text: '' });
    let chosen = null;
    const okSet = new Set();   // akun yang sudah terpasang di sesi popup ini (tidak diulang)
    const describe = () => { nameEl.textContent = chosen ? `${chosen.name} · ${(chosen.size / 1048576).toFixed(1)} MB · nama skill: ${RC.skillNameFromFile(chosen.name) || '?'}` : 'Belum ada file. File disimpan sementara dan dihapus otomatis setelah semua akun terpasang.'; };
    const dropFile = async () => { if (chosen) await R().fs.del(chosen.path).catch(() => {}); chosen = null; describe(); };
    const fileIn = el('input', { type: 'file', hidden: true, onchange: async (e) => {
      const f = (e.target.files || [])[0]; e.target.value = '';
      if (!f) return;
      if (!SKILL_EXT_RE.test(f.name || '')) { toast('Pilih file .skill, .zip, atau .md.', 4000); return; }
      if (f.size > 30 * 1024 * 1024) { toast('File lebih dari 30 MB, batas unggah claude.ai.', 5000); return; }
      nameEl.textContent = 'Menyimpan ' + f.name + '...';
      try { if (chosen && chosen.name !== f.name) await dropFile(); chosen = await saveFile(f); okSet.clear(); describe(); }
      catch (err) { chosen = null; nameEl.textContent = 'Gagal menyimpan: ' + ((err && err.message) || err); }
    } });
    let pool = accounts.filter((a) => !(a.check && a.check.state === 'loggedout')).map((a) => a.id);
    const poolEl = el('div', { class: 'rpool spool' });
    const paint = () => poolEl.replaceChildren(...accounts.map((a) => {
      const on = pool.includes(a.id);
      const out = a.check && a.check.state === 'loggedout';
      return el('button', { type: 'button', class: `rchip ${on ? 'on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => { pool = on ? pool.filter((x) => x !== a.id) : pool.concat(a.id); paint(); } },
        el('span', { class: 'rnum', text: on ? '✓' : '' }), el('span', { class: 'rnm', text: shortName(a.name) + (out ? ' (belum login)' : '') }));
    }));
    paint();
    const forceCb = el('input', { type: 'checkbox' }); forceCb.checked = true;
    const startB = el('button', { type: 'button', class: 'btn sm rb', text: 'Pasang' });
    describe();
    R().fs.list(SKILL_DIR).then((l) => { const f = (l || []).find((x) => SKILL_EXT_RE.test(x.path)); if (f && !chosen) { chosen = { path: SKILL_DIR + '/' + f.path, name: f.path, size: f.size || 0 }; describe(); } }).catch(() => {});
    const showList = () => {
      const log = readLog(); const names = Object.keys(log).sort((a, b) => log[b].at - log[a].at);
      const fmt = (t) => { const d = new Date(t); const p2 = (n) => String(n).padStart(2, '0'); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}.${p2(d.getMinutes())}`; };
      const lines = names.length
        ? names.map((n) => `• ${n}\n   ${fmt(log[n].at)} · ${log[n].accounts.map(shortName).join(', ')}`)
        : ['Belum ada catatan. Skill yang berhasil dipasang lewat aplikasi ini akan tercatat di sini.'];
      outEl.textContent = 'Skill yang pernah dipasang lewat aplikasi:\n\n' + lines.join('\n');
    };
    const m = R().modal(
      el('b', { class: 'stitle', text: '🧩 Pasang skill ke akun' }),
      el('div', { class: 'rbtns sbtns' },
        el('button', { type: 'button', class: 'btn-g rb', text: 'Pilih file .skill', onclick: () => fileIn.click() }),
        el('button', { type: 'button', class: 'btn-g rb', text: 'Buang file', onclick: async () => { if (busy) return; await dropFile(); okSet.clear(); toast('File sementara dihapus.'); } }),
        el('button', { type: 'button', class: 'btn-g rb', text: 'List skill', onclick: showList }),
      ), fileIn, nameEl,
      el('div', { class: 'slabel', text: 'Pilih akun (akun yang belum login akan di lewati)' }), poolEl,
      el('label', { class: 'slabel scheck' }, forceCb, el('span', { text: 'Timpa skill yang sudah terpasang/update file skill' })),
      el('div', { class: 'hint2', text: 'Dipasang lewat claude.ai/plugins/new/upload (cadangan: claude.ai/plugins > Add > Upload plugin). Skill butuh Code execution menyala di tiap akun (tidak diubah aplikasi).' }),
      outEl,
      el('div', { class: 'rbtns' },
        el('button', { type: 'button', class: 'btn-g rb', text: 'Tutup', onclick: () => { cancelReq = true; try { const G = g(); G && G.cancelCheck && G.cancelCheck(); } catch (_) {} m.remove(); } }),
        startB,
      ),
    );
    startB.onclick = async () => {
      if (busy) { cancelReq = true; startB.textContent = 'Membatalkan...'; try { const G = g(); G && G.cancelCheck && G.cancelCheck(); } catch (_) {} return; }
      if (!chosen) { toast('Pilih file .skill dulu.'); return; }
      const list = accounts.filter((a) => pool.includes(a.id) && !okSet.has(a.id));
      if (!list.length) { toast(pool.length ? 'Semua akun terpilih sudah terpasang.' : 'Pilih minimal satu akun.'); return; }
      if (typeof checking !== 'undefined' && checking) { toast('Sedang mengecek akun, tunggu sebentar.'); return; }
      if (R().isRunning && R().isRunning()) { toast('Ada proyek estafet yang berjalan. Tunggu atau hentikan dulu.', 5000); return; }
      const skillName = RC.skillNameFromFile(chosen.name) || 'shirovideo';
      busy = true; cancelReq = false; checking = true; startB.textContent = 'Batal';
      const lines = [];
      const show = () => { outEl.textContent = lines.join('\n'); };
      try {
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          if (cancelReq) { lines.push('Dibatalkan.'); break; }
          lines.push(`(${i + 1}/${list.length}) ${shortName(a.name)} ...`); show();
          const r = await installOne(a, chosen, skillName, forceCb.checked);
          lines[lines.length - 1] = `(${i + 1}/${list.length}) ${shortName(a.name)}: ${r.label}${r.detail ? ' · ' + r.detail : ''}`;
          if (r.ok) { okSet.add(a.id); noteInstall(skillName, a.name); }
          if (!r.ok && r.cards) lines.push('   ' + String(r.cards).slice(0, 260));
          show();
          if (r.kind === 'busy') { lines.push('Sesi tersembunyi sedang dipakai. Berhenti.'); break; }
        }
        const allOk = accounts.filter((a) => pool.includes(a.id)).every((a) => okSet.has(a.id));
        if (allOk && !cancelReq) { await dropFile(); lines.push('', 'Semua akun terpasang. File sementara dihapus dari penyimpanan aplikasi.'); }
        else lines.push('', `Terpasang ${okSet.size}/${pool.length} akun. File sementara disimpan supaya bisa diulang untuk akun yang gagal (ketuk Pasang lagi), atau pasang manual lewat Plugins > Add > Upload plugin.`);
        show();
      } finally { busy = false; checking = false; startB.textContent = 'Pasang'; }
    };
  }

  window.SkillPush = { open, installOne, saveFile };
})();
