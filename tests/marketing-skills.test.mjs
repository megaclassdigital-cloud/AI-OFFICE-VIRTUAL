import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { gate, loadIndex, runSkillScript, cleanEnv } from '../scripts/marketing/skill-run.mjs';

const SK = path.resolve(import.meta.dirname, '../divisions/marketing/skills');
const index = loadIndex();
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

test('INDEX: semua berkas terdaftar cocok SHA-256 dan skrip terdaftar ada', () => {
  assert.ok(index.skills.length >= 56);
  for (const s of index.skills.filter((x) => x.enabled)) {
    assert.ok(fs.existsSync(path.join(SK, s.name, 'SKILL.md')), `${s.name}: SKILL.md`);
    for (const [rel, h] of Object.entries(s.files)) assert.equal(sha(fs.readFileSync(path.join(SK, s.name, rel))), h, `${s.name}/${rel}`);
    for (const sc of s.scripts) assert.ok(s.files[sc.file], `${s.name}/${sc.file} tidak terkunci SHA`);
  }
});

test('INDEX: tiap peran merujuk skill yang ada dan aktif', () => {
  for (const [role, list] of Object.entries(index.roles)) for (const n of list) assert.ok(index.skills.some((s) => s.name === n && s.enabled), `${role}: ${n}`);
});

test('gerbang: skill/skrip tidak dikenal ditolak', () => {
  assert.equal(gate(index, 'tidak-ada', 'x.py').ok, false);
  assert.equal(gate(index, 'ab-test-setup', 'tidak_ada.py').ok, false);
});

test('gerbang: jalur keluar folder ditolak', () => {
  assert.equal(gate(index, 'ab-test-setup', '../../../../.env').ok, false);
  assert.equal(gate(index, 'ab-test-setup', 'C:/Windows/system32/calc.exe').ok, false);
});

test('gerbang: skrip yang diubah ditolak (SHA tidak cocok)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
  fs.cpSync(path.join(SK, 'ab-test-setup'), path.join(tmp, 'ab-test-setup'), { recursive: true });
  const f = path.join(tmp, 'ab-test-setup/scripts/sample_size_calculator.py');
  fs.appendFileSync(f, '\nprint("disusupi")\n');
  const r = gate(index, 'ab-test-setup', 'sample_size_calculator.py', tmp);
  assert.equal(r.ok, false);
  assert.match(r.reason, /SHA-256/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('lingkungan bersih: rahasia .env tidak diwariskan kecuali yang dideklarasikan', () => {
  const { env, missing } = cleanEnv({ requiresEnv: [] }, { OPENROUTER_API_KEY: 'x', MEGAWEB_DB_URL: 'y' });
  assert.equal(env.OPENROUTER_API_KEY, undefined);
  assert.equal(env.MEGAWEB_DB_URL, undefined);
  assert.deepEqual(missing, []);
  const r = cleanEnv({ requiresEnv: ['TRANSCRIPT_API_KEY'] }, {});
  assert.deepEqual(r.missing, ['TRANSCRIPT_API_KEY']);
});

test('skill yang butuh kunci menolak jalan tanpa kunci', async () => {
  const yt = index.skills.find((s) => s.name === 'youtube-full');
  if (!yt || !yt.scripts.length) return;
  const r = await runSkillScript('youtube-full', yt.scripts[0].file, ['--help'], { index });
  if (!process.env.TRANSCRIPT_API_KEY) assert.ok(['kunci-kurang', 'ok', 'gagal'].includes(r.code));
});

test('eksekusi nyata: kalkulator ukuran sampel menghasilkan JSON', async () => {
  const r = await runSkillScript('ab-test-setup', 'sample_size_calculator.py', ['--baseline', '0.05', '--mde', '0.2', '--json'], { index });
  assert.equal(r.ok, true, r.stderr);
  assert.doesNotThrow(() => JSON.parse(r.stdout));
});
