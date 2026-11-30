// Template brief untuk proyek jenis "Doc" (skill laporan-akademik). Hanya tampilan: pilihan pengguna disimpan oleh chat.js
// (job.form di job.json, dan In/brief.md disusun ulang oleh RelayCore.buildDocBrief). Tampil di kolom chat selama rencana belum dibuat.
//   Judul, jumlah + ketentuan referensi, mode "hanya ubah bagian lampiran", daftar bagian (centang), ukuran font, font, margin, tambahan.
(function () {
  'use strict';
  const RC = window.RelayCore;
  let cache = { name: '', node: null, set: null };

  const SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24];
  const REFS = [3, 5, 8, 10, 12, 15, 20, 25, 30];

  // o = { disabled: () => bool, onChange: (form) => void }
  function make(form, o) {
    const f = RC.normDocForm(form);
    const dis = () => !!(o.disabled && o.disabled());
    const changed = () => { try { o.onChange(RC.normDocForm(f)); } catch (_) {} };
    const sync = [];   // fungsi yang menyetel ulang kolom dari f (dipakai set())

    const label = (t) => el('div', { class: 'dtl', text: t });
    const note = (t) => el('div', { class: 'dtnote', text: t });

    const text = (key, ph, extra) => {
      const i = el('input', Object.assign({ type: 'text', class: 'dti', placeholder: ph || '', autocomplete: 'off', value: f[key] }, extra || {}));
      i.addEventListener('input', () => { f[key] = i.value; changed(); });
      sync.push(() => { i.value = f[key]; });
      return i;
    };
    const area = (key, ph, rows) => {
      const a = el('textarea', { class: 'dti dta', rows: String(rows || 3), placeholder: ph || '', autocomplete: 'off' });
      a.value = f[key];
      a.addEventListener('input', () => { f[key] = a.value; changed(); });
      sync.push(() => { a.value = f[key]; });
      return a;
    };
    const select = (key, values) => {
      const vals = values.includes(f[key]) ? values : values.concat(f[key]).sort((a, b) => a - b);
      const s = el('select', { class: 'dti dts' }, ...vals.map((v) => el('option', { value: String(v), text: String(v) })));
      s.value = String(f[key]);
      s.addEventListener('change', () => { f[key] = Number(s.value); changed(); });
      sync.push(() => { s.value = String(f[key]); });
      return s;
    };
    // excl = kunci pilihan lain yang otomatis dimatikan saat ini dicentang (hanya satu yang boleh aktif)
    const check = (key, t, cls, excl) => {
      const c = el('input', { type: 'checkbox', class: 'dtc' });
      c.checked = !!f[key];
      c.addEventListener('change', () => {
        f[key] = c.checked;
        if (excl && c.checked) { f[excl] = false; sync.forEach((fn) => fn()); }
        changed();
      });
      sync.push(() => { c.checked = !!f[key]; });
      return el('label', { class: 'dtchk ' + (cls || '') }, c, el('span', { text: t }));
    };
    const bab = (t) => el('div', { class: 'dtbab', text: '• ' + t });
    const row = (t, sel) => el('div', { class: 'dtrow' }, el('span', { class: 'dtrl', text: t }), sel);

    const root = el('div', { class: 'dtpl' },
      label('Judul laporan/makalah/referat'),
      text('judul', 'Pemeriksaan / pengamatan...', { maxlength: '300' }),
      label('Jumlah dan ketentuan referensi'),
      el('div', { class: 'dtrefs' }, select('refN', REFS), text('refRule', 'Batas tahun, luar/dalam negeri...')),
      label('Bagian yang ingin diubah'),
      check('onlyAttach', 'Hanya ubah bagian yang ada pada lampiran'),
      el('div', { class: 'dtbox' },
        check('identitasOn', 'Nama/NIM/Kelas/Kelompok'),
        area('identitas', 'Isi identitas (kosong = [Nama] [NIM])', 2),
        bab('BAB I PENDAHULUAN'),
        check('lb', 'Latar belakang'), check('tujuan', 'Tujuan'), check('prinsip', 'Prinsip'),
        bab('BAB II TINJAUAN PUSTAKA'),
        check('tinjauan', 'Tinjauan pustaka'),
        bab('BAB III METODE KERJA'),
        check('metodeRef', 'Sesuaikan dengan refrensi', '', 'metodeOwn'),
        check('metodeOwn', 'Milikku', '', 'metodeRef'),
        area('metodeText', 'Tempel metode kerja milikmu di sini', 3),
        bab('BAB IV HASIL DAN PEMBAHASAN'),
        check('pembahasan', 'Pembahasan'),
        note('Hasil harus dikirim dilampirkan berupa angka atau kondisi sampel untuk bagian pembahasan, gambar dan keterangan harus di tambahkan manual'),
        bab('BAB V KESIMPULAN DAN SARAN'),
        check('kesimpulan', 'Kesimpulan'), check('saran', 'Saran'),
        check('pustaka', 'DAFTAR PUSTAKA', 'dtpus'),
        note('Daftar pustaka akan selalu menyesuaikan dengan refrensi'),
      ),
      label('Ukuran Font'),
      row('Judul dan Blok institusi & Tahun', select('fSampul', SIZES)),
      row('Identitas', select('fIdent', SIZES)),
      row('BAB', select('fBab', SIZES)),
      row('Sub-BAB dan Isi', select('fIsi', SIZES)),
      el('div', { class: 'dtrow' }, el('span', { class: 'dtrl', text: 'Font' }), text('font', 'Times New Roman')),
      el('div', { class: 'dtrow' }, el('span', { class: 'dtrl', text: 'Margin' }), text('margin', '4.4.3.3', { inputmode: 'text' })),
      note('Margin: kiri.atas.kanan.bawah (cm). Contoh 4.4.3.3'),
      label('Tambahan'),
      area('tambahan', 'Permintaan lain (opsional)', 4),
    );
    const lock = () => {
      const d = dis();
      root.classList.toggle('off', d);
      root.querySelectorAll('input, textarea, select').forEach((x) => { x.disabled = d; });
    };
    lock();
    return { root, lock, set: (nf) => { Object.assign(f, RC.normDocForm(nf)); sync.forEach((fn) => fn()); } };
  }

  // Kembalikan kolom template untuk proyek ini. Kolom yang sama dipakai ulang selama proyek sama, supaya ketikan tidak hilang saat kolom chat digambar ulang.
  function node(name, form, o) {
    if (!cache.node || cache.name !== name) {
      const m = make(form, o);
      cache = { name, node: m.root, set: m.set, lock: m.lock };
    } else if (cache.lock) cache.lock();
    return cache.node;
  }
  function reset() { cache = { name: '', node: null, set: null }; }

  window.DocTpl = { node, reset };
})();
