// Pembuat narasi di dalam aplikasi (pengganti narasi_tool untuk HP).
// Sama seperti narasi.py: semua dialog satu karakter digabung per file (maks 500 karakter), lalu dipotong lagi per giliran.
// Bedanya: tanpa Whisper. Giliran dipisah [long pause] di teks, titik potong dicari di jeda suara (bisa digeser manual).
// Waktu subtitle DIPERKIRAKAN dari panjang teks dan jeda suara.
(function () {
  const LIMIT = 500, SR = 44100;
  const TAG_END = /\[(?:short |long )?pause\]$/i;

  function parseTurns(text) {
    const turns = [];
    for (let line of String(text || '').replace(/^\uFEFF/, '').split('\n')) {
      line = line.trim();
      if (!line) continue;
      const m = /^@([\w-]+)\s*:\s*(.*)$/.exec(line);
      const who = m ? m[1].toLowerCase() : turns.length ? turns[turns.length - 1][0] : 'narator';
      const t = m ? m[2] : line;
      const last = turns[turns.length - 1];
      if (last && last[0] === who) last[1] = (last[1] + ' ' + t).trim();
      else turns.push([who, t]);
    }
    return turns.filter((x) => x[1]);
  }

  const SEP = ' [long pause] ';
  const sentencesOf = (text) => {
    const out = [];
    for (let u of text.replace(/\s+/g, ' ').trim().split(/(?:(?<=[.!?\]])|(?<=[.!?]["'”’]))\s+(?!\[)/)) {
      while (u.length > LIMIT - 8) {
        let cut = u.slice(0, LIMIT - 7).lastIndexOf(' ');
        if (cut <= 0) cut = LIMIT - 8;
        out.push(u.slice(0, cut));
        u = u.slice(cut).trim();
      }
      if (u) out.push(u);
    }
    return out;
  };

  // Satu file = gabungan giliran satu karakter. segs = potongan giliran di dalam file itu, urut.
  function makeParts(text) {
    const turns = parseTurns(text), parts = [];
    for (const who of new Set(turns.map((t) => t[0]))) {
      let cur = null, n = 0;
      turns.forEach(([w, t], turn) => {
        if (w !== who) return;
        for (const u of sentencesOf(t)) {
          let last = cur && cur.segs[cur.segs.length - 1];
          const glue = last ? (last.turn === turn ? ' ' : SEP) : '';
          if (cur && cur.text.length + glue.length + u.length > LIMIT - 8) { cur = null; last = null; }
          if (!cur) { n++; cur = { who, name: `${who}_${n}`, text: '', segs: [] }; parts.push(cur); }
          if (last && last.turn === turn) { last.text += ' ' + u; cur.text += ' ' + u; }
          else { cur.text += (last ? SEP : '') + u; cur.segs.push({ turn, text: u }); }
        }
      });
      const mine = parts.filter((p) => p.who === who);
      mine.forEach((p, i) => { if (i < mine.length - 1 && !TAG_END.test(p.text)) p.text += ' [pause]'; });
    }
    return parts;
  }

  // Daftar [mulai, akhir] bagian hening (dalam sampel)
  function silences(a, min) {
    const h = Math.floor(SR / 100), n = Math.floor(a.length / h);
    let peak = 0;
    for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > peak) peak = v; }
    const limit = Math.max(0.004, peak * 0.015), out = [];
    let start = -1;
    for (let i = 0; i <= n; i++) {
      let quiet = false;
      if (i < n) { let s = 0; for (let k = i * h; k < (i + 1) * h; k++) s += a[k] * a[k]; quiet = Math.sqrt(s / h) < limit; }
      if (quiet) { if (start < 0) start = i; } else if (start >= 0) {
        if ((i - start) * h >= min * SR) out.push([start * h, i * h]);
        start = -1;
      }
    }
    return out;
  }

  const spoken = (t) => t.replace(/\[[^\]]*\]/g, '').trim().length || 1;

  // Titik potong antar giliran di dalam satu file: pilih jeda yang panjang dan dekat posisi perkiraan (dari jumlah huruf)
  function findCuts(audio, segs) {
    const gaps = silences(audio, 0.12).filter(([m, n]) => m > 0 && n < audio.length - SR / 50);
    const total = segs.reduce((n, x) => n + spoken(x.text), 0);
    const want = [];
    let done = 0;
    for (let i = 0; i < segs.length - 1; i++) { done += spoken(segs[i].text); want.push((audio.length * done) / total); }
    const k = want.length, mid = gaps.map((g) => (g[0] + g[1]) >> 1);
    let pick = null;
    if (k && gaps.length >= k) {
      const cost = (i, j) => Math.abs(mid[j] - want[i]) / SR - (Math.min(gaps[j][1] - gaps[j][0], 1.5 * SR) / SR) * 8;
      let prev = gaps.map((_, j) => ({ c: cost(0, j), path: [j] }));
      for (let i = 1; i < k; i++) {
        let best = null;
        prev = gaps.map((_, j) => {
          const before = j ? prev[j - 1] : null;
          if (before && (!best || before.c < best.c)) best = before;
          return best ? { c: best.c + cost(i, j), path: best.path.concat(j) } : { c: Infinity, path: [] };
        });
      }
      pick = prev.reduce((a, b) => (b.c < a.c ? b : a)).path;
    }
    const cuts = want.map((w, i) => {
      if (!pick) return { at: Math.round(w), gap: -1, unsure: true };
      const [m, n] = gaps[pick[i]];
      return { at: mid[pick[i]], gap: pick[i], unsure: n - m < 0.45 * SR };
    });
    return { cuts, mids: mid };
  }

  // Potongan per giliran, urut sesuai dialog
  function slicesOf(parts, audios, found) {
    const out = [];
    parts.forEach((p, i) => {
      const at = [0, ...found[i].cuts.map((c) => c.at), audios[i].length];
      p.segs.forEach((seg, k) => out.push({ turn: seg.turn, text: seg.text, audio: audios[i].subarray(at[k], at[k + 1]) }));
    });
    return out.sort((a, b) => a.turn - b.turn);
  }

  const join = (list) => {
    const out = new Float32Array(list.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of list) { out.set(x, at); at += x.length; }
    return out;
  };

  // Buang hening di ujung, batasi jeda di dalam (maks detik)
  function tidy(a, max) {
    const keepParts = [];
    let last = 0;
    for (const [m, n] of silences(a, 0.08)) {
      const edge = m === 0 || n >= a.length - SR / 50;
      const keep = Math.floor((edge ? 0.08 : max) * SR);
      if (n - m > keep) { keepParts.push(a.subarray(last, m + (keep >> 1)), a.subarray(n - (keep >> 1), n)); last = n; }
    }
    keepParts.push(a.subarray(last));
    return join(keepParts);
  }

  // Sambung semua suara; jeda dirapatkan bertahap sampai muat di maxSec (0 = biarkan)
  function assemble(clips, maxSec) {
    let res;
    for (const max of [9, 0.8, 0.6, 0.45, 0.35, 0.3, 0.25]) {
      const gap = new Float32Array(Math.floor(Math.min(max, 0.3) * SR));
      const all = [], spans = [];
      let at = 0;
      for (const c of clips) {
        const t = tidy(c, max);
        spans.push([at, at + t.length]);
        all.push(t, gap);
        at += t.length + gap.length;
      }
      res = { audio: join(all), spans, max };
      if (!maxSec || res.audio.length / SR <= maxSec) break;
    }
    return res;
  }

  // Entri subtitle untuk satu bagian. from/to dalam detik, quiet = jeda di dalam bagian itu (detik absolut)
  function cuesFor(text, from, to, quiet, perEntry) {
    const sentences = text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
      .split(/(?<=[.!?]["'”’]?)\s+/).filter(Boolean);
    if (!sentences.length) return [];
    const total = sentences.reduce((n, s) => n + s.length, 0);
    const cues = [];
    let start = from, done = 0;
    sentences.forEach((s, i) => {
      done += s.length;
      let end = to, nextStart = to;
      if (i < sentences.length - 1) {
        const guess = from + ((to - from) * done) / total;
        const near = quiet.filter((q) => q[0] > start && Math.abs((q[0] + q[1]) / 2 - guess) < 1.2)
          .sort((x, y) => Math.abs((x[0] + x[1]) / 2 - guess) - Math.abs((y[0] + y[1]) / 2 - guess))[0];
        end = near ? near[0] : Math.max(start, guess);
        nextStart = near ? near[1] : end;
      }
      const words = s.split(' ');
      let t = start;
      for (let k = 0; k < words.length; k += perEntry) {
        const chunk = words.slice(k, k + perEntry).join(' ');
        const e = k + perEntry >= words.length ? end : Math.min(end, t + ((end - start) * (chunk.length + 1)) / (s.length + 1));
        cues.push([t, e, chunk]);
        t = e;
      }
      start = nextStart;
    });
    return cues;
  }

  function stamp(sec) {
    const ms = Math.round(sec * 1000), p = (n, w) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000), 2)}:${p(Math.floor(ms / 60000) % 60, 2)}:${p(Math.floor(ms / 1000) % 60, 2)},${p(ms % 1000, 3)}`;
  }

  function makeSrt(parts, built, perEntry) {
    const cues = [];
    parts.forEach((p, i) => {
      const [s0, s1] = built.spans[i];
      const clip = built.audio.subarray(s0, s1);
      const quiet = silences(clip, 0.12).map(([m, n]) => [(s0 + m) / SR, (s0 + n) / SR]);
      cues.push(...cuesFor(p.text, s0 / SR, s1 / SR, quiet, perEntry));
    });
    return cues.map(([a, b, t], i) => `${i + 1}\n${stamp(a)} --> ${stamp(Math.max(b, a + 0.05))}\n${t}\n`).join('\n');
  }

  async function encodeMp3(audio, onProgress) {
    const enc = new window.lamejs.Mp3Encoder(1, SR, 192);
    const pcm = new Int16Array(audio.length);
    for (let i = 0; i < audio.length; i++) pcm[i] = Math.max(-1, Math.min(1, audio[i])) * 32767;
    const out = [], step = 1152 * 200;
    for (let i = 0; i < pcm.length; i += step) {
      out.push(enc.encodeBuffer(pcm.subarray(i, i + step)));
      if (onProgress) onProgress(Math.min(99, Math.round((i * 100) / pcm.length)));
      await new Promise((r) => setTimeout(r, 0));   // beri napas UI
    }
    out.push(enc.flush());
    return out;
  }

  // "anby_1.mp3" -> cocok dengan bagian anby_1 (juga "anby 1", "anby-01 (1)")
  function matchName(file, parts) {
    const base = file.toLowerCase().replace(/(\.(mp3|wav|m4a|mp4|aac|ogg|opus|flac|txt))+$/, '').replace(/\s*\(\d+\)$/, '').trim();
    return parts.findIndex((p) => {
      const n = p.name.slice(p.who.length + 1);
      return new RegExp(`^${p.who}[ _.()-]*0*${n}\\)?$`).test(base);
    });
  }

  async function decode(file) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const buf = await new Ctx(1, 1, SR).decodeAudioData(await file.arrayBuffer());   // sekaligus diubah ke 44,1 kHz
    const out = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
    }
    return out;
  }

  // ctx = { narr, onDone([mp3File, srtFile]) }
  function open(ctx) {
    let parts = makeParts(ctx.narr);
    let picked = [];          // File per bagian
    let slot = -1;
    let busy = false;
    let cache = null;         // { audios, found } setelah suara dibaca
    let player = null;
    const cutsBox = el('div', {});
    const reset = () => { cache = null; cutsBox.replaceChildren(); };
    const area = el('textarea', { class: 'nedit', placeholder: '@narator: teks narasi...' });
    area.value = ctx.narr || '';
    area.style.minHeight = '14vh';
    const list = el('div', {});
    const msg = el('div', { class: 'hint2' });
    const one = el('input', { type: 'file', hidden: true, accept: 'audio/*' });
    const many = el('input', { type: 'file', hidden: true, multiple: true, accept: 'audio/*' });
    const maxIn = el('input', { type: 'number', class: 'afld', value: '149', min: '0' });
    const wordIn = el('input', { type: 'number', class: 'afld', value: '5', min: '1' });
    const copy = async (t) => {
      try {
        const C = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Clipboard;
        if (C) await C.write({ string: t }); else await navigator.clipboard.writeText(t);
        toast('Teks disalin.');
      } catch (_) { toast('Gagal menyalin.'); }
    };
    const paint = () => list.replaceChildren(...parts.map((p, i) => el('div', { class: 'avnarr' },
      el('span', { class: 'avnn', text: `${picked[i] ? '✓' : '•'} ${p.name} (${p.text.length})${picked[i] ? ' · ' + picked[i].name : ''}` }),
      el('button', { type: 'button', class: 'avdl', text: 'Salin', onclick: () => copy(p.text) }),
      el('button', { type: 'button', class: 'avdl', text: 'Suara', onclick: () => { if (!busy) { slot = i; one.click(); } } }))));
    area.addEventListener('change', () => { parts = makeParts(area.value); picked = []; reset(); paint(); });
    one.addEventListener('change', () => { const f = one.files[0]; one.value = ''; if (f && slot >= 0) { picked[slot] = f; reset(); paint(); } });
    many.addEventListener('change', () => {
      const files = Array.from(many.files || []);
      many.value = '';
      let miss = 0;
      for (const f of files) { const i = matchName(f.name, parts); if (i >= 0) picked[i] = f; else miss++; }
      reset();
      paint();
      if (miss) toast(`${miss} file namanya tidak cocok. Pilih lewat tombol Suara di barisnya.`, 5000);
    });
    const goB = el('button', { type: 'button', class: 'btn sm rb', text: 'Buat mp3 + srt' });
    const m = window.Relay.modal(
      el('b', { class: 'stitle', text: '🎙 Buat narasi' }),
      el('div', { class: 'hint2', text: '1. Salin teks tiap bagian, buat suaranya di Fish Audio, unduh. Jangan hapus [long pause].\n2. Pilih suaranya (tombol Suara, atau sekaligus kalau nama file = nama bagian).\n3. Ketuk Cek potongan, dengarkan, geser kalau salah.\n4. Ketuk Buat mp3 + srt.' }),
      area, list, one, many,
      el('button', { type: 'button', class: 'btn-g rb', text: 'Pilih banyak file sekaligus', onclick: () => { if (!busy) many.click(); } }),
      el('div', { class: 'slabel', text: 'Durasi maksimal (detik, 0 = bebas)' }), maxIn,
      el('div', { class: 'slabel', text: 'Kata per baris subtitle' }), wordIn,
      msg, cutsBox,
      el('div', { class: 'rbtns' },
        el('button', { type: 'button', class: 'btn-g rb', text: 'Tutup', onclick: () => { stop(); m.remove(); } }),
        el('button', { type: 'button', class: 'btn-g rb', text: 'Cek potongan', onclick: () => run(false) }),
        goB));
    paint();
    function stop() { if (player) { try { player.close(); } catch (_) {} player = null; } }
    function play(audio) {
      stop();
      player = new (window.AudioContext || window.webkitAudioContext)();
      const buf = player.createBuffer(1, Math.max(1, audio.length), SR);
      buf.getChannelData(0).set(audio);
      const src = player.createBufferSource();
      src.buffer = buf;
      src.connect(player.destination);
      src.start();
    }
    const short = (t) => (t.length > 40 ? t.slice(0, 40) + '…' : t);
    // Satu baris per titik potong: dengar giliran sesudahnya, geser ke jeda sebelum / sesudahnya
    function paintCuts() {
      const rows = [];
      cache.found.forEach((f, i) => f.cuts.forEach((c, k) => {
        const end = () => (k + 1 < f.cuts.length ? f.cuts[k + 1].at : cache.audios[i].length);
        const move = (d) => {
          const j = c.gap < 0 ? f.mids.findIndex((x) => x > c.at) - (d > 0 ? 1 : 0) + d : c.gap + d;
          const lo = k ? f.cuts[k - 1].at : 0;
          if (j < 0 || j >= f.mids.length || f.mids[j] <= lo || f.mids[j] >= end()) { toast('Tidak ada jeda lain ke arah itu.'); return; }
          c.gap = j; c.at = f.mids[j]; c.unsure = false;
          paintCuts();
          play(cache.audios[i].subarray(c.at, end()));
        };
        rows.push(el('div', { class: 'avnarr' },
          el('span', { class: 'avnn', text: `${c.unsure ? '⚠' : '✓'} ${parts[i].name} mulai: "${short(parts[i].segs[k + 1].text)}"` }),
          el('button', { type: 'button', class: 'avdl', text: '▶', onclick: () => play(cache.audios[i].subarray(c.at, end())) }),
          el('button', { type: 'button', class: 'avdl', text: '◀ jeda', onclick: () => move(-1) }),
          el('button', { type: 'button', class: 'avdl', text: 'jeda ▶', onclick: () => move(1) })));
      }));
      cutsBox.replaceChildren(...rows);
    }
    async function analyze() {
      if (cache) return true;
      if (!parts.length) { toast('Teks narasi kosong.'); return false; }
      const lack = parts.filter((_, i) => !picked[i]).map((p) => p.name);
      if (lack.length) { toast('Belum ada suara: ' + lack.join(', '), 6000); return false; }
      const audios = [];
      for (let i = 0; i < parts.length; i++) { msg.textContent = `Membaca suara ${i + 1}/${parts.length}...`; audios.push(await decode(picked[i])); }
      cache = { audios, found: parts.map((p, i) => findCuts(audios[i], p.segs)) };
      paintCuts();
      return true;
    }
    async function run(make) {
      if (busy) return;
      busy = true;
      try {
        const fresh = !cache;
        if (await analyze()) {
          const unsure = cache.found.reduce((n, f) => n + f.cuts.filter((c) => c.unsure).length, 0);
          if (!make || (fresh && unsure)) {
            msg.textContent = unsure ? `${unsure} potongan bertanda ⚠. Dengarkan dulu, lalu ketuk Buat mp3 + srt.` : 'Potongan siap. Dengarkan kalau mau, lalu ketuk Buat mp3 + srt.';
          } else {
            stop();
            msg.textContent = 'Menyambung...';
            const slices = slicesOf(parts, cache.audios, cache.found);
            const max = Math.max(0, Number(maxIn.value) || 0);
            const built = assemble(slices.map((x) => x.audio), max);
            const srt = makeSrt(slices, built, Math.max(1, Math.round(Number(wordIn.value)) || 5));
            const mp3 = await encodeMp3(built.audio, (p) => { msg.textContent = `Membuat mp3 ${p}%`; });
            await ctx.onDone([new File(mp3, 'narration.mp3', { type: 'audio/mpeg' }), new File([srt], 'narration.srt', { type: 'text/plain' })]);
            const sec = built.audio.length / SR;
            msg.textContent = `Selesai: ${sec.toFixed(1)} detik, sudah masuk ke aset proyek.` + (max && sec > max ? ` Masih lebih dari ${max} detik.` : '');
          }
        }
      } catch (e) { msg.textContent = 'Gagal: ' + ((e && e.message) || e); }
      busy = false;
    }
    goB.onclick = () => run(true);
  }

  window.NarasiHP = { open, parseTurns, findCuts, slicesOf, makeParts, silences, assemble, cuesFor, makeSrt, encodeMp3, matchName };
})();
