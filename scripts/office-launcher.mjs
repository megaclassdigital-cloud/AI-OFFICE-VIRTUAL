#!/usr/bin/env node
// office-launcher.mjs — pengawas seluruh stack AI Office: menyalakan, memastikan TERHUBUNG ke Paperclip, memulihkan yang putus, dan melapor.
// Urutan: Paperclip dulu (tunggu sehat) -> orkestrator + failover (butuh Paperclip) ; Office View (toleran, boleh lebih dulu).
// Tiap komponen diawasi lewat detak jantung dan probe nyata (bukan sekadar "proses hidup"); status ditulis ke workspace/launcher-status.json.
//
// Pemakaian:
//   node scripts/office-launcher.mjs [--no-open] [--port 3190] [--public]      jalankan pengawas (dipanggil AIOffice.exe)
//   node scripts/office-launcher.mjs --status                                 tampilkan status terakhir
//   node scripts/office-launcher.mjs --command shutdown|stop-now|open|restart [komponen]   kirim perintah ke pengawas yang berjalan
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import os from 'node:os';
import net from 'node:net';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateHealth, backoffMs, crashLoop, shouldRestart, summaryLine } from './connectivity.mjs';
import { readHeartbeat, acquireLock, releaseLock } from './heartbeat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const a = process.argv.slice(2);
const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
const API = (process.env.AAO_API_BASE ?? 'http://127.0.0.1:3177').replace(/\/+$/, '');
const PORT = Number(arg('--port', process.env.AAO_OFFICE_PORT ?? 3190));
const UI = `http://127.0.0.1:${PORT}`;
const PUBLIC = a.includes('--public');
const f = (...p) => path.join(ROOT, ...p);
const STATUS_FILE = f('workspace', 'launcher-status.json');
const COMMAND_FILE = f('workspace', 'launcher.command');
const SETTINGS_FILE = f('workspace', 'orchestrator-settings.json');
const LOG_FILE = f('reports', 'launcher.log');
const NODE = process.execPath;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NL = String.fromCharCode(10);

function log(m) { const l = `${new Date().toISOString()} ${m}`; try { mkdirSync(path.dirname(LOG_FILE), { recursive: true }); appendFileSync(LOG_FILE, l + NL); } catch { /* log gagal tidak boleh menjatuhkan pengawas */ } if (process.stdout.isTTY) console.log(l); }
const readJson = (file, d = null) => { try { return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
async function fetchJson(url, ms = 6000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' });
  const t = await r.text();
  try { return { status: r.status, ok: r.ok, data: JSON.parse(t) }; } catch { return { status: r.status, ok: r.ok, data: null }; }
}

// ───────── CLI ringan (tanpa menjalankan pengawas) ─────────
if (a.includes('--status')) {
  const s = readJson(STATUS_FILE);
  console.log(s ? JSON.stringify(s, null, 2) : 'Belum ada status: pengawas belum pernah berjalan.');
  process.exit(0);
}
if (a.includes('--command')) {
  const cmd = arg('--command');
  if (!['shutdown', 'stop-now', 'open', 'restart'].includes(cmd)) { console.error('perintah: shutdown | stop-now | open | restart [komponen]'); process.exit(64); }
  mkdirSync(path.dirname(COMMAND_FILE), { recursive: true });
  appendFileSync(COMMAND_FILE, JSON.stringify({ cmd, key: a[a.indexOf('--command') + 2] ?? null, at: Date.now() }) + NL); // antre: beberapa perintah beruntun semuanya dijalankan
  console.log(`Perintah "${cmd}" dikirim.`);
  process.exit(0);
}

// ───────── pengawas ─────────
const lock = acquireLock(ROOT, 'launcher');
if (!lock.ok) { console.error(`Pengawas lain sudah berjalan (pid ${lock.pid}).`); process.exit(3); }
process.on('exit', () => releaseLock(lock.file));

/** Monitor kedua dipasang hanya bila sudah dikonfigurasi di .env (nilai rahasia tidak dibaca di sini, hanya keberadaannya). */
function mirrorConfigured() {
  try {
    const t = readFileSync(path.join(ROOT, '.env'), 'utf8');
    return /^MIRROR_URL=\S+/m.test(t) && /^MIRROR_INGEST_SECRET=\S+/m.test(t);
  } catch { return false; }
}

/** Mega Class (ADR-0007): orkestrator dan publisher ikut menyala HANYA bila berkas workspace/agent/megaclass/autostart ada (owner menyalakan). Publisher tetap dijeda secara bawaan dan butuh approval owner. */
const megaAutostart = () => existsSync(path.join(ROOT, 'workspace', 'agent', 'megaclass', 'autostart'));

/** Definisi komponen. needsPaperclip: baru dinyalakan setelah Paperclip terbukti sehat (menghindari kegagalan awal). */
const DEFS = [
  { key: 'office-view', label: 'Office View', needsPaperclip: false, match: 'apps/office-view/server.mjs', args: ['apps/office-view/server.mjs', '--port', String(PORT), '--paperclip', API, '--enable-talk', '--enable-owner', ...(PUBLIC ? ['--public'] : [])] },
  { key: 'orchestrator', label: 'Orkestrator', needsPaperclip: true, match: 'scripts/orchestrator.mjs', args: ['scripts/orchestrator.mjs', '--watch'] },
  { key: 'failover', label: 'Failover model', needsPaperclip: true, match: 'scripts/manager-failover.mjs', exclude: '--division', args: ['scripts/manager-failover.mjs', '--watch'] },
  // Admin Publikasi (ADR-0005): kode tanpa LLM; hanya membaca berkas approval, jadi tidak butuh Paperclip. Mode dry-run/live diatur di workspace/agent/autopost/settings.json.
  { key: 'autopost', label: 'Admin Publikasi', needsPaperclip: false, deferBoot: true, match: 'scripts/autopost/worker.mjs', args: ['scripts/autopost/worker.mjs', '--watch'] },
  // OB (Office Boy): kode tanpa LLM, membersihkan temp/cache yang tidak terpakai tiap hari (dan saat disk C: menipis). Laporan: workspace/agent/ob/status.json.
  { key: 'ob', label: 'OB (kebersihan)', needsPaperclip: false, deferBoot: true, match: 'scripts/ob/ob.mjs', args: ['scripts/ob/ob.mjs', '--watch'] },
  ...(megaAutostart() ? [
    { key: 'mega-orchestrator', label: 'Orkestrator Mega Class', needsPaperclip: true, match: 'scripts/megaclass/orchestrator.mjs', args: ['scripts/megaclass/orchestrator.mjs', '--watch'] },
    // Model cadangan Mega (sama seperti EdukasiAI, tetapi rantai divisions/megaclassdigital/agent-models.json dan state terpisah).
    { key: 'mega-failover', label: 'Failover model Mega', needsPaperclip: true, match: '--division megaclassdigital', args: ['scripts/manager-failover.mjs', '--division', 'megaclassdigital', '--watch'] },
    { key: 'mega-publisher', label: 'Publisher Mega Class', needsPaperclip: false, deferBoot: true, match: 'scripts/megaclass/publish.mjs', args: ['scripts/megaclass/publish.mjs', '--watch'] },
  ] : []),
  // Divisi Marketing (17 Nov 2026): penggerak artikel (kode; satu tugas per waktu, hanya saat RAM cukup) + model cadangan lintas penyedia.
  { key: 'marketing-orchestrator', label: 'Penggerak Marketing', needsPaperclip: true, match: 'scripts/marketing/orchestrator.mjs', args: ['scripts/marketing/orchestrator.mjs'] },
  { key: 'marketing-failover', label: 'Failover model Marketing', needsPaperclip: true, match: '--division marketing', args: ['scripts/manager-failover.mjs', '--division', 'marketing', '--watch'] },
  // Monitor kedua (Vercel): hanya dipasang bila MIRROR_URL dan MIRROR_INGEST_SECRET ada di .env. Hanya membaca, berprioritas rendah, dan menunda diri saat RAM menipis.
  ...(mirrorConfigured() ? [{ key: 'mirror', label: 'Monitor Vercel', needsPaperclip: false, deferBoot: true, match: 'scripts/mirror-publisher.mjs', args: ['scripts/mirror-publisher.mjs', '--watch'] }] : []),
];
const comp = new Map(DEFS.map((d) => [d.key, { def: d, child: null, pid: null, adopted: false, restarts: [], nextStartAt: 0, badSince: null, failed: false }]));
let pcMisses = 0; let lastGoodPaperclip = null;
/** Port terbuka = prosesnya masih ada (mungkin hanya lambat): jangan pernah meluncurkan Paperclip kedua. */
const tcpOpen = (port) => new Promise((resolve) => { const s = net.connect({ host: '127.0.0.1', port, timeout: 2000 }); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); s.once('timeout', () => { s.destroy(); resolve(false); }); });
let stopping = false; let paperclipRestartAt = 0; let paperclipDownSince = null; let opened = false; const startedAt = Date.now();
// Paperclip butuh beberapa menit untuk start (pemulihan Postgres tertanam); jangan diluncurkan ulang selama masa tunggu ini.
const PAPERCLIP_STARTUP_GRACE_MS = 8 * 60_000;
const STARTUP_WARMUP_MS = 90_000;
const LOW_MEMORY_MB = 700; // laptop owner 7,9 GB: di bawah ini Paperclip/agent melambat dan timeout; tray memberi peringatan
const PAPERCLIP_HUNG_MS = 30 * 60_000;
const EMBEDDED_DB_PORT = Number(process.env.PAPERCLIP_DB_PORT ?? 54329); // Postgres tertanam Paperclip
let slowLogAt = 0;
const bootMarks = new Set(); // garis waktu boot: tiap tahap dicatat sekali, supaya lambatnya start bisa diukur dan bukan ditebak
function bootMark(name, extra = '') { if (bootMarks.has(name)) return; bootMarks.add(name); log(`BOOT +${Math.round((Date.now() - startedAt) / 1000)}s ${name}${extra ? ' ' + extra : ''}`); }
let pluginBadSince = null; let pluginRepairAt = 0;

/** Proses node yang sudah berjalan (mis. dinyalakan manual): diadopsi, bukan digandakan. */
function listNodeProcs() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"], { encoding: 'utf8', timeout: 25_000, windowsHide: true });
    const j = JSON.parse(out || '[]');
    return (Array.isArray(j) ? j : [j]).filter((x) => x?.CommandLine).map((x) => ({ pid: x.ProcessId, cmd: String(x.CommandLine).replace(/\\/g, '/') }));
  } catch { return []; }
}
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function rotateLog(file) { try { if (existsSync(file) && statSync(file).size > 5 * 1024 * 1024) truncateSync(file, 0); } catch { /* abaikan */ } }
function spawnComponent(c) {
  mkdirSync(f('reports'), { recursive: true });
  const outFile = f('reports', `${c.def.key}.out.log`);
  rotateLog(outFile);
  const fd = openSync(outFile, 'a');
  const child = spawn(NODE, c.def.args, { cwd: ROOT, windowsHide: true, stdio: ['ignore', fd, fd], env: { ...process.env, AAO_API_BASE: API } });
  closeSync(fd);
  c.child = child; c.pid = child.pid; c.adopted = false; c.badSince = null; c.startedAt = Date.now();
  c.restarts.push(Date.now()); c.restarts = c.restarts.filter((t) => Date.now() - t < 10 * 60_000);
  log(`${c.def.label} dinyalakan (pid ${child.pid})`);
  child.on('exit', (code) => {
    log(`${c.def.label} berhenti (kode ${code})`);
    c.child = null; c.pid = null;
    c.nextStartAt = Date.now() + backoffMs(Math.max(0, c.restarts.filter((t) => Date.now() - t < 5 * 60_000).length - 1));
  });
}
const isAlive = (c) => (c.child ? c.child.exitCode === null : c.pid ? pidAlive(c.pid) : false);
function killComponent(c) {
  try { if (c.child) c.child.kill(); else if (c.pid) process.kill(c.pid); } catch { /* sudah mati */ }
  c.child = null; c.pid = null; c.adopted = false;
}

/** Hentikan SEMUA proses server Paperclip (lewat skrip resmi) sebelum menyalakan ulang, supaya tidak pernah ada dua server berebut satu database. */
function stopPaperclipProcs() {
  try { spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f('scripts', 'start-paperclip.ps1'), '-Stop'], { cwd: ROOT, windowsHide: true, timeout: 60_000 }); } catch { /* abaikan */ }
}
const countPaperclipServers = () => listNodeProcs().filter((p) => /paperclipai[\/]+dist/.test(p.cmd)).length;

function startPaperclip(why) {
  log(`Menyalakan Paperclip (${why})`);
  paperclipRestartAt = Date.now();
  // Terbukti (Fase 0): Paperclip mati bila diluncurkan sebagai anak langsung; harus proses PowerShell tersembunyi terpisah lewat Start-Process.
  const script = f('scripts', 'start-paperclip.ps1').replace(/'/g, "''");
  const cmd = `Start-Process -WindowStyle Hidden -FilePath powershell.exe -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','${script}'`;
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  p.on('error', (e) => log(`Gagal menyalakan Paperclip: ${e.message}`));
  p.unref();
}

// Detak jantung milik proses yang sudah mati (sesi sebelumnya) tidak boleh terbaca sebagai "hidup".
const liveHeartbeat = (key, alive) => {
  const h = readHeartbeat(ROOT, key); if (!h) return h;
  if (!alive[key] && h.pid !== undefined && !pidAlive(h.pid)) return null;
  // Proses baru dinyalakan tetapi belum berdetak: detak di berkas milik sesi sebelumnya, bukan bukti macet (dulu terbaca "macet 3000 dtk" tepat setelah start).
  const c = comp.get(key); if (alive[key] && c?.startedAt && h.at < c.startedAt) return null;
  return h;
};

// ───────── probe ─────────
async function probe() {
  const nowMs = Date.now();
  let paperclip = { reachable: false };
  // Lag sesaat (PC berat) jangan langsung dihitung putus: 12 dtk per percobaan, dan 2 kegagalan beruntun masih memakai hasil terakhir yang baik.
  try { const r = await fetchJson(`${API}/api/health`, 12000); if (r.data) { paperclip = { reachable: true, status: r.data.status, version: r.data.version }; pcMisses = 0; lastGoodPaperclip = paperclip; } else pcMisses++; } catch { pcMisses++; }
  if (!paperclip.reachable && pcMisses < 3 && lastGoodPaperclip) paperclip = lastGoodPaperclip;
  const pcOk = paperclip.reachable && paperclip.status === 'ok';

  let plugin = { ready: null }; let agents = { count: null, expected: 6 };
  if (pcOk) {
    try {
      const r = await fetchJson(`${API}/api/plugins`, 6000);
      const list = Array.isArray(r.data) ? r.data : r.data?.plugins ?? null;
      if (list) { const p = list.find((x) => JSON.stringify(x).includes('aao-approval-gate')); plugin = { ready: p ? /ready/i.test(JSON.stringify(p.status ?? p.state ?? p)) : false }; }
    } catch { plugin = { ready: null }; }
    try {
      const cs = (await fetchJson(`${API}/api/companies`, 6000)).data ?? [];
      const co = cs.find((c) => /edukasi/i.test(c.name) && !/mega\s*class/i.test(c.name));
      if (co) agents = { count: ((await fetchJson(`${API}/api/companies/${co.id}/agents`, 6000)).data ?? []).length, expected: 6 };
    } catch { agents = { count: null, expected: 6 }; }
  }

  let officeView = { reachable: false, connected: null };
  try { const r = await fetchJson(`${UI}/api/status`, 5000); if (r.data) officeView = { reachable: true, connected: r.data.connected }; } catch { /* UI belum menjawab */ }

  const alive = { orchestrator: isAlive(comp.get('orchestrator')), failover: isAlive(comp.get('failover')), autopost: isAlive(comp.get('autopost')) };
  return { pcOk, input: { nowMs, paperclip, plugin, agents, officeView, orchestrator: liveHeartbeat('orchestrator', alive), failover: liveHeartbeat('failover', alive), autopost: liveHeartbeat('autopost', alive), alive } };
}

let lastStatusSig = '';
function writeStatus(health, extra) {
  const settings = readJson(SETTINGS_FILE, {});
  const freeMB = Math.round(os.freemem() / 1048576);
  const status = { at: Date.now(), startedAt, paperclipStartedAt: paperclipRestartAt || null, pid: process.pid, ui: UI, public: PUBLIC, memoryFreeMB: freeMB, lowMemory: freeMB < LOW_MEMORY_MB, overall: health.overall, summary: summaryLine({ ...health, paused: settings.paused === true }), paused: settings.paused === true, components: health.components.map((c) => ({ ...c, restarts: comp.get(c.key)?.restarts.length ?? 0, pid: comp.get(c.key)?.pid ?? null })), problems: health.problems, ...extra };
  try { mkdirSync(path.dirname(STATUS_FILE), { recursive: true }); writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2) + NL); } catch { /* abaikan */ }
  const sig = `${health.overall}|${health.problems.join(';')}`;
  if (sig !== lastStatusSig) { log(`status: ${status.summary}${health.problems.length ? ' — ' + health.problems.join(' | ') : ''}`); lastStatusSig = sig; }
}

// ───────── perintah dari tray ─────────
async function runningAgents() {
  try {
    const cs = (await fetchJson(`${API}/api/companies`, 6000)).data ?? [];
    const co = cs.find((c) => /edukasi/i.test(c.name) && !/mega\s*class/i.test(c.name));
    const list = (await fetchJson(`${API}/api/companies/${co.id}/agents`, 6000)).data;
    if (!Array.isArray(list)) return null;
    return list.filter((x) => x.status === 'running').map((x) => x.name);
  } catch { return (await tcpOpen(3177)) ? null : []; } // port terbuka tetapi tidak menjawab = lambat, belum tentu kering (null); port tertutup = Paperclip tidak berjalan, tidak ada agen yang bisa bekerja
}
function setPaused(v) { const s = readJson(SETTINGS_FILE, {}); s.paused = v; mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true }); writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2) + NL); }

/** Pekerjaan kode yang TIDAK boleh dipotong di tengah (render, finalisasi, ambil aset, memposting): ditandai komponen lewat detak jantung (busy + busyUntil). */
function busyWork() {
  const out = [];
  for (const [name, label] of [['orchestrator', 'Orkestrator'], ['autopost', 'Admin Publikasi']]) {
    const hb = readHeartbeat(ROOT, name);
    if (hb?.busy && Number(hb.busyUntil) > Date.now()) out.push(label + ': ' + hb.busy);
  }
  return out;
}
/**
 * Matikan aman: jeda (tidak ada pekerjaan/brief baru, jam dibekukan), hentikan Admin Publikasi begitu TIDAK sedang memposting (jangan pernah memotong posting),
 * tunggu agen yang berjalan dan pekerjaan kode (render/finalisasi/ambil aset) selesai (maks 20 menit), lalu hentikan semuanya. Status "safeToClose" ditulis
 * 10 detik SEBELUM proses mati supaya UI sempat menampilkan "aman ditutup". Aksi Windows (matikan/tidur) hanya bila diminta owner di away.json.
 */
/** Perintah "cancel-shutdown" (tombol Batalkan/Lanjutkan di UI) selama pengeringan: dibaca di sini karena siklus utama tertahan oleh safeShutdown. Baris lain tetap untuk handleCommand. */
function takeCancelRequest() {
  let raw; try { raw = readFileSync(COMMAND_FILE, 'utf8'); } catch { return false; }
  const lines = raw.split(/\r?\n/).filter(Boolean); let cancel = false; const rest = [];
  for (const l of lines) { let c = null; try { c = JSON.parse(l); } catch { /* baris rusak dibuang */ } if (c?.cmd === 'cancel-shutdown') cancel = true; else if (c) rest.push(l); }
  if (cancel) { try { if (rest.length) writeFileSync(COMMAND_FILE, rest.join(NL) + NL); else unlinkSync(COMMAND_FILE); } catch { /* abaikan */ } }
  return cancel;
}
async function safeShutdown() {
  stopping = true;
  const awayRec = readJson(f('workspace', 'away.json'), null);
  const power = awayRec?.power ?? null;
  // park (bawaan): jeda + kosongkan agen, Paperclip/UI/pengawas TETAP HIDUP; full atau matikan Windows: seluruh stack dihentikan.
  const park = (awayRec?.mode ?? 'park') !== 'full' && power !== 'shutdown';
  log(park ? 'Jeda aman: menunggu agent/pekerjaan yang sedang berjalan (Paperclip tetap hidup)' : 'Mematikan dengan aman: jeda dan menunggu agent/pekerjaan yang sedang berjalan');
  setPaused(true);
  const t0 = Date.now();
  let timedOut = false;
  for (;;) {
    const run = await runningAgents();
    const busy = busyWork();
    // Admin Publikasi yang tidak sedang memposting dihentikan lebih dulu supaya tidak memulai posting baru selama menunggu.
    if (!park) { const ap = comp.get('autopost'); if (ap && !busy.some((b) => b.startsWith('Admin Publikasi'))) killComponent(ap); }
    const waiting = [...(run === null ? ['Membaca status agen…'] : run), ...busy]; // daftar agen tidak terbaca = belum tentu kering: tetap menunggu (sampai batas waktu)
    if (takeCancelRequest()) {
      // Owner membatalkan sebelum selesai: lanjutkan seperti biasa (komponen yang sempat dihentikan dinyalakan lagi oleh siklus pengawas).
      setPaused(false); try { unlinkSync(f('workspace', 'away.json')); } catch { /* tidak ada */ }
      stopping = false; log('Mematikan aman DIBATALKAN owner: pekerjaan dilanjutkan');
      writeStatus(evaluateHealth((await probe()).input), { shutting: false });
      return;
    }
    writeStatus(evaluateHealth((await probe()).input), { shutting: true, waiting, safeToClose: false });
    if (!waiting.length) break;
    if (Date.now() - t0 > 20 * 60_000) { timedOut = true; break; }
    await sleep(5000);
  }
  if (park) {
    // Selesai dikosongkan: tetap menyala dan terjeda. UI memperlihatkan spanduk + tombol "Lanjut kerja" (langsung jalan, tanpa boot Paperclip).
    log(timedOut ? 'Batas tunggu 20 menit habis; tetap dijeda (Paperclip tetap hidup)' : 'Semua pekerjaan selesai; dijeda (Paperclip dan UI tetap hidup)');
    stopping = false;
    writeStatus(evaluateHealth((await probe()).input), { shutting: false, parked: true, timedOut });
    if (power === 'sleep') { await sleep(10_000); try { spawnSync('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], { windowsHide: true, timeout: 15_000 }); } catch { /* abaikan */ } }
    return;
  }
  log(timedOut ? 'Batas tunggu 20 menit habis; tetap dimatikan' : 'Semua pekerjaan selesai; aman dimatikan');
  writeStatus(evaluateHealth((await probe()).input), { shutting: true, waiting: [], safeToClose: true, timedOut });
  await sleep(10_000);
  stopAll(true, readJson(f('workspace', 'away.json'), null)?.power ?? null);
}
function stopAll(stopPaperclipToo, power = null) {
  stopping = true;
  for (const c of comp.values()) killComponent(c);
  if (stopPaperclipToo) { try { spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f('scripts', 'start-paperclip.ps1'), '-Stop'], { cwd: ROOT, windowsHide: true, timeout: 60_000 }); } catch { /* abaikan */ } }
  try { writeFileSync(STATUS_FILE, JSON.stringify({ at: Date.now(), overall: 'mati', summary: 'Dimatikan', components: [], problems: [], paused: readJson(SETTINGS_FILE, {}).paused === true }, null, 2) + NL); } catch { /* abaikan */ }
  log('Semua dihentikan');
  // Aksi Windows atas permintaan owner (tombol "Matikan aman"): 45 detik untuk membatalkan (shutdown /a). Tidur memakai SetSuspendState.
  if (power === 'shutdown') { try { spawnSync('shutdown', ['/s', '/t', '45', '/c', 'AI Office: mode pergi. Batalkan dengan: shutdown /a'], { windowsHide: true, timeout: 15_000 }); log('Windows akan mati dalam 45 detik (shutdown /a untuk membatalkan)'); } catch { /* abaikan */ } }
  else if (power === 'sleep') { try { spawnSync('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], { windowsHide: true, timeout: 15_000 }); } catch { /* abaikan */ } }
  process.exit(0);
}
async function handleCommand() {
  let raw; try { raw = readFileSync(COMMAND_FILE, 'utf8'); } catch { return; }
  try { unlinkSync(COMMAND_FILE); } catch { /* sudah hilang */ }
  for (const line of raw.split(/\r?\n/).filter(Boolean)) { let c = null; try { c = JSON.parse(line); } catch { continue; } await runCommand(c); }
}
async function runCommand(c) {
  log(`perintah dari tray: ${c.cmd}${c.key ? ' ' + c.key : ''}`);
  if (c.cmd === 'open') spawn('cmd', ['/c', 'start', '', UI], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else if (c.cmd === 'restart') { const x = c.key ? comp.get(c.key) : null; if (x) { killComponent(x); x.nextStartAt = 0; x.failed = false; } else if (c.key === 'paperclip') {
    const booting = Date.now() - paperclipRestartAt < PAPERCLIP_STARTUP_GRACE_MS && paperclipDownSince !== null;
    if (booting) { log('perintah restart Paperclip DIABAIKAN: Paperclip masih memulai (boot dingin 6-8 menit; ' + Math.round((Date.now() - paperclipRestartAt) / 60_000) + ' menit berlalu). Restart akan mengulang dari nol.'); }
    else { stopPaperclipProcs(); startPaperclip('perintah owner'); }
  } }
  else if (c.cmd === 'stop-now') stopAll(false);
  else if (c.cmd === 'shutdown') await safeShutdown();
}

// ───────── siklus utama ─────────
let lastCycleAt = Date.now(); // AKHIR siklus terakhir
async function cycle() { try { await cycleInner(); } finally { lastCycleAt = Date.now(); } }
async function cycleInner() {
  const nowMs = Date.now();
  // Bangun dari tidur/standby: selang siklus >45 dtk (normalnya 5 dtk). Semua koneksi lama basi; beri masa pemanasan dan jangan menilai komponen gagal
  // atau meluncurkan ulang Paperclip karena jam melompat.
  if (nowMs - lastCycleAt > 45_000) {
    log('Laptop bangun dari tidur/standby (selang ' + Math.round((nowMs - lastCycleAt) / 1000) + ' dtk): menyegarkan koneksi, masa pemanasan dimulai');
    // Jangan memperpendek masa tunggu boot Paperclip yang SEDANG berjalan (boot dingin 6-8 menit): hanya bila start terakhir sudah lama.
    pcMisses = 0; paperclipDownSince = null; paperclipRestartAt = Math.max(paperclipRestartAt, nowMs - PAPERCLIP_STARTUP_GRACE_MS + 120_000);
    for (const c of comp.values()) { c.badSince = null; if (isAlive(c)) c.startedAt = nowMs; }
  }
  const { pcOk, input } = await probe();
  const health = evaluateHealth(input);
  if (input.paperclip.reachable) bootMark('paperclip-menjawab', `status=${input.paperclip.status}`);
  if (pcOk) bootMark('paperclip-siap');
  if (input.officeView.reachable && input.officeView.connected) bootMark('office-view-terhubung');
  if (input.plugin.ready) bootMark('plugin-siap');
  if (input.orchestrator && input.orchestrator.at >= (comp.get('orchestrator')?.startedAt ?? 0)) bootMark('orkestrator-berdetak');

  // Paperclip: bila tidak terjangkau cukup lama, nyalakan ulang (dengan jeda agar tidak berulang-ulang).
  if (!input.paperclip.reachable) {
    paperclipDownSince ??= nowMs;
    if (nowMs - paperclipDownSince > 30_000 && nowMs - paperclipRestartAt > 60_000 && countPaperclipServers() > 1) { log('Terdeteksi lebih dari satu server Paperclip (berebut database): semua dihentikan, lalu dinyalakan satu'); stopPaperclipProcs(); startPaperclip('duplikat dibersihkan'); return; }
    if (nowMs - paperclipDownSince > 30_000 && nowMs - paperclipRestartAt > PAPERCLIP_STARTUP_GRACE_MS) {
      const procs = listNodeProcs().filter((p) => /paperclipai/.test(p.cmd));
      if (await tcpOpen(3177)) { if (nowMs - slowLogAt > 300_000) { slowLogAt = nowMs; log('Paperclip lambat tetapi prosesnya hidup (port 3177 terbuka): tidak diluncurkan ulang'); } }
      // Database internal (embedded Postgres) yang mati setelah laptop tidur membuat server Paperclip tidak pernah membuka port. Port DB tertutup di luar masa
      // tenggang = DB sudah mati (bukan sedang memulihkan diri; saat pulih, port DB sudah terbuka): jangan tunggu sampai PAPERCLIP_HUNG_MS, langsung nyalakan ulang.
      else if (procs.length && nowMs - paperclipRestartAt < PAPERCLIP_HUNG_MS && (await tcpOpen(EMBEDDED_DB_PORT))) {
        // Proses Paperclip ADA tetapi belum membuka port: masih memulai (pemulihan database bisa lama setelah laptop tidur). Meluncurkan lagi hanya menumpuk proses yang berebut database.
        if (nowMs - slowLogAt > 300_000) { slowLogAt = nowMs; log('Paperclip masih memulai (proses ada, port belum terbuka): menunggu, tidak diluncurkan ulang'); }
      } else {
        if (procs.length) { log('Paperclip macet (port tidak terbuka; database internal mati atau >' + Math.round(PAPERCLIP_HUNG_MS / 60_000) + ' menit): dihentikan lalu dinyalakan ulang'); try { spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f('scripts', 'start-paperclip.ps1'), '-Stop'], { cwd: ROOT, windowsHide: true, timeout: 60_000 }); } catch { /* lanjut menyalakan */ } }
        startPaperclip('tidak terjangkau');
      }
    }
  } else paperclipDownSince = null;

  // Komponen: nyalakan yang belum berjalan, pulihkan yang mati/tidak terhubung.
  // Plugin approval-gate sering berstatus error setelah boot dingin (RPC initialize 15 dtk habis saat mesin sibuk). start-paperclip.ps1 yang dijalankan saat
  // Paperclip sudah sehat hanya memperbaiki plugin (`plugin enable`), tanpa menyalakan ulang server. Dilakukan otomatis, maks sekali per 5 menit.
  const pluginState = health.components.find((x) => x.key === 'plugin')?.state;
  if (pcOk && pluginState && pluginState !== 'ok' && pluginState !== 'mulai') {
    pluginBadSince ??= nowMs;
    if (nowMs - pluginBadSince > 20_000 && nowMs - pluginRepairAt > 45_000) {
      pluginRepairAt = nowMs; log('Plugin approval-gate belum siap >20 dtk: memperbaiki lewat plugin enable');
      // Panggilan API langsung: jalur skrip PowerShell terbukti gagal diam-diam di konteks login asli (17 Nov 2026: 7 percobaan tanpa hasil). Hasil dicatat ke log.
      (async () => { try { const r = await fetch(`${API}/api/plugins/aao-approval-gate/enable`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(90_000) }); log(`plugin enable via API: HTTP ${r.status}`); } catch (e) { log('plugin enable via API gagal: ' + String(e?.message ?? e).slice(0, 120)); } })();
    }
  } else pluginBadSince = null;
  const procsOnce = { list: null };
  for (const c of comp.values()) {
    const h = health.components.find((x) => x.key === c.def.key) ?? { state: 'ok' }; // komponen tanpa penilaian kesehatan (mis. mirror): cukup dijaga agar hidup
    const alive = isAlive(c);
    if (h.state === 'ok' || h.state === 'mulai') c.badSince = null; else c.badSince ??= nowMs;
    if (stopping) continue;
    if (c.def.needsPaperclip && !pcOk) continue; // tunggu Paperclip sehat dulu
    // Boot dingin: layanan sampingan (tanpa LLM) menunggu Paperclip sehat agar tidak berebut disk/RAM; batas 15 menit supaya tidak tertahan selamanya.
    if (c.def.deferBoot && !c.startedAt && !pcOk && process.uptime() < 900) continue;
    if (!alive) {
      if (crashLoop(c.restarts, nowMs)) { if (!c.failed) { c.failed = true; log(`${c.def.label}: terlalu sering berhenti; pemulihan otomatis dihentikan (butuh perhatian)`); } continue; }
      if (nowMs < c.nextStartAt) continue;
      procsOnce.list ??= listNodeProcs();
      const existing = procsOnce.list.find((p) => p.cmd.includes(c.def.match) && !(c.def.exclude && p.cmd.includes(c.def.exclude)) && p.cmd.includes(ROOT.replace(/\\/g, '/')) !== false);
      if (existing && pidAlive(existing.pid)) { c.pid = existing.pid; c.adopted = true; log(`${c.def.label}: memakai proses yang sudah berjalan (pid ${existing.pid})`); continue; }
      spawnComponent(c);
      continue;
    }
    // Masa pemanasan: komponen yang baru dinyalakan (apalagi saat PC berat) butuh waktu sebelum menjawab; jangan dibunuh karena belum menjawab.
    if (c.startedAt && nowMs - c.startedAt < STARTUP_WARMUP_MS && h.state !== 'ok') { c.badSince = null; continue; }
    // RAM tipis membuat detak komponen terlambat (event loop tersendat/paging), bukan komponen yang rusak; memulai ulang justru menambah beban (impor dingin) dan memicu rantai restart. Beri tenggang 5 menit.
    const d = shouldRestart({ state: h.state, sinceMs: c.badSince, nowMs, paperclipOk: pcOk, graceMs: os.freemem() / 1048576 < LOW_MEMORY_MB ? 300_000 : 60_000 });
    if (d.restart && !c.failed) { log(`${c.def.label}: dimulai ulang (${d.why})`); killComponent(c); c.nextStartAt = nowMs + 2000; }
  }

  writeStatus(health, { shutting: false });
  if (!opened && !a.includes('--no-open') && health.components.find((x) => x.key === 'office-view')?.state === 'ok') {
    opened = true; spawn('cmd', ['/c', 'start', '', UI], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
}

process.on('SIGINT', () => stopAll(false));
process.on('SIGTERM', () => stopAll(false));
log(`Pengawas dimulai (Paperclip ${API}, UI ${UI}${PUBLIC ? ', MODE PUBLIK' : ''})`);
const first = await fetchJson(`${API}/api/health`, 4000).catch(() => null);
if (!first?.data) startPaperclip('belum berjalan saat pengawas dimulai');
for (;;) {
  try { await cycle(); await handleCommand(); } catch (e) { log(`galat siklus: ${String(e?.message ?? e).slice(0, 160)}`); }
  await sleep(5000);
}
