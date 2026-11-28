#!/usr/bin/env node
// ob.mjs — OB (Office Boy) AI Office: komponen KODE tanpa LLM yang tiap hari membersihkan berkas sementara yang tidak terpakai
// (Temp Windows, sisa/cache npm, temp render video, skrip diagnosa lama) agar disk C: tidak penuh. Hanya menghapus dari whitelist,
// lebih tua dari batas umur, dan tidak dipakai proses hidup (lihat ob-core.mjs). Laporan: workspace/agent/ob/status.json + reports/ob/LAPORAN-OB.md.
// Pemakaian: node scripts/ob/ob.mjs --watch   |   --once   |   --dry-run (hanya menampilkan rencana)
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, statfsSync, writeFileSync, lstatSync } from 'node:fs';
import { spawnSync, execFile } from 'node:child_process';
import { readJsonSafe, writeJsonAtomic } from '../safe-json.mjs';
import { writeHeartbeat, acquireLock, releaseLock } from '../heartbeat.mjs';
import { guardCaches } from './cache-guard.mjs';
import { buildRules, selectDeletions, summarize, shouldClean, fmtBytes, isSafeTarget } from './ob-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'workspace', 'agent', 'ob');
const STATUS_FILE = path.join(DIR, 'status.json');
const HISTORY_FILE = path.join(DIR, 'history.json');
const REPORT_MD = path.join(ROOT, 'reports', 'ob', 'LAPORAN-OB.md');
const LOG = path.join(ROOT, 'reports', 'ob.log');
const a = process.argv.slice(2);
const DRY = a.includes('--dry-run');
const log = (m) => { const l = `${new Date().toISOString()} ${m}`; console.log(l); try { mkdirSync(path.dirname(LOG), { recursive: true }); appendFileSync(LOG, l + '\n'); } catch { /* log gagal tidak boleh menjatuhkan OB */ } };

const freeOf = (p) => { try { const s = statfsSync(p); return Number(s.bavail) * Number(s.bsize); } catch { return null; } };
const VIDEO_TMP = process.env.VIDEO_HOME ? path.join(process.env.VIDEO_HOME, 'tmp') : 'D:\\Video-Agent\\tmp';
const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');

/** Baris perintah semua proses hidup (huruf kecil): berkas yang disebut di sini sedang dipakai. */
function busyText() {
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }'], { encoding: 'utf8', timeout: 20_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    return String(r.stdout ?? '').toLowerCase().replace(/\//g, '\\');
  } catch { return ''; }
}

/** Ukuran kira-kira sebuah item (dibatasi supaya tidak lama di disk penuh). */
function sizeOf(full, cap = 30_000) {
  let total = 0; let n = 0; const stack = [full];
  while (stack.length && n < cap) {
    const p = stack.pop();
    let st; try { st = lstatSync(p); } catch { continue; }
    n += 1;
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { try { for (const c of readdirSync(p)) stack.push(path.join(p, c)); } catch { /* terkunci */ } } else total += st.size;
  }
  return total;
}

const listChildren = (root) => { try { return readdirSync(root).map((name) => { const full = path.join(root, name); let m = 0; try { m = lstatSync(full).mtimeMs; } catch { /* hilang */ } return { name, full, mtimeMs: m }; }); } catch { return []; } };

export function runCleanup({ reason = 'manual', dry = DRY, nowMs = Date.now() } = {}) {
  const freeBefore = freeOf(localAppData) ?? 0;
  // Hanya folder npx yang jelas BUKAN paperclipai terpin yang boleh dihapus: dibaca dari package.json di dalamnya. Gagal baca = dipertahankan.
  // Dilindungi: paket yang dipakai AI Office (paperclipai terpin, hyperframes, playwright). Server MCP plugin Claude yang diunduh ulang berulang tidak dilindungi.
  const keepNpx = (name, full) => { try { return /paperclipai|hyperframes|playwright/i.test(readFileSync(path.join(full, 'package.json'), 'utf8')); } catch { return true; } };
  const ctx = { keepNpx, npmCache: existsSync('D:\\npm-cache') ? 'D:\\npm-cache' : undefined, tempDir: os.tmpdir(), localAppData, repoRoot: ROOT, videoTmp: VIDEO_TMP, megaDir: path.join(ROOT, 'workspace', 'agent', 'megaclass'), freeBytes: freeBefore, renderBusy: existsSync(path.join(path.dirname(VIDEO_TMP), 'render.lock')) };
  const rules = buildRules(ctx); const busy = busyText();
  const result = { at: nowMs, reason, dry, freeBefore, rules: [], errors: [], removedCount: 0 };
  for (const rule of rules) {
    const roots = [rule.root];
    const { remove, keep } = selectDeletions(rule, listChildren(rule.root), nowMs, busy, roots);
    const r = { id: rule.id, label: rule.label, removed: 0, bytes: 0, kept: keep.length, skipped: rule.skip ?? null };
    for (const c of remove) {
      if (!isSafeTarget(c.full, roots)) continue; // sabuk pengaman kedua
      const bytes = sizeOf(c.full);
      if (dry) { r.removed += 1; r.bytes += bytes; continue; }
      try { rmSync(c.full, { recursive: true, force: true, maxRetries: 1 }); if (!existsSync(c.full)) { r.removed += 1; r.bytes += bytes; } else result.errors.push(`${c.name}: terkunci/dipakai`); }
      catch (e) { result.errors.push(`${c.name}: ${String(e?.code ?? e?.message ?? e).slice(0, 60)}`); }
    }
    result.rules.push(r); result.removedCount += r.removed;
  }
  result.freeAfter = freeOf(localAppData) ?? freeBefore;
  result.freedBytes = result.rules.reduce((s, r) => s + r.bytes, 0);
  result.summary = summarize(result);
  result.errors = result.errors.slice(0, 8);
  return result;
}

function publish(result, extra = {}) {
  const prev = readJsonSafe(STATUS_FILE, {}) ?? {};
  const status = { ...prev, at: Date.now(), phase: 'idle', freeC: freeOf(localAppData), freeD: freeOf('D:\\'), ...extra, ...(result ? { lastRun: result } : {}) };
  mkdirSync(DIR, { recursive: true }); writeJsonAtomic(STATUS_FILE, status);
  if (result && !result.dry) {
    const hist = readJsonSafe(HISTORY_FILE, []) ?? []; hist.push({ at: result.at, reason: result.reason, freedBytes: result.freedBytes, removedCount: result.removedCount, freeBefore: result.freeBefore, freeAfter: result.freeAfter });
    writeJsonAtomic(HISTORY_FILE, hist.slice(-60));
    const lines = ['# Laporan OB (Office Boy)', '', `Terakhir bekerja: ${new Date(result.at).toLocaleString('id-ID')} (${result.reason})`, '', `**${result.summary}**`, '', '| Area | Dihapus | Ukuran | Dilewati |', '|---|---|---|---|', ...result.rules.map((r) => `| ${r.label} | ${r.removed} item | ${fmtBytes(r.bytes)} | ${r.skipped ?? r.kept + ' item (baru/dipakai)'} |`), '', result.errors.length ? `Tidak bisa dihapus (terkunci): ${result.errors.join('; ')}` : 'Tidak ada galat.', '', `Disk C: bebas ${fmtBytes(status.freeC ?? 0)}; D: bebas ${fmtBytes(status.freeD ?? 0)}.`];
    mkdirSync(path.dirname(REPORT_MD), { recursive: true }); writeFileSync(REPORT_MD, lines.join('\n') + '\n');
  }
  return status;
}

async function main() {
  if (a.includes('--once') || DRY) {
    const r = runCleanup({ reason: DRY ? 'uji coba (tanpa menghapus)' : 'manual' });
    publish(r); log(r.summary); for (const x of r.rules) log(`  ${x.label}: ${x.removed} item, ${fmtBytes(x.bytes)}${x.skipped ? ' (' + x.skipped + ')' : ''}`);
    return;
  }
  const lock = acquireLock(ROOT, 'ob'); if (!lock.ok) { console.error(`OB sudah berjalan (pid ${lock.pid})`); process.exit(2); }
  process.on('exit', () => releaseLock(lock.file));
  log('OB mulai bertugas');
  let lastEmergencyAt = 0;
  const tick = () => {
    const nowMs = Date.now(); const st = readJsonSafe(STATUS_FILE, {}) ?? {}; const free = freeOf(localAppData) ?? Infinity;
    const d = shouldClean({ nowMs, lastRunAt: st.lastRun?.at ?? 0, freeBytes: free, lastEmergencyAt });
    let ok = true; let error = null;
    try { guardCaches(log); } catch (e) { log('penjaga cache galat: ' + String(e?.message ?? e).slice(0, 100)); }
    try {
      if (d.go) {
        writeHeartbeat(ROOT, 'ob', { ok: true, busy: 'membersihkan', busyUntil: nowMs + 10 * 60_000 });
        publish(null, { phase: 'cleaning', thought: `Membersihkan: ${d.why}` });
        const r = runCleanup({ reason: d.why }); if (free < 3 * 1024 ** 3) lastEmergencyAt = nowMs;
        publish(r, { thought: r.summary }); log(r.summary);
      } else publish(null, { thought: st.lastRun ? st.lastRun.summary : 'Menunggu jadwal pembersihan harian' });
    } catch (e) { ok = false; error = String(e?.message ?? e).slice(0, 160); log('galat: ' + error); }
    writeHeartbeat(ROOT, 'ob', { ok, error, intervalMs: 300_000 });
  };
  tick(); setInterval(tick, 5 * 60_000);
  if (process.platform === 'win32') { reapHungTasklist(); setInterval(reapHungTasklist, 2 * 60_000); }
}

/** Penjaga RAM: tasklist.exe yang menggantung (>90 dtk; biasanya tasklist sehat selesai <1 dtk) menumpuk dari aplikasi lain (pernah 100+ proses, ±570 MB) dan membuat Paperclip mati kehabisan RAM.
 *  Hanya menutup tasklist.exe berumur lama; proses lain tidak pernah disentuh. */
let reaping = false; let reapFails = 0;
function reapHungTasklist() {
  if (reaping) return; reaping = true; // asinkron: PowerShell yang lambat saat RAM sempit tidak boleh memblokir OB atau tertimpa putaran berikutnya
  const script = "$n=0; Get-Process tasklist -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -lt (Get-Date).AddSeconds(-60) } | ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction Stop; $n++ } catch {} }; $n";
  try {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 90_000, windowsHide: true }, (err, stdout) => {
      reaping = false;
      if (err) { reapFails += 1; if (reapFails === 1 || reapFails % 10 === 0) log('penjaga RAM gagal (' + reapFails + 'x): ' + String(err.message ?? err).slice(0, 100)); return; }
      reapFails = 0; const n = Number(String(stdout ?? '').trim().split(' ').pop().trim()); if (Number.isFinite(n) && n > 0) log('penjaga RAM: ' + n + ' proses tasklist menggantung ditutup');
    });
  } catch { reaping = false; /* penjaga gagal tidak boleh mengganggu OB */ }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
