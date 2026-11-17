#!/usr/bin/env node
// hf-compose.mjs — storyboard.json (divalidasi KODE) → proyek HyperFrames 9:16 → render MP4 → pemeriksaan frame.
// Video Editor (model apa pun) tetap hanya menulis storyboard.json; tampilan memakai scene-page.js yang sama (fungsi murni dari waktu t),
// dibungkus timeline GSAP supaya HyperFrames merender deterministik ke MP4 (bukan WebM). Tidak ada HTML/JS dari model.
// Pakai: node scripts/megaclass/hf-compose.mjs --storyboard f.json --brief b.json [--plan plan.json --id MC-003] [--name nama] [--quality draft|standard|high] [--no-render]
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enrichStoryboard } from './asset-resolver.mjs';
import { loadConfig, loadTemplates } from './checks.mjs';
import { checkStoryboard } from './storyboard-checks.mjs';
import { buildScenePage } from './video-scenes.mjs';
import { renderHyperframes } from './hf-render.mjs';
import { VIDEO_HOME } from './video-doctor.mjs';
import { ensureFootage, footageRequests } from './footage.mjs';
import { addAudio } from './audio-mix.mjs';
import { narrateStoryboard } from './voice.mjs';
import { isTalentStoryboard, talentTiming, buildTalentPage, planSegments, autoSfx, loadTalentStudio } from './talent-studio.mjs';
import { BRAND_DIR } from './checks.mjs';

const GSAP_VERSION = '3.15.0';
const GSAP_URL = `https://cdn.jsdelivr.net/npm/gsap@${GSAP_VERSION}/dist/gsap.min.js`;

/** gsap disimpan sekali di D:\Video-Agent\vendor lalu di-inline, supaya render tidak bergantung internet. */
export async function gsapSource() {
  const f = path.join(VIDEO_HOME, 'vendor', `gsap-${GSAP_VERSION}.min.js`);
  if (existsSync(f)) return readFileSync(f, 'utf8');
  const r = await fetch(GSAP_URL); if (!r.ok) throw new Error(`gagal mengunduh gsap (${r.status})`);
  const t = await r.text(); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, t); return t;
}

/** HTML proyek HyperFrames dari halaman adegan yang ada. */
export function composeHtml(sb, gsapJs, tpl = loadTemplates(), config = loadConfig()) {
  const total = sb.scenes.reduce((a, s) => a + s.seconds, 0);
  let html = buildScenePage(sb, tpl, config, { three: 'src' });
  html = html.replace(/window\.__play = [^\n]*\n?/, ''); // helper pemutar live (performance.now/requestAnimationFrame) ditolak lint HyperFrames dan tidak dipakai; waktu diatur timeline GSAP
  if (/performance\.now|requestAnimationFrame/.test(html)) throw new Error('scene-page.js masih memakai waktu dinding; tidak deterministik untuk HyperFrames');
  html = html.replace('<div id="root"></div>', `<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1080" data-height="1920"></div>`);
  html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="viewport" content="width=1080, height=1920">');
  const timeline = `<script>(function(){var o={t:0};var tl=gsap.timeline({paused:true});tl.to(o,{t:window.__TOTAL,duration:window.__TOTAL,ease:"none",onUpdate:function(){window.__update(o.t);}},0);window.__timelines=window.__timelines||{};window.__timelines["main"]=tl;tl.seek(0);})();</script>`;
  return html.replace('<body>', `<body><script>${gsapJs.replace(/<\/script>/gi, '<\\/script>')}</script>`).replace('</body>', `${timeline}</body>`);
}

export async function composeAndRender({ storyboard: storyboardIn, brief, plan = null, name, quality = 'draft', render = true, log = console.log }) {
  let storyboard = storyboardIn;
  const tpl = loadTemplates();
  const chk = checkStoryboard(storyboard, brief, plan, tpl);
  if (!chk.ok) return { ok: false, errors: chk.errors, warnings: chk.warnings };
  const warnFit = [];
  let footage = {};
  if (isTalentStoryboard(storyboard) && footageRequests(storyboard).length) { // footage nyata (screenshot) diambil kode SEBELUM narasi (hemat kuota TTS bila gagal); gagal = render gagal, kembali ke Video Editor
    const fr = await ensureFootage({ storyboard, dir: path.join(VIDEO_HOME, `video-${name ?? storyboard.id}`, 'footage'), log });
    if (!fr.ok) return { ok: false, errors: fr.errors, warnings: chk.warnings };
    footage = fr.files; warnFit.push(`footage: ${Object.keys(fr.files).length} tangkapan layar nyata`);
  }
  if (process.env.MEGA_ASSET_ENRICH !== 'off' && !isTalentStoryboard(storyboard)) { const en = enrichStoryboard(storyboard); storyboard = en.storyboard; warnFit.push(...en.notes); } // pencerna konteks: lengkapi benda 3D sesuai naskah (lolos checkDunia atau dibatalkan)
  if (process.env.MEGA_NARRATION !== 'off' && process.env.MEGA_AUDIO !== 'off') { // suara menentukan durasi adegan: narasi tidak pernah dipotong atau dipercepat berlebihan
    try { const nar = await narrateStoryboard(storyboard, path.join(VIDEO_HOME, `video-${name ?? storyboard.id}`, 'audio')); if (nar.ok) nar.files.forEach((n) => { const sc = storyboard.scenes[n.scene]; const need = Math.ceil((n.seconds + 0.4) * 2) / 2; if (need > sc.seconds) { warnFit.push(`adegan ${n.scene + 1}: durasi ${sc.seconds}→${Math.min(12, need)} dtk mengikuti panjang narasi ${n.seconds.toFixed(1)} dtk`); sc.seconds = Math.min(12, need); } }); else warnFit.push('narasi gagal sebelum render: ' + nar.error); } catch (e) { warnFit.push('narasi: ' + String(e?.message ?? e).slice(0, 120)); }
  }
  const projectDir = path.join(VIDEO_HOME, `video-${name ?? storyboard.id}`, 'hf');
  mkdirSync(projectDir, { recursive: true });
  if (isTalentStoryboard(storyboard)) { // format talent-studio: waktu dari narasi nyata (cache narasi-NN.wav), efek suara otomatis dari potongan
    const audioDir = path.join(VIDEO_HOME, `video-${name ?? storyboard.id}`, 'audio'); const timing = talentTiming(storyboard, audioDir);
    const segs = planSegments(storyboard, timing, loadTalentStudio()); autoSfx(storyboard, timing, segs).forEach((x, i) => { if (!storyboard.scenes[i].sfx?.length && x.length) storyboard.scenes[i].sfx = x; });
    if (!timing.some((t) => t.real)) warnFit.push('talent-studio: narasi tidak tersedia saat menyusun halaman; gerak mulut memakai pola kata (bukan suara asli)');
    writeFileSync(path.join(projectDir, 'index.html'), buildTalentPage(storyboard, timing, await gsapSource(), { cta: plan && ['wa', 'web'].includes(plan.cta) ? { site: 'megaclassdigital.com' } : null, logoPng: path.join(BRAND_DIR, 'logo', 'megaclass-logo.png'), footage }));
  } else writeFileSync(path.join(projectDir, 'index.html'), composeHtml(storyboard, await gsapSource(), tpl));
  if (storyboard.scenes.some((s) => s.type === 'dunia')) copyFileSync(path.join(VIDEO_HOME, 'vendor', 'three-0.150.1.min.js'), path.join(projectDir, 'three.min.js')); // library dimuat sebagai berkas (bukan inline) agar lint hanya memeriksa kode adegan
  writeFileSync(path.join(projectDir, 'hyperframes.json'), JSON.stringify({ $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json' }, null, 2) + '\n');
  writeFileSync(path.join(projectDir, 'meta.json'), JSON.stringify({ id: storyboard.id, name: name ?? storyboard.id, aspect: '9:16' }, null, 2) + '\n');
  if (!render) return { ok: true, errors: [], warnings: chk.warnings, projectDir };
  const r = await renderHyperframes({ projectDir, output: `../${storyboard.id}-9x16.mp4`, quality, log });
  const warnings = [...(chk.warnings ?? []), ...warnFit, ...(r.warnings ?? [])];
  let mp4 = r.mp4; let narrated = null; let meanDb = null;
  if (r.ok && r.mp4 && process.env.MEGA_AUDIO !== 'off') {
    try { const a = await addAudio({ video: r.mp4, storyboard, workDir: path.join(VIDEO_HOME, `video-${name ?? storyboard.id}`, 'audio') }); warnings.push(...a.warnings); if (a.ok) { mp4 = a.output; narrated = a.narrated ?? null; meanDb = a.meanDb ?? null; } } catch (e) { warnings.push('audio: ' + String(e?.message ?? e).slice(0, 160)); }
  }
  return { ...r, mp4, warnings, projectDir, narrated, meanDb, plannedSec: storyboard.scenes.reduce((a, s) => a + s.seconds, 0) }; // plannedSec: durasi adegan SETELAH menyesuaikan narasi (storyboard asli bisa lebih pendek)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
  const rd = (f) => JSON.parse(readFileSync(f, 'utf8'));
  if (!arg('--storyboard') || !arg('--brief')) { console.error('pakai: node scripts/megaclass/hf-compose.mjs --storyboard f.json --brief b.json [--plan plan.json --id MC-003] [--name x] [--quality draft|standard|high] [--no-render]'); process.exit(2); }
  const plan = arg('--plan') ? (rd(arg('--plan')).items ?? rd(arg('--plan'))).find((x) => x.id === arg('--id')) ?? null : null;
  const res = await composeAndRender({ storyboard: rd(arg('--storyboard')), brief: rd(arg('--brief')), plan, name: arg('--name'), quality: arg('--quality', 'draft'), render: !a.includes('--no-render') });
  const { yavg, ...show } = res; console.log(JSON.stringify(show, null, 2));
  process.exitCode = res.ok ? 0 : 1;
}
