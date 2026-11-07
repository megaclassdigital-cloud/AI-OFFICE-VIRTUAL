#!/usr/bin/env node
// clone-chrome-profile.mjs — salin profil Chrome milik owner (mis. "Mega Class") ke folder profil otomatis sebuah merek.
// Alasan: Chrome 136+ mengabaikan port kendali otomatis untuk folder data bawaan, jadi profil harian tidak bisa dikendalikan langsung.
// Yang disalin: profil sumber (jadi "Default" di folder tujuan) + Local State (kunci enkripsi cookie, DPAPI akun Windows yang sama). Cache dibuang.
// Profil asli TIDAK diubah. Syarat: semua Chrome milik owner tertutup (berkas cookie terkunci selama Chrome jalan).
// Pemakaian: node scripts/autopost/clone-chrome-profile.mjs --source "Profile 1" --brand megaclass [--platform instagram|tiktok|all] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BRANDS, PLATFORMS, profileDirFor } from './social-login.mjs';

const USER_DATA = path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data');
const SKIP_DIRS = ['Cache', 'Code Cache', 'GPUCache', 'GrShaderCache', 'DawnCache', 'Service Worker\\CacheStorage', 'optimization_guide_model_store', 'Crashpad'];

/** Chrome milik owner masih jalan? (proses utama tanpa --type dan tanpa --user-data-dir kustom) */
export function userChromeRunning() {
  const r = spawnSync('powershell', ['-NoProfile', '-Command',
    "(Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'user-data-dir' } | Measure-Object).Count"], { encoding: 'utf8' });
  return Number(String(r.stdout).trim()) > 0;
}

export async function main(argv) {
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const source = get('--source', null); const brand = get('--brand', null); const plat = get('--platform', 'all');
  if (!source || !Object.hasOwn(BRANDS, brand ?? '') || (plat !== 'all' && !PLATFORMS[plat])) { console.error('Pakai: --source "Profile 1" --brand megaclass [--platform instagram|tiktok|all] [--force]'); return 1; }
  const src = path.join(USER_DATA, source);
  if (!/^(Default|Profile \d+)$/.test(source) || !fs.existsSync(src)) { console.error(`profil sumber tidak ditemukan: ${source}`); return 1; }
  if (userChromeRunning()) { console.error('Chrome milik owner masih terbuka. Tutup SEMUA jendela Chrome dulu, lalu ulangi.'); return 3; }
  const platforms = plat === 'all' ? Object.keys(PLATFORMS) : [plat];
  for (const p of platforms) {
    const dest = profileDirFor(p, brand);
    if (fs.existsSync(path.join(dest, 'Default', 'Cookies')) || fs.existsSync(path.join(dest, 'Default', 'Network', 'Cookies'))) {
      if (!argv.includes('--force')) { console.log(`${brand}/${p}: sudah berisi profil, dilewati (pakai --force untuk menimpa)`); continue; }
    }
    fs.mkdirSync(path.join(dest, 'Default'), { recursive: true });
    fs.copyFileSync(path.join(USER_DATA, 'Local State'), path.join(dest, 'Local State'));
    const args = [src, path.join(dest, 'Default'), '/E', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XD', ...SKIP_DIRS.map((d) => path.join(src, d))];
    const r = spawnSync('robocopy', args, { encoding: 'utf8' });
    if (r.status >= 8) { console.error(`${brand}/${p}: salin gagal (robocopy ${r.status})\n${r.stdout}`); return 1; }
    console.log(`${brand}/${p}: profil "${source}" disalin ke ${dest}`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e.message ?? e); process.exit(1); });
}
