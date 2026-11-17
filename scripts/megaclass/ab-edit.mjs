#!/usr/bin/env node
// ab-edit.mjs — perbandingan A/B Video Editor: model berbeda, brief + skill + batas + renderer + suara yang SAMA.
// Setiap model menulis storyboard.json (JSON saja); KODE memvalidasi (skema + checkStoryboard + syarat tambahan), memberi umpan balik galat
// (maks 3 percobaan, sama untuk semua model), lalu merender MP4 lengkap: caption kata-demi-kata, adegan isometrik/3D, backsound, efek suara, narasi.
// Bukan bagian jalur produksi (tidak menyentuh Paperclip/plan); keluaran di D:\Video-Agent\ab.
// Pakai: node scripts/megaclass/ab-edit.mjs --id MC-003 --only haiku|gemini [--gemini-model gemini-3.7-flash] [--quality draft|standard]
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadTemplates } from './checks.mjs';
import { checkStoryboard } from './storyboard-checks.mjs';
import { stageDescription } from './pipeline-core.mjs';
import { composeAndRender } from './hf-compose.mjs';
import { geminiKey } from './voice.mjs';
import { VIDEO_HOME } from './video-doctor.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2); const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
const id = arg('--id', 'MC-003'); const only = arg('--only'); process.env.MEGA_AB_GEMINI_MODEL ??= 'gemini-3.8-flash'; const quality = arg('--quality', 'standard');
const AB = path.join(VIDEO_HOME, 'ab'); const POOL = path.join(VIDEO_HOME, 'music', 'ab-pool');
const rd = (f) => JSON.parse(readFileSync(f, 'utf8'));
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
if (!['haiku', 'gemini'].includes(only)) { console.error('pakai: --only haiku|gemini'); process.exit(2); }

const brief = rd(path.join(ROOT, 'workspace', 'agent', 'megaclass', 'runs', id, 'brief.json'));
const plan = rd(path.join(ROOT, 'workspace', 'agent', 'megaclass', 'plan.json')).items.find((x) => x.id === id);
const tpl = loadTemplates(); const schema = rd(path.join(ROOT, 'schemas', 'megaclass-storyboard.json'));
const skill = (n) => readFileSync(path.join(ROOT, 'divisions', 'megaclassdigital', 'skills', n, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?---\n/, '');
const pool = existsSync(path.join(POOL, 'pool.json')) ? rd(path.join(POOL, 'pool.json')) : [];

function buildPrompt() {
  const head = stageDescription({ stage: 'video-editor', item: plan, files: { brief: '(BRIEF di bawah)', skill: '(SKILL di bawah)', skill2: '(SKILL di bawah)', output: '(balasanmu)', templates: '(BATAS di bawah)' }, config: loadConfig() });
  const lib = pool.map((p) => `- file: ${p.file} | ${p.title} | mood: ${p.mood} | ${Math.round(p.seconds)} dtk`).join('\n');
  return [head,
    '\n=== BRIEF ===\n' + JSON.stringify(brief, null, 1),
    '\n=== SKILL: storytelling-short ===\n' + skill('storytelling-short'),
    '\n=== SKILL: video-quality ===\n' + skill('video-quality'),
    '\n=== SKILL: dunia-3d (WAJIB diikuti) ===\n' + skill('dunia-3d'),
    '\n=== BATAS (templates.json: scenes, ikon, nama palet) ===\n' + JSON.stringify({ scenes: tpl.scenes, icons: tpl.icons, palettes: Object.keys(tpl.scenePalettes) }),
    '\n=== SKEMA JSON storyboard ===\n' + JSON.stringify(schema),
    '\n=== SYARAT TAMBAHAN (diperiksa kode) ===',
    '1. VISUAL UTAMA = adegan "dunia" (3D, gaya reel Anatomi Benda). Minimal 5 dari seluruh adegan bertipe "dunia", memakai minimal 2 `set` berbeda, minimal 2 adegan dengan aktor yang beraksi (bukan hanya diam), minimal 1 adegan dengan efek, dan tiap adegan dunia punya cam berbeda dari adegan sebelumnya. Gerak 3D harus menjelaskan caption (lihat skill dunia-3d), bukan hiasan. Dilarang memakai ilustrasi layar UI sebagai visual utama. Tipe iso/kubus3d tidak diperlukan. Angka pada label hanya dari brief.',
    '2. Efek suara: isi "sfx" di adegan pada minimal 5 titik di seluruh video (whoosh pada pergantian adegan, pop/click saat elemen muncul, impact/ding pada penekanan, riser sebelum klimaks); maks 4 per adegan, at = detik dalam adegan.',
    '3. Backsound: pilih dari kumpulan trek berikut (hasil riset tim; jangan mengarang berkas) dan isi sound: { file (path PERSIS), mood, musicVolume 0.10-0.22, startSec, duck: true, sfxVolume 0.4-0.7 }. Boleh sound.tracks[] untuk berganti musik di tengah ({file, at, until, volume}).\n' + lib,
    '4. Caption adalah naskah yang DIBACAKAN narator: tulis kalimat lisan natural bahasa Indonesia, maks 80 karakter.',
    '5. Balas HANYA satu objek JSON storyboard yang sah (tanpa teks lain, tanpa code fence).',
    '6. BATAS KERAS yang sering dilanggar (hitung dulu): data.callouts MAKSIMAL 3 butir; adegan "alur" wajib data.nodes (2-5); seconds tiap adegan >= pembulatan ke atas dari 0,5 + 0,3 x jumlah kata caption (caption 9 kata = 4 dtk); jangan menulis angka apa pun di teks (title, text, label, caption, callouts) kecuali angka yang ada di BRIEF (di brief: 24); gunakan kata ("setengah", "lebih cepat") bukan angka baru; sound.recommendations (bila diisi) platform hanya "tiktok" atau "instagram" dan boleh DIKOSONGKAN karena trek sudah dari kumpulan; seluruh nilai bertipe sesuai skema; total 20-60 dtk, maks 12 adegan.'].join('\n');
}

function extraChecks(sb) {
  const e = []; const types = sb.scenes.map((s) => s.type);
  const dn = sb.scenes.filter((x) => x.type === 'dunia'); if (dn.length < 5) e.push(`adegan "dunia" baru ${dn.length}; minimal 5`); if (new Set(dn.map((x) => x.data?.set)).size < 2) e.push('pakai minimal 2 set berbeda'); if (dn.filter((x) => (x.data?.aktor ?? []).some((a) => (a.aksi ?? []).some((k) => k.a !== 'diam'))).length < 2) e.push('minimal 2 adegan dunia dengan aktor yang beraksi'); if (!dn.some((x) => (x.data?.efek ?? []).length)) e.push('minimal 1 adegan dunia dengan efek');
  const sfx = sb.scenes.reduce((n, s) => n + (s.sfx?.length ?? 0), 0); if (sfx < 5) e.push(`sfx baru ${sfx} titik; minimal 5`);
  const files = new Set(pool.map((p) => path.resolve(p.file).toLowerCase())); const used = [sb.sound?.file, ...(sb.sound?.tracks ?? []).map((t) => t.file)].filter(Boolean);
  if (!used.length) e.push('sound.file wajib diisi dari kumpulan trek'); for (const f of used) if (!files.has(path.resolve(f).toLowerCase())) e.push(`trek ${f} tidak ada di kumpulan`);
  return e;
}

function extractJson(t) {
  let s = String(t).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const i = s.indexOf('{'); const j = s.lastIndexOf('}'); if (i < 0 || j < i) throw new Error('tidak ada objek JSON dalam balasan');
  return JSON.parse(s.slice(i, j + 1));
}

async function askHaiku(prompt) {
  mkdirSync(AB, { recursive: true });
  const r = spawnSync('claude', ['-p', '--model', 'claude-haiku-4-5', '--output-format', 'text', '--setting-sources', 'project'], { input: prompt, encoding: 'utf8', cwd: AB, timeout: 600_000, maxBuffer: 20_000_000, shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`claude gagal (${r.status}): ${String(r.stderr || r.stdout).trim().slice(0, 300)}`);
  return r.stdout;
}
async function askGemini(prompt) {
  const model = arg('--gemini-model', process.env.MEGA_AB_GEMINI_MODEL); const key = geminiKey(); if (!key) throw new Error('GEMINI_API_KEY tidak ada');
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: Buffer.from(JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }), 'utf8'), signal: AbortSignal.timeout(540_000) });
    if (r.status === 429 || r.status >= 500) { log(`gemini: server ${r.status} (percobaan ${attempt}/3); menunggu ${20 * attempt} dtk`); await new Promise((res) => setTimeout(res, 20_000 * attempt)); continue; }
    const j = await r.json(); if (!r.ok) throw new Error(`Gemini ${r.status}: ${String(j?.error?.message ?? '').slice(0, 200)}`);
    return j?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  }
  throw new Error('Gemini sibuk/kuota (429/5xx) 3x');
}

const t0 = Date.now(); const dir = path.join(AB, only); mkdirSync(dir, { recursive: true });
let prompt = buildPrompt(); let sb = null; const history = [];
for (let attempt = 1; attempt <= 8; attempt++) {
  log(`${only}: percobaan ${attempt} meminta storyboard`);
  let raw; try { raw = await (only === 'haiku' ? askHaiku(prompt) : askGemini(prompt)); } catch (e) { history.push({ attempt, error: String(e.message) }); log(`${only}: ${e.message}`); break; }
  writeFileSync(path.join(dir, `jawaban-${attempt}.txt`), raw);
  let cand; try { cand = extractJson(raw); } catch (e) { history.push({ attempt, errors: [String(e.message)] }); prompt += `\n\n=== PERCOBAAN ${attempt} DITOLAK ===\n${e.message}. Balas hanya JSON.`; continue; }
  const chk = checkStoryboard(cand, brief, plan, tpl); const errs = [...(chk.ok ? [] : chk.errors), ...(chk.ok ? extraChecks(cand) : [])];
  history.push({ attempt, errors: errs, warnings: chk.warnings });
  if (!errs.length) { sb = cand; break; }
  log(`${only}: ditolak kode (${errs.length}): ${errs.slice(0, 3).join(' | ')}`);
  prompt += `\n\n=== PERCOBAAN ${attempt} DITOLAK KODE ===\n- ${errs.join('\n- ')}\nPerbaiki semuanya dan kirim ulang JSON storyboard LENGKAP (hanya JSON).`;
}
const summary = { model: only, attempts: history.length, history, storyboardOk: Boolean(sb), askSeconds: Math.round((Date.now() - t0) / 1000) };
if (sb) {
  writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(sb, null, 2));
  process.env.MEGA_NARRATION = 'on'; process.env.MEGA_VOICE = 'gemini'; process.env.MEGA_AUDIO = 'on';
  log(`${only}: storyboard sah (${sb.scenes.length} adegan: ${sb.scenes.map((s) => s.type).join(',')}); merender`);
  // Kunci render: laptop ringan, satu render pada satu waktu (tunggu bila yang lain sedang merender; kunci basi > 20 menit diabaikan).
  const lock = path.join(AB, 'render.lock');
  for (let i = 0; i < 240; i++) { try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 1_200_000) unlinkSync(lock); } catch { /* sudah dilepas */ } await new Promise((r) => setTimeout(r, 5000)); } }
  let res; try { res = await composeAndRender({ storyboard: sb, brief, plan, name: `ab-${only}`, quality, log }); } finally { try { unlinkSync(lock); } catch { /* sudah dilepas */ } }
  summary.render = { ok: res.ok, mp4: res.mp4, errors: res.errors, warnings: res.warnings, meanDb: res.meanDb };
  if (res.ok && res.mp4 && existsSync(res.mp4)) { const dest = path.join(AB, `${id}-${only}.mp4`); copyFileSync(res.mp4, dest); summary.final = dest; }
  summary.renderSeconds = Math.round((Date.now() - t0) / 1000) - summary.askSeconds;
}
writeFileSync(path.join(dir, 'ringkasan.json'), JSON.stringify(summary, null, 2));
const { history: h, ...short } = summary; console.log(JSON.stringify({ ...short, attemptsErrors: h.map((x) => (x.errors ?? [x.error]).length) }, null, 1));
process.exitCode = sb && summary.final ? 0 : 1;
