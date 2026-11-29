// Pasang satu file .skill ke semua akun Claude yang terdaftar dan sudah login di aplikasi.
// Tiap akun dibuka di sesi tersembunyi (mode "skill" di GeckoBrowser.bait), halaman Skills claude.ai dibuka, file diunggah lewat
// tombol halamannya, lalu hasilnya dibaca dari teks halaman. Tidak ada API resmi, jadi hasilnya dilaporkan per akun dan bisa diulang.
(function () {
  'use strict';
  const RC = window.RelayCore;
  const R = () => window.Relay;
  const g = () => (typeof P !== 'undefined' && P.GeckoBrowser) || null;
  const SKILL_DIR = '_skill';
  // Halaman Skills: alamat baru dulu, lalu halaman pengaturan lama. Berpindah alamat hanya kalau tombol unggah tidak ditemukan.
  const SKILL_URLS = ['https://claude.ai/customize/skills', 'https://claude.ai/settings/capabilities'];
  const TIMEOUT = 150000;
  let busy = false, cancelReq = false;

  const ready = () => { const G = g(); return !!(typeof native !== 'undefined' && native && G && G.bait && G.projWrite && R() && R().ready()); };

  // Simpan file dari pemilih file ke Projects/_skill/<nama> per potongan (384 KB, kelipatan 3 supaya base64 tidak berpadding)
  async function saveFile(f) {
    const safe = RC.safeName ? RC.safeName(f.name) : f.name.replace(/[^\w.-]/g, '_');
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
    const outEl = el('pre', { class: 'rlog', text: 'Pilih file .skill, pilih akun, lalu Pasang. Akun diproses satu per satu di belakang layar.' });
    const nameEl = el('div', { class: 'hint2', text: '' });
    let chosen = null;
    const fileIn = el('input', { type: 'file', accept: '.skill,.zip,application/zip', hidden: true, onchange: async (e) => {
      const f = (e.target.files || [])[0]; e.target.value = '';
      if (!f) return;
      if (f.size > 30 * 1024 * 1024) { toast('File lebih dari 30 MB, batas unggah claude.ai.', 5000); return; }
      nameEl.textContent = 'Menyimpan ' + f.name + '...';
      try { chosen = await saveFile(f); nameEl.textContent = `${chosen.name} · ${(chosen.size / 1048576).toFixed(1)} MB · nama skill: ${RC.skillNameFromFile(chosen.name) || '?'}`; }
      catch (err) { chosen = null; nameEl.textContent = 'Gagal menyimpan: ' + ((err && err.message) || err); }
    } });
    let pool = accounts.filter((a) => !(a.check && a.check.state === 'loggedout')).map((a) => a.id);
    const poolEl = el('div', { class: 'rpool' });
    const paint = () => poolEl.replaceChildren(...accounts.map((a) => {
      const on = pool.includes(a.id);
      const out = a.check && a.check.state === 'loggedout';
      return el('button', { type: 'button', class: `rchip ${on ? 'on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => { pool = on ? pool.filter((x) => x !== a.id) : pool.concat(a.id); paint(); } },
        el('span', { class: 'rnum', text: on ? '✓' : '' }), el('span', { class: 'rnm', text: shortName(a.name) + (out ? ' (belum login)' : '') }));
    }));
    paint();
    const forceCb = el('input', { type: 'checkbox' }); forceCb.checked = true;
    const startB = el('button', { type: 'button', class: 'btn sm rb', text: 'Pasang' });
    const m = R().modal(
      el('b', { text: '🧩 Pasang skill ke akun' }),
      el('button', { type: 'button', class: 'btn-g rb', text: 'Pilih file .skill', onclick: () => fileIn.click() }), fileIn, nameEl,
      el('div', { class: 'hint2', text: 'Akun yang dipakai (belum login dilewati):' }), poolEl,
      el('label', { class: 'hint2' }, forceCb, ' Coba timpa kalau skill sudah ada (untuk naik versi)'),
      el('div', { class: 'hint2', text: 'Skill butuh Code execution menyala di tiap akun. Itu tidak diubah aplikasi.' }),
      outEl,
      el('div', { class: 'rbtns' },
        el('button', { type: 'button', class: 'btn-g rb', text: 'Tutup', onclick: () => { cancelReq = true; try { const G = g(); G && G.cancelCheck && G.cancelCheck(); } catch (_) {} m.remove(); } }),
        startB,
      ),
    );
    startB.onclick = async () => {
      if (busy) { cancelReq = true; startB.textContent = 'Membatalkan...'; try { const G = g(); G && G.cancelCheck && G.cancelCheck(); } catch (_) {} return; }
      if (!chosen) { toast('Pilih file .skill dulu.'); return; }
      const list = accounts.filter((a) => pool.includes(a.id));
      if (!list.length) { toast('Pilih minimal satu akun.'); return; }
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
          if (!r.ok && r.cards) lines.push('   ' + String(r.cards).slice(0, 260));
          show();
          if (r.kind === 'busy') { lines.push('Sesi tersembunyi sedang dipakai. Berhenti.'); break; }
        }
        const okN = lines.filter((l) => /: (terpasang|sudah ada)/.test(l)).length;
        lines.push('', `Selesai: ${okN}/${list.length} akun tercatat terpasang. Akun gagal: buka Pengaturan > Skills di akun itu dan pasang manual, atau coba lagi.`);
        show();
      } finally { busy = false; checking = false; startB.textContent = 'Pasang'; }
    };
  }

  function mount() {
    const row = document.querySelector('.rdrawer .rbtns');
    if (!row) return false;
    if (document.getElementById('skillPushBtn')) return true;
    row.append(el('button', { id: 'skillPushBtn', type: 'button', class: 'btn-g rb', text: '🧩 Pasang skill', onclick: open }));
    return true;
  }
  let n = 0;
  const t = setInterval(() => { if (mount() || ++n > 60) clearInterval(t); }, 500);
  window.SkillPush = { open, installOne, saveFile };
})();
