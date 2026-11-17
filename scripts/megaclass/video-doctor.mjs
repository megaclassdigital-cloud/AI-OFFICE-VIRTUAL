#!/usr/bin/env node
// video-doctor.mjs — cek lingkungan video HyperFrames untuk Mega Class. Tiap kekurangan memberi SATU perintah perbaikan.
// Kunci API hanya dilaporkan ada/tidak (nama saja); nilainya tidak pernah dibaca ke log.
// Pakai: node scripts/megaclass/video-doctor.mjs [--json]
import { existsSync, mkdirSync, readFileSync, readdirSync, statfsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const VIDEO_HOME = process.env.VIDEO_AGENT_HOME || 'D:\\Video-Agent';

const run = (cmd, args, env = process.env) => spawnSync(cmd, args, { encoding: 'utf8', env, timeout: 20_000, windowsHide: true });

/** Folder bin ffmpeg: '' bila sudah di PATH, path folder WinGet bila ada di sana, null bila tidak ketemu. */
export function ffmpegBinDir() {
  if (run('ffmpeg', ['-version']).status === 0) return '';
  const base = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages');
  if (!existsSync(base)) return null;
  for (const d of readdirSync(base).filter((x) => x.startsWith('Gyan.FFmpeg'))) {
    const p = path.join(base, d);
    for (const s of readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      const bin = path.join(p, s.name, 'bin');
      if (existsSync(path.join(bin, 'ffmpeg.exe'))) return bin;
    }
  }
  return null;
}

/** Environment untuk proses video: PATH ditambah folder ffmpeg bila perlu. */
export function videoEnv() {
  const b = ffmpegBinDir();
  // Render menulis berkas sementara besar; C: laptop ini hampir penuh (0,7 GB, 12 Nov 2026) sehingga HyperFrames menolak render. Arahkan Temp proses video ke D:.
  const tmp = path.join(VIDEO_HOME, 'tmp'); try { mkdirSync(tmp, { recursive: true }); } catch { /* tetap pakai Temp bawaan */ }
  const base = { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp };
  return b ? { ...base, PATH: `${b}${path.delimiter}${process.env.PATH}` } : base;
}

export function chromePath() {
  return [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map((b) => path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((p) => existsSync(p)) ?? null;
}

/** Nama kunci yang ada di environment atau .env lokal (nilai tidak dibaca keluar). */
export function keyPresent(name) {
  if (process.env[name]) return true;
  for (const f of [path.join(ROOT, '.env'), path.join(VIDEO_HOME, '.env')]) {
    if (existsSync(f) && readFileSync(f, 'utf8').split(/\r?\n/).some((l) => l.startsWith(name + '=') && l.length > name.length + 1)) return true;
  }
  return false;
}

export function runChecks() {
  const out = [];
  const add = (name, ok, detail, fix = null, optional = false) => out.push({ name, ok, detail, fix, optional });
  const major = Number(process.versions.node.split('.')[0]);
  add('Node.js >= 22', major >= 22, process.version, 'winget install -e --id OpenJS.NodeJS.LTS');
  const bin = ffmpegBinDir();
  const ff = bin === null ? null : run(bin ? path.join(bin, 'ffmpeg.exe') : 'ffmpeg', ['-version']).stdout?.split('\n')[0];
  add('FFmpeg', !!ff, ff ? `${ff.slice(0, 40)}${bin ? ' (lewat folder WinGet; ditambahkan ke PATH oleh skrip)' : ''}` : 'tidak ditemukan', 'winget install --id Gyan.FFmpeg -e');
  const ffp = bin === null ? null : existsSync(bin ? path.join(bin, 'ffprobe.exe') : '') || (bin === '' && run('ffprobe', ['-version']).status === 0);
  add('FFprobe', !!ffp, ffp ? 'ada' : 'tidak ditemukan', 'winget install --id Gyan.FFmpeg -e (ffprobe ikut terpasang)');
  const chrome = chromePath();
  add('Chrome', !!chrome, chrome ?? 'tidak ditemukan', 'winget install -e --id Google.Chrome');
  const npx = spawnSync('npx --version', { shell: true, encoding: 'utf8', timeout: 30_000, windowsHide: true }); // npx adalah npx.cmd di Windows
  add('npx', npx.status === 0, (npx.stdout ?? '').trim() || 'tidak ada', 'pasang Node.js (sudah termasuk npx)');
  const freeMb = Math.round(os.freemem() / 1048576);
  add('RAM kosong >= 1000 MB untuk render', freeMb >= 1000, `${freeMb} MB kosong`, 'tutup Chrome/aplikasi lain atau jeda pipeline Mega (npm run mega:orchestrator dihentikan) sebelum render', true);
  try { const d = statfsSync(VIDEO_HOME.slice(0, 3)); const gb = Math.round((d.bavail * d.bsize) / 1073741824); add(`Disk ${VIDEO_HOME.slice(0, 2)}`, gb >= 10, `${gb} GB kosong`, 'kosongkan disk (render ke D:)'); } catch { add('Disk', false, 'tidak terbaca', 'periksa drive D:'); }
  add('Folder kerja video', existsSync(VIDEO_HOME), VIDEO_HOME, `mkdir "${VIDEO_HOME}"`);
  const py = path.join(VIDEO_HOME, '.venv', 'Scripts', 'python.exe');
  add('Python venv (hanya skill video-use)', existsSync(py), existsSync(py) ? py : 'belum dibuat', `py -m venv "${VIDEO_HOME}\\.venv" && "${py}" -m pip install requests librosa matplotlib pillow numpy`, true);
  add('ELEVENLABS_API_KEY (narasi, berbayar)', keyPresent('ELEVENLABS_API_KEY'), keyPresent('ELEVENLABS_API_KEY') ? 'ada (nilai tidak ditampilkan)' : 'tidak ada', 'isi di .env lokal (jangan di chat); fitur berbayar tetap menunggu persetujuan biaya', true);
  add('HIGGSFIELD_API_KEY (klip AI, berbayar)', keyPresent('HIGGSFIELD_API_KEY'), keyPresent('HIGGSFIELD_API_KEY') ? 'ada (nilai tidak ditampilkan)' : 'tidak ada', 'isi di .env lokal (jangan di chat); fitur berbayar tetap menunggu persetujuan biaya', true);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runChecks();
  if (process.argv.includes('--json')) console.log(JSON.stringify(res, null, 2));
  else {
    for (const r of res) console.log(`${r.ok ? 'OK ' : r.optional ? 'opsi' : 'GAGAL'}  ${r.name}: ${r.detail}${!r.ok && r.fix ? `\n        perbaiki: ${r.fix}` : ''}`);
    const bad = res.filter((r) => !r.ok && !r.optional);
    console.log(bad.length ? `\n${bad.length} kekurangan wajib.` : '\nLingkungan siap render.');
  }
  process.exitCode = res.some((r) => !r.ok && !r.optional) ? 1 : 0;
}
