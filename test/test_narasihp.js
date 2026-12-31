const assert = require('assert');
global.window = {};
require('../www/vendor/lamejs.js');
if (!window.lamejs) window.lamejs = global.lamejs || eval(require('fs').readFileSync(__dirname + '/../www/vendor/lamejs.js', 'utf8') + ';lamejs');
require('../www/narasihp.js');
const N = window.NarasiHP, SR = 44100;

const parts = N.makeParts('@anby: Halo semua. Ini tes.\n@billy: Siap!\n@anby: Sampai jumpa.\n@billy: Dah.');
assert.deepStrictEqual(parts.map((p) => p.name), ['anby_1', 'billy_1']);
assert.strictEqual(parts[0].text, 'Halo semua. Ini tes. [long pause] Sampai jumpa.');
assert.deepStrictEqual(parts[0].segs.map((x) => x.turn), [0, 2]);
const long = N.makeParts('@a: ' + 'Kalimat panjang sekali. '.repeat(40) + '\n@b: Ya.\n@a: Akhir.');
assert(long.length > 2 && long.every((p) => p.text.length <= 500));
assert.strictEqual(long.filter((p) => p.who === 'a').flatMap((p) => p.segs).filter((x) => x.turn === 2).length, 1);
assert.strictEqual(N.matchName('billy_01 (1).mp3', parts), 1);
assert.strictEqual(N.matchName('acak.mp3', parts), -1);

// potongan: jeda pendek (dalam kalimat) diabaikan, jeda panjang dipilih
const beep = (s) => Float32Array.from({ length: SR * s }, (_, i) => 0.5 * Math.sin(i / 10));
const two = new Float32Array(SR * 5.2);
two.set(beep(1), 0); two.set(beep(1), SR * 1.2); two.set(beep(2), SR * 3.2);
const found = N.findCuts(two, [{ text: 'a'.repeat(20) }, { text: 'b'.repeat(20) }]);
assert(Math.abs(found.cuts[0].at / SR - 2.7) < 0.05 && !found.cuts[0].unsure, String(found.cuts[0].at / SR));
assert(N.findCuts(beep(2), [{ text: 'a' }, { text: 'b' }]).cuts[0].unsure);
const sl = N.slicesOf(parts, [two, beep(1)], [found, N.findCuts(beep(1), parts[1].segs)]);
assert.deepStrictEqual(sl.map((x) => x.turn), [0, 1, 2, 3]);

// nada - hening 1 detik - nada
const tone = (s) => Float32Array.from({ length: SR * s }, (_, i) => 0.5 * Math.sin(i / 10));
const clip = new Float32Array(SR * 3); clip.set(tone(1), 0); clip.set(tone(1), SR * 2);
const built = N.assemble([clip, tone(1)], 0);
assert(Math.abs(built.audio.length / SR - 4.6) < 0.1);
assert(N.assemble([clip, tone(1)], 4).audio.length / SR <= 4);
const srt = N.makeSrt([{ text: 'Satu dua tiga. Empat lima enam.' }, { text: 'Tujuh. [pause]' }], built, 5);
assert(/1\n00:00:00,000 --> 00:00:0[01],\d{3}\nSatu dua tiga\./.test(srt), srt);
assert(/2\n00:00:0(1|2),\d{3} --> 00:00:03,0\d\d\nEmpat lima enam\./.test(srt), srt);
assert(!srt.includes('pause'));

N.encodeMp3(built.audio).then((chunks) => {
  const size = chunks.reduce((n, c) => n + c.length, 0);
  assert(size > 90000 && (chunks[0][0] & 0xff) === 0xff, 'mp3 ' + size);
  console.log('test_narasihp OK');
});
