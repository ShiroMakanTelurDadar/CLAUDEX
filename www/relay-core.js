ief ----------
  const DOC_FORM_DEFAULT = {
    judul: '', refN: 10, refRule: '',
    mode: 'lampiran',   // lampiran = parafrase/ubah judul lampiran | laporan = laporan baru | makalah = makalah baru (pilih salah satu)
    onlyAttach: true,   // turunan dari mode (dipertahankan untuk proyek lama)
    identitasOn: true, identitas: '',
    lb: true, tujuan: true, prinsip: true, tinjauan: true,
    metodeRef: false, metodeOwn: true, metodeText: '',
    pembahasan: true, kesimpulan: true, saran: true, pustaka: true,
    // Makalah (susunan mengikuti contoh Makalah TSIL): sampul, kata pengantar, daftar isi, BAB I-III, daftar pustaka
    mkSampul: true, mkIdentitas: '', mkKp: true, mkDi: true,
    mkLb: true, mkRumusan: true, mkTujuan: true,
    mkPembahasan: true, mkSub: '',
    mkRekom: true, mkKesimpulan: true, mkPustaka: true,
    fSampul: 16, fIdent: 14, fBab: 14, fIsi: 12, font: '', margin: '4.4.3.3', tambahan: '',
  };
  const DOC_MODES = ['lampiran', 'laporan', 'makalah'];
  const DOC_NUM = ['refN', 'fSampul', 'fIdent', 'fBab', 'fIsi'];
  const DOC_BOOL = ['mkSampul', 'mkKp', 'mkDi', 'mkLb', 'mkRumusan', 'mkTujuan', 'mkPembahasan', 'mkRekom', 'mkKesimpulan', 'mkPustaka', 'identitasOn', 'lb', 'tujuan', 'prinsip', 'tinjauan', 'metodeRef', 'metodeOwn', 'pembahasan', 'kesimpulan', 'saran', 'pustaka'];
  function normDocForm(f) {
    const o = Object.assign({}, DOC_FORM_DEFAULT, f || {});
    // Proyek lama hanya punya onlyAttach (true = lampiran, false = laporan baru). Mode lain selalu salah satu dari tiga.
    if (!(f && DOC_MODES.includes(f.mode))) o.mode = (f && f.onlyAttach === false) ? 'laporan' : 'lampiran';
    o.onlyAttach = o.mode === 'lampiran';
    for (const k of DOC_NUM) o[k] = Math.max(1, Math.min(200, Math.floor(Number(o[k])) || DOC_FORM_DEFAULT[k]));
    for (const k of DOC_BOOL) o[k] = !!o[k];
    if (o.metodeRef && o.metodeOwn) o.metodeRef = false;   // BAB III: hanya satu (sesuaikan dengan referensi ATAU milikku)
    for (const k of ['judul', 'refRule', 'identitas', 'mkIdentitas', 'mkSub', 'metodeText', 'font', 'margin', 'tambahan']) o[k] = String(o[k] == null ? '' : o[k]).slice(0, 4000);
    return o;
  }
  // "4.4.3.3" = kiri.atas.kanan.bawah dalam cm (urutan sama dengan margin_cm di format-default.json skill). Desimal pakai koma: "3,5.4.3.3".
  function parseMargin(s) {
    const m = String(s || '').trim().split(/[.\s/x;-]+/).filter(Boolean).map((x) => Number(x.replace(',', '.')));
    if (m.length !== 4 || m.some((x) => !isFinite(x) || x < 0 || x > 10)) return null;
    return { kiri: m[0], atas: m[1], kanan: m[2], bawah: m[3] };
  }
  // Brief ringkas "kunci: nilai" yang dibaca skill laporan-akademik lewat scripts/baca_brief.py (default di skill: ref 10, ukuran 16/14/14/12, margin 4/4/3/3, font Times New Roman).
  // Hanya field yang berbeda dari default ditulis. Teks setelah baris kosong = catatan bebas pemilik proyek.
  const flat = (t) => String(t || '').trim().replace(/\s*\n\s*/g, ' ; ');
  function buildDocBrief(form) {
    const f = normDocForm(form);
    const D = DOC_FORM_DEFAULT;
    const L = ['#brief-laporan', 'v: 1', `judul: ${flat(f.judul) || '[judul belum diisi]'}`];
    L.push(`mode: ${f.mode === 'makalah' ? 'makalah' : f.mode === 'laporan' ? 'baru' : 'lampiran'}`);
    if (f.refN !== D.refN) L.push(`ref: ${f.refN}`);
    if (f.refRule.trim()) L.push(`ref_aturan: ${flat(f.refRule)}`);
    const bagian = [];
    if (f.mode === 'makalah') {
      // Kode bagian makalah: kp, di, lb, rumusan, tujuan, pembahasan, rekomendasi, kesimpulan, pustaka (urutan = urutan contoh makalah)
      L.push(`sampul: ${f.mkSampul ? 'ya' : 'tidak'}`);
      if (f.mkSampul && f.mkIdentitas.trim()) L.push(`identitas: ${flat(f.mkIdentitas)}`);
      for (const [on, k] of [[f.mkKp, 'kp'], [f.mkDi, 'di'], [f.mkLb, 'lb'], [f.mkRumusan, 'rumusan'], [f.mkTujuan, 'tujuan'], [f.mkPembahasan, 'pembahasan'], [f.mkRekom, 'rekomendasi'], [f.mkKesimpulan, 'kesimpulan'], [f.mkPustaka, 'pustaka']]) if (on) bagian.push(k);
      L.push(`bagian: ${bagian.join(',') || '-'}`);
      if (f.mkPembahasan && f.mkSub.trim()) L.push(`subbab: ${flat(f.mkSub)}`);
    } else {
      L.push(`sampul: ${f.identitasOn ? 'ya' : 'tidak'}`);
      if (f.identitasOn && f.identitas.trim()) L.push(`identitas: ${flat(f.identitas)}`);
      for (const [on, k] of [[f.lb, 'lb'], [f.tujuan, 'tujuan'], [f.prinsip, 'prinsip'], [f.tinjauan, 'tinjauan'], [f.metodeRef || f.metodeOwn, 'metode'], [f.pembahasan, 'pembahasan'], [f.kesimpulan, 'kesimpulan'], [f.saran, 'saran'], [f.pustaka, 'pustaka']]) if (on) bagian.push(k);
      L.push(`bagian: ${bagian.join(',') || '-'}`);
      if (f.metodeRef) L.push('metode: referensi');
      if (f.metodeOwn && f.metodeText.trim()) L.push(`metode_teks: ${flat(f.metodeText)}`);
    }
    const uk = [f.fSampul, f.fIdent, f.fBab, f.fIsi];
    if (uk.join('/') !== [D.fSampul, D.fIdent, D.fBab, D.fIsi].join('/')) L.push(`ukuran: ${uk.join('/')}`);
    if (f.font.trim()) L.push(`font: ${flat(f.font)}`);
    const m = parseMargin(f.margin);
    const mg = m ? [m.kiri, m.atas, m.kanan, m.bawah].join('/') : '';
    if (mg && mg !== '4/4/3/3') L.push(`margin: ${mg}`);
    else if (!m && f.margin.trim()) L.push(`margin: ${flat(f.margin)}`);
    if (f.tambahan.trim()) L.push(`tambahan: ${flat(f.tambahan)}`);
    return L.join('\n');
  }

  // ---------- Pasang skill ke akun ----------
  // "shirovideo-v2.4.skill" -> "shirovideo" (nama skill = nama file tanpa akhiran versi dan ekstensi)
  function skillNameFromFile(name) {
    const n = String(name || '').split('/').pop().replace(/\.(skill|zip|md)$/i, '').replace(/[-_ ]?v?\d+(\.\d+)*$/i, '');
    return n.toLowerCase();
  }
  // "laporan-akademik-v2.2.zip" -> "2.2" ('' kalau nama file tidak memuat versi)
  function skillVersionFromFile(name) {
    const n = String(name || '').split('/').pop().replace(/\.(skill|zip|md)$/i, '');
    const m = /[-_ ]?v?(\d+(?:\.\d+)*)$/i.exec(n);
    return m ? m[1] : '';
  }
  // Bandingkan versi "2.10" vs "2.9": 1 kalau a lebih tinggi, -1 kalau lebih rendah, 0 sama. null kalau salah satu kosong.
  function cmpVersion(a, b) {
    if (!a || !b) return null;
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  // Hasil G.bait mode "skill" -> { kind: ok|has|loggedout|busy|fail, label, detail, retryUrl }
  // retryUrl = tombol unggah tidak ditemukan di halaman ini, coba alamat Skills yang lain.
  function skillVerdict(res) {
    const r = res || {};
    if (r.error === 'busy') return { kind: 'busy', label: 'sesi tersembunyi sibuk', detail: '', retryUrl: false };
    if (r.error) return { kind: 'fail', label: 'gagal', detail: String(r.error).slice(0, 120), retryUrl: false };
    const st = r.state || 'fail';
    const tx = String(r.text || '');
    if (st === 'skill-ok') return { kind: 'ok', label: 'terpasang', detail: tx.slice(0, 100), retryUrl: false };
    if (st === 'skill-has') return { kind: 'has', label: 'sudah ada', detail: '', retryUrl: false };
    if (st === 'loggedout') return { kind: 'loggedout', label: 'belum login', detail: '', retryUrl: false };
    return { kind: 'fail', label: 'gagal', detail: tx.replace(/^why:/, '').slice(0, 140), retryUrl: /why:skill-no-upload/.test(tx) };
  }

  const api = {
    TYPES, typeInfo, attachRe, attachLimit, isAttach, DOC_FORM_DEFAULT, normDocForm, parseMargin, buildDocBrief,
    skillNameFromFile, skillVersionFromFile, cmpVersion, skillVerdict, SHIRO_MAX_ATTACH, SHIRO_MAX_SESSIONS, SHIRO_RESUME_MSG, classifyOutput, pickOutputs, parseHandoff, shiroStartPrompt, shiroResumePrompt, shiroProgressText, shiroHint,
    timerTick, timerView, fmtDur, timeLines,
    safePath, safeName, extractBlocks, extractFiles, extractState, parsePlan, applySplit, buildPlanPrompt, buildSplitPrompt, buildStepPrompt,
    buildProgress, pickAccount, measure, budgetHint, shouldStopStage, stageName, clampSteps, MODEL_RULES, MAX_STEPS, MAX_ATTACH,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RelayCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
