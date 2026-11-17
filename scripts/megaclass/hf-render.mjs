#!/usr/bin/env node
// hf-render.mjs — render komposisi HyperFrames (HTML+GSAP) ke MP4 dan PERIKSA FRAME hasilnya (bukan hanya kode). Satu render pada satu waktu (kunci berkas).
// Pakai: node scripts/megaclass/hf-render.mjs <folderProyek> [--out hasil.mp4] [--quality draft|standard|high]
// Folder proyek berisi index.html (lihat skill hyperframes). Keluaran dan contact sheet ditulis di folder proyek (bawaan: D:\Video-Agent\video-<nama>\).
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromePath, ffmpegBinDir, videoEnv, VIDEO_HOME } from './video-doctor.mjs';

const lockFile = path.join(VIDEO_HOME, 'render.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function acquireLock() {
  mkdirSync(VIDEO_HOME, { recursive: true });
  if (existsSync(lockFile)) {
    const pid = Number(readFileSync(lockFile, 'utf8'));
    if (pid && pid !== process.pid && alive(pid)) throw new Error(`render lain sedang berjalan (pid ${pid}); render paralel dilarang (RAM terbatas)`);
  }
  writeFileSync(lockFile, String(process.pid));
}
const releaseLock = () => { try { unlinkSync(lockFile); } catch { /* sudah hilang */ } };

function runLogged(cmd, args, { cwd, env, timeoutMs, logFile }) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env, shell: true, windowsHide: true });
    let out = ''; const t = setTimeout(() => { out += '\n[timeout] dihentikan'; spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => { clearTimeout(t); if (logFile) writeFileSync(logFile, out); resolve({ code, out }); });
  });
}

const ff = (bin, name) => (bin ? path.join(bin, name) : name);

/** Pemeriksaan frame: durasi/resolusi (ffprobe), kecerahan per detik (bukan hitam), beku (freezedetect), dan contact sheet PNG untuk dilihat mata. */
export function inspectVideo(mp4, outDir, env = videoEnv()) {
  const bin = ffmpegBinDir() ?? '';
  const errors = []; const warnings = [];
  const pr = spawnSync(ff(bin, 'ffprobe.exe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', mp4], { encoding: 'utf8', env });
  let meta = {}; try { meta = JSON.parse(pr.stdout); } catch { errors.push('ffprobe tidak bisa membaca video'); return { ok: false, errors, warnings }; }
  const durationSec = Number(meta.format?.duration ?? 0); const { width, height } = meta.streams?.[0] ?? {};
  if (!(durationSec > 0)) errors.push('durasi video 0');
  const sig = spawnSync(ff(bin, 'ffmpeg.exe'), ['-v', 'info', '-i', mp4, '-vf', 'fps=1,signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8', env });
  const yavg = [...(sig.stderr ?? '').matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)].map((m) => Number(m[1]));
  if (!yavg.length) errors.push('tidak ada frame yang bisa dianalisis');
  else {
    const dark = yavg.filter((y) => y < 8).length; if (dark / yavg.length > 0.3) errors.push(`${dark}/${yavg.length} detik hampir hitam (kecerahan < 8)`);
    if (Math.max(...yavg) - Math.min(...yavg) < 1) warnings.push('kecerahan hampir sama di seluruh video; kemungkinan tidak ada perubahan visual');
  }
  const fz = spawnSync(ff(bin, 'ffmpeg.exe'), ['-v', 'info', '-i', mp4, '-vf', 'freezedetect=n=-60dB:d=2.5', '-f', 'null', '-'], { encoding: 'utf8', env });
  const frozen = [...(fz.stderr ?? '').matchAll(/freeze_duration: ([0-9.]+)/g)].map((m) => Number(m[1]));
  if (frozen.some((d) => d > 4)) errors.push(`frame beku ${Math.max(...frozen).toFixed(1)} dtk (> 4 dtk)`); else if (frozen.length) warnings.push(`${frozen.length} bagian diam >= 2,5 dtk`);
  mkdirSync(outDir, { recursive: true });
  const sheet = path.join(outDir, 'contact-sheet.png');
  const step = Math.max(1, Math.round(durationSec / 6));
  spawnSync(ff(bin, 'ffmpeg.exe'), ['-y', '-v', 'error', '-i', mp4, '-vf', `fps=1/${step},scale=360:-1,tile=6x1`, '-frames:v', '1', sheet], { encoding: 'utf8', env });
  if (!existsSync(sheet)) warnings.push('contact sheet tidak terbuat');
  return { ok: errors.length === 0, errors, warnings, durationSec: Math.round(durationSec * 10) / 10, width, height, yavg, frozen, sheet: existsSync(sheet) ? sheet : null };
}

export async function renderHyperframes({ projectDir, output = 'out.mp4', quality = 'draft', timeoutMs = 20 * 60_000, log = console.log }) {
  const t0 = Date.now(); const errors = []; const warnings = [];
  if (!existsSync(path.join(projectDir, 'index.html'))) return { ok: false, errors: ['index.html tidak ada di folder proyek'], warnings };
  acquireLock();
  try {
    const env = videoEnv(); const chrome = chromePath();
    if (chrome) env.HYPERFRAMES_BROWSER_PATH = chrome; // pakai Chrome sistem; jangan mengunduh Chromium lagi
    const logDir = path.join(projectDir, '_log'); mkdirSync(logDir, { recursive: true });
    const lint = await runLogged('npx --yes hyperframes lint --json', [], { cwd: projectDir, env, timeoutMs: 120_000, logFile: path.join(logDir, 'lint.json') });
    const lintErrors = (lint.out.match(/"severity":\s*"error"/g) ?? []).length || (/\b[1-9]\d* error\(s\)/.test(lint.out) ? 1 : 0);
    if (lintErrors) return { ok: false, errors: [`lint HyperFrames: ${lintErrors} error (lihat _log/lint.json)`], warnings };
    const mp4 = path.resolve(projectDir, output);
    log(`render ${quality} → ${mp4}`);
    const r = await runLogged(`npx --yes hyperframes render --output "${mp4}" --quality ${quality}`, [], { cwd: projectDir, env, timeoutMs, logFile: path.join(logDir, 'render.log') });
    if (r.code !== 0 || !existsSync(mp4)) return { ok: false, errors: [`render gagal (exit ${r.code}): ${r.out.trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`], warnings, seconds: Math.round((Date.now() - t0) / 1000) };
    const insp = inspectVideo(mp4, path.join(projectDir, '_cek'), env);
    return { ...insp, mp4, seconds: Math.round((Date.now() - t0) / 1000) };
  } finally { releaseLock(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
  if (!a[0]) { console.error('pakai: node scripts/megaclass/hf-render.mjs <folderProyek> [--out x.mp4] [--quality draft|standard|high]'); process.exit(2); }
  const res = await renderHyperframes({ projectDir: path.resolve(a[0]), output: arg('--out', 'out.mp4'), quality: arg('--quality', 'draft') });
  const { yavg, ...show } = res; console.log(JSON.stringify(show, null, 2));
  process.exitCode = res.ok ? 0 : 1;
}
