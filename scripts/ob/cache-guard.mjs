// cache-guard.mjs — OB: pastikan cache alat tetap tinggal di D: (junction). Pembaruan alat kadang membuat ulang
// C:\Users\<u>\.cache\<nama> sebagai folder asli; penjaga ini memindahkannya lagi ke D:\C-Pindahan\cache\<nama>.
import os from 'node:os';
import path from 'node:path';
import { existsSync, lstatSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cacheGuardActions, CACHE_NAMES, CACHE_DST_ROOT } from './ob-core.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pindah-cache.ps1');
let guarding = false;

/** Satu pekerjaan sekaligus, asinkron. log: fungsi pencatat. */
export function guardCaches(log = () => {}) {
  if (guarding || process.platform !== 'win32') return;
  const base = path.join(os.homedir(), '.cache');
  const entries = CACHE_NAMES.map((name) => {
    let kind = 'missing';
    try { const st = lstatSync(path.join(base, name)); kind = st.isSymbolicLink() ? 'junction' : st.isDirectory() ? 'dir' : 'missing'; } catch { /* tidak ada */ }
    return { name, kind, dstExists: existsSync(path.join(CACHE_DST_ROOT, name)) };
  });
  const todo = cacheGuardActions(entries)[0];
  if (!todo) return;
  guarding = true;
  const src = path.join(base, todo.name); const dst = path.join(CACHE_DST_ROOT, todo.name);
  log(`penjaga cache: ${todo.action} ${src} -> ${dst}`);
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', SCRIPT, src, dst], { encoding: 'utf8', timeout: 20 * 60_000, windowsHide: true }, (err, out) => {
    guarding = false;
    log('penjaga cache selesai: ' + (err ? 'galat ' + String(err.message).slice(0, 100) : String(out).trim().slice(-120)));
  });
}
