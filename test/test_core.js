const assert = require('assert');
const fs = require('fs');
const RC = require('../www/relay-core.js');
const h = RC.parseHandoff(fs.readFileSync(__dirname + '/lanjut.txt', 'utf8'));
assert(h.ok); assert.strictEqual(h.title, 'Cheetah vs Bike'); assert.strictEqual(h.route, 'B');
assert.strictEqual(h.done, 6); assert.strictEqual(h.total, 20); assert.strictEqual(h.skillVersion, '2.3');
assert(!h.finished); assert(/^naskah|^prompt|^sync/.test(h.next) || h.next.length > 3, h.next);
assert.strictEqual(h.rows.length, 20);
assert(/^Lanjutkan proyek dari checkpoint terlampir/.test(h.message), h.message);
assert(/jangan tanya ulang brief\.$/.test(h.message), h.message);
const f = RC.parseHandoff(fs.readFileSync(__dirname + '/lanjut_done.txt', 'utf8'));
assert(f.finished && f.done === 20);
const dl = [
  { name: 'CHECKPOINT_x.zip', size: 500, zip: true, path: 'a' }, { name: 'LANJUT_DI_AKUN_LAIN_x.txt', size: 900, zip: false, path: 'b' },
  { name: 'x.zip', size: 700, zip: true, path: 'c' }, { name: 'KEBUTUHAN_ASET_x.txt', size: 300, zip: false, path: 'd' },
  { name: 'bad.zip', size: 700, zip: false, path: 'e' }, { name: 'notes.txt', size: 100, zip: false, path: 'f' },
];
const o = RC.pickOutputs(dl);
assert.strictEqual(o.checkpoint.path, 'a'); assert.strictEqual(o.lanjut.path, 'b'); assert.strictEqual(o.final.path, 'c'); assert.strictEqual(o.aset.path, 'd');
assert.strictEqual(RC.pickOutputs([{ name: 'LANJUT_DI_AKUN_LAIN_x.txt', size: 900, zip: true }]).lanjut, null);
assert.strictEqual(RC.classifyOutput('/mnt/user-data/outputs/CHECKPOINT_a-b.zip'), 'checkpoint');
const sp = RC.shiroStartPrompt('video cheetah vs motor', ['a.zip', 'narration.mp3'], { runs: [] });
assert(/shirovideo/.test(sp) && /a\.zip, narration\.mp3/.test(sp) && /tidak ada pengguna/.test(sp));
assert(/SETELAH SETIAP TAHAP/.test(sp) && /SETELAH SETIAP TAHAP/.test(RC.shiroResumePrompt(null, '', {})));
const rp = RC.shiroResumePrompt(h, 'CHECKPOINT_x.zip', { runs: [{ acc: 'a', done: 3, limited: true }] });
assert(/Pakai skill shirovideo/.test(rp) && /CHECKPOINT_x\.zip/.test(rp) && /±3\.0 tahap/.test(rp));
assert(/skill shirovideo/.test(RC.shiroResumePrompt(null, '', {})));
assert(RC.shiroProgressText('p', Object.assign({ rows: h.rows }, h)).includes('6/20'));
const sn = RC.skillNameFromFile;
assert.strictEqual(sn('shirovideo-v2.4.skill'), 'shirovideo'); assert.strictEqual(sn('Shirovideo_2.3.zip'), 'shirovideo'); assert.strictEqual(sn('my-skill.skill'), 'my-skill');
assert.strictEqual(RC.skillVerdict({ state: 'skill-ok', text: 'x' }).kind, 'ok'); assert.strictEqual(RC.skillVerdict({ state: 'skill-has' }).kind, 'has');
assert.strictEqual(RC.skillVerdict({ state: 'loggedout' }).kind, 'loggedout'); assert.strictEqual(RC.skillVerdict({ error: 'busy' }).kind, 'busy');
const nv = RC.skillVerdict({ state: 'fail', text: 'why:skill-no-upload url=/x' }); assert(nv.kind === 'fail' && nv.retryUrl);
assert(!RC.skillVerdict({ state: 'fail', text: 'why:skill-error already exists' }).retryUrl);
console.log('core OK');
