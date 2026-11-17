// talent-render.mjs — render video format talent-studio untuk orkestrator: HyperFrames → MP4 bersuara, frame per adegan + contact-sheet untuk QA,
// dan render-result.json (format sama dengan renderer lama, sehingga tahap QA dan publikasi tidak berubah).
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { composeAndRender } from './hf-compose.mjs';
import { probeVideo, judgeVideo } from './video-verify.mjs';
import { videoEnv } from './video-doctor.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);

export async function renderTalentVideo({ storyboard, brief, plan = null, name, outDir, quality = 'standard', log = () => {} }) {
  mkdirSync(outDir, { recursive: true });
  const m = await composeAndRender({ storyboard, brief, plan, name, quality, log });
  if (!m.ok || !m.mp4) return { ok: false, errors: m.errors?.length ? m.errors : ['render talent gagal'], warnings: m.warnings ?? [], files: [] };
  const dest = path.join(outDir, `${storyboard.id}-9x16.mp4`); copyFileSync(m.mp4, dest);
  const env = videoEnv(); const errors = []; const warnings = [...(m.warnings ?? [])];
  // frame kunci: 40% dan 85% tiap adegan (A-roll awal dan kartu); yang ke-2 yang disimpan sebagai slide-XX.png
  let t0 = 0; const files = []; const hashes = [];
  storyboard.scenes.forEach((s, i) => {
    const t = t0 + s.seconds * 0.85; t0 += s.seconds;
    const file = path.join(outDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
    spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', dest, '-frames:v', '1', file], { env });
    if (!existsSync(file) || statSync(file).size < 20_000) errors.push(`adegan ${i + 1}: frame kosong atau tidak terambil`); else { files.push(file); hashes.push(sha(readFileSync(file))); }
  });
  if (new Set(hashes).size < Math.min(hashes.length, 3)) errors.push('frame antar adegan hampir sama; visual tidak berganti');
  const cols = Math.min(files.length, 6); const rows = Math.ceil(files.length / cols) || 1;
  const sheet = path.join(outDir, 'contact-sheet.png');
  if (files.length) spawnSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '1', '-i', path.join(outDir, 'slide-%02d.png'), '-vf', `scale=182:-1,tile=${cols}x${rows}:padding=8:color=0x111111`, '-frames:v', '1', sheet], { env });
  if (!existsSync(sheet)) warnings.push('contact sheet tidak terbuat');
  // Lembar TALENT untuk QA: frame di 20% tiap adegan (awal adegan = A-roll, wajah talent terlihat besar) agar bibir/mata/posisi talent bisa dinilai.
  // Frame 85% di atas kerap berupa kartu B-roll sehingga QA nyaris tak pernah melihat wajah (bibir salah lolos QA, 14 Nov 2026).
  { let tt = 0; const tfiles = []; storyboard.scenes.forEach((s, i) => { const t = tt + s.seconds * 0.2; tt += s.seconds; const file = path.join(outDir, `talent-${String(i + 1).padStart(2, '0')}.png`); spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', dest, '-frames:v', '1', file], { env }); if (existsSync(file)) tfiles.push(file); });
    const tsheet = path.join(outDir, 'talent-sheet.png'); const tc = Math.min(tfiles.length, 4); const tr = Math.ceil(tfiles.length / tc) || 1;
    if (tfiles.length) spawnSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '1', '-i', path.join(outDir, 'talent-%02d.png'), '-vf', `scale=270:-1,tile=${tc}x${tr}:padding=8:color=0x111111`, '-frames:v', '1', tsheet], { env });
    if (!existsSync(tsheet)) warnings.push('talent sheet tidak terbuat'); }
  if (m.narrated === false) warnings.push('NARASI TIDAK TERBENTUK (kuota/gangguan TTS): video tanpa suara pembawa; paket penerbitan akan menolaknya sampai dirender ulang');
  const total = storyboard.scenes.reduce((a, s) => a + s.seconds, 0);
  const jv = judgeVideo(probeVideo(dest), { expectedSec: m.plannedSec ?? total }); warnings.push(...jv.warnings);
  if (jv.errors.length) errors.push(...jv.errors.map((e) => `MP4: ${e}`));
  const result = { ok: errors.length === 0, errors, warnings, files: files.map((f) => path.basename(f)), contactSheet: 'contact-sheet.png', talentSheet: 'talent-sheet.png', video: { file: path.basename(dest), mime: 'video/mp4', seconds: Math.round(jv.durationSec ?? total), bytes: statSync(dest).size, audio: jv.hasAudio, narrated: m.narrated ?? null, meanDb: m.meanDb ?? null, engine: 'talent-studio' }, fingerprint: sha(Buffer.from(hashes.join('|'))), canvas: { W: 1080, H: 1920 }, format: 'video-faceless', engine: 'talent-studio', renderedAt: new Date().toISOString() };
  writeFileSync(path.join(outDir, 'render-result.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname.replace(/^\//, '')) {
  const a = process.argv.slice(2); const g = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  const rd = (f) => JSON.parse(readFileSync(path.resolve(f), 'utf8'));
  const r = await renderTalentVideo({ storyboard: rd(g('--storyboard')), brief: rd(g('--brief')), plan: g('--plan') ? rd(g('--plan')) : null, name: g('--name', 'talent'), outDir: path.resolve(g('--out', 'workspace/render-talent')), quality: g('--quality', 'draft'), log: console.log });
  console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
}
