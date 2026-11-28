#!/usr/bin/env node
// manager-failover.mjs — keeps EVERY agent on its best available model (chains in divisions/edukasiai/agent-models.json; Manager: ChatGPT -> Gemini -> Claude).
// Deterministic (no LLM). Only quota / rate-limit / auth failures trigger a switch; normal task failures never do.
// Usage: node scripts/manager-failover.mjs --status | --use <id> | --once | --watch [--interval 30] | --reset
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOffline, readNetworkState, isNetworkError } from './netcheck.mjs';
import { writeJsonAtomic, readJsonSafe } from './safe-json.mjs';
import { writeHeartbeat, waitForPaperclip, isConnectionError } from './heartbeat.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAIL_RE = /first-task|onboarding-assets|acpx_session_init_failed|ensure_session|internal error|unexpected server error|quota|rate.?limit|too many requests|\b429\b|exhausted|resource_exhausted|usage limit|limit reached|hit your (?:\w+ )?limit|reached your (?:\w+ )?limit|limit .{0,30}resets|billing|insufficient|credit|not logged in|login required|authentication required|failed to authenticate|oauth session expired|session expired and could not be refreshed|unauthori[sz]ed|\b401\b|token (has )?expired|overloaded|high demand|spikes in demand|capacity|terminal service failure|acpx_turn_failed|requests ending with a model turn are not supported|model.{0,40}(not found|not available|unavailable|does not exist)/i;

export const isFailoverError = (text) => FAIL_RE.test(String(text ?? ''));

/** Paperclip melaporkan galat adapter opencode/Gemini hanya sebagai "Adapter failed" (tanpa penyebab); kuota Gemini (RESOURCE_EXHAUSTED) cuma ada di log run (Mega, 11-12 Nov 2026: 62 dari 97 run Scriptwriter). */
export const isGenericAdapterFailure = (run) => run?.errorCode === 'adapter_failed' || /^s*adapter faileds*$/i.test(String(run?.error ?? ''));
/** Teks galat lengkap sebuah run: pesan + kode + (bila generik) ekor log yang memuat penyebab sebenarnya. */
export const runErrorText = (run, logTail = '') => `${run?.error ?? ''} ${run?.errorCode ?? ''} ${String(logTail ?? '').slice(-6000).replace(/\+"/g, '"')}`;

/** Index of the next entry after `current`, or null when the chain is exhausted. */
export const nextIndex = (chainLen, current) => (current + 1 < chainLen ? current + 1 : null);

/** Local calendar day key; quotas reset daily, so a new day is a reason to try the priority model again. */
export const dayKey = (ms, offsetMin = 420) => new Date(ms + offsetMin * 60_000).toISOString().slice(0, 10);

/** Never switch adapters while the Manager has a live run: exactly one model works at a time. */
export const isBusy = (runs) => runs.some((r) => ['queued', 'running'].includes(r.status));

/** True when a lock holder with this pid is still alive (single watcher guarantee). */
export function lockHeld(pid, alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } }) {
  return Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid);
}

/**
 * Kunci watcher dianggap hidup hanya bila PID-nya hidup DAN detaknya segar dan milik PID yang sama. Windows memakai ulang PID, jadi "PID hidup" saja membuat kunci basi
 * (PID 12900 milik proses lain) memblokir watcher baru selamanya dan membuatnya crash saat keluar (29 Okt 2026).
 */
export function lockIsLive({ lockPid, hbPid, hbAtMs, nowMs, alive, staleMs = 120_000 }) {
  return lockHeld(lockPid, alive) && hbPid === lockPid && Number.isFinite(hbAtMs) && nowMs - hbAtMs < staleMs;
}

export function shouldReset({ currentIdx, lastSwitchMs, nowMs }) {
  return currentIdx > 0 && dayKey(nowMs) !== dayKey(lastSwitchMs);
}

// ── Pergantian dua arah antar penyedia berlangganan (ChatGPT <-> Claude) tanpa bentrok (keputusan owner 2026-10-10) ──
export const HOUR_MS = 3_600_000;
const AUTH_RE = /not logged in|login required|authentication required|unauthori[sz]ed|invalid.*(token|credential)|please (log ?in|sign ?in)/i;
/** Lama sebuah entri diblokir setelah gagal: masalah login 12 jam (butuh owner), kuota/rate-limit 3 jam (jendela umum langganan). */
const RETRY_DELAY_RE = /retryDelay\W{1,12}([0-9]+(?:\.[0-9]+)?)s/i;
/** Codex menyebut tanggal pulih absolut ("try again at Dec 21st, 2026 11:27 AM"); tanpa dibaca, Codex yang mati dicoba lagi tiap 3 jam. */
const RESET_AT_RE = /try again at\s+([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MAX_DATED_BLOCK_MS = 7 * 24 * HOUR_MS; // dicoba lagi paling lambat mingguan (owner bisa menaikkan paket lebih awal)
const RESET_RE = /(?:try again|retry|resets?|available again)[^0-9]{0,25}([0-9]+(?:[.][0-9]+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
export function blockDurationMs(errText, nowMs = Date.now()) {
  const t = String(errText ?? '');
  if (AUTH_RE.test(t)) return 12 * HOUR_MS;
  const at = RESET_AT_RE.exec(t);
  if (at && MONTHS.includes(at[1].toLowerCase())) {
    const hour = (Number(at[4]) % 12) + (at[6].toUpperCase() === 'PM' ? 12 : 0);
    const until = new Date(Number(at[3]), MONTHS.indexOf(at[1].toLowerCase()), Number(at[2]), hour, Number(at[5])).getTime();
    if (until > nowMs) return Math.min(until - nowMs, MAX_DATED_BLOCK_MS) + 60_000;
  }
  const rd = RETRY_DELAY_RE.exec(t); // Google: "retryDelay":"84624s" = jatah harian habis; 19s = batas per menit
  if (rd) return Math.min(Math.max(Number(rd[1]) * 1000, 5 * 60_000), 24 * HOUR_MS) + 60_000;
  const m = RESET_RE.exec(t);
  if (m) { // pesan limit menyebut kapan pulih: pakai itu (dibatasi 5 menit - 24 jam) ditambah 1 menit
    const n = Number(m[1]); const ms = m[2].toLowerCase().startsWith('h') ? n * HOUR_MS : n * 60_000;
    return Math.min(Math.max(ms, 5 * 60_000), 24 * HOUR_MS) + 60_000;
  }
  return 3 * HOUR_MS;
}
/**
 * Limit langganan (Claude/Codex) berlaku untuk SEMUA model akun itu, bukan satu entri. Tanpa ini, rantai "claude -> claude-haiku" mencoba entri kedua yang pasti gagal juga,
 * dan agent berputar di penyedia yang sama (Manager tanpa work order, 27-29 Okt 2026). Pesan yang menyebut model tertentu (Sonnet/Opus) hanya memblokir entri itu.
 * Mengembalikan id entri yang harus diblokir bersama `cur`.
 */
const ACCOUNT_WIDE_RE = /weekly limit|usage limit|hit your (?:\w+ )?limit|reached your (?:\w+ )?limit|limit reached|5-hour limit|not logged in|login required|authentication required/i;
const MODEL_SPECIFIC_RE = /\b(sonnet|opus|haiku)\b[^.]{0,30}limit/i;
export function blockFamilyIds(chain, cur, errText) {
  const t = String(errText ?? '');
  const sub = ['claude_local', 'codex_local'].includes(cur.adapterType);
  if (!sub || !ACCOUNT_WIDE_RE.test(t) || MODEL_SPECIFIC_RE.test(t)) return [cur.id];
  return chain.filter((e) => e.adapterType === cur.adapterType).map((e) => e.id);
}
/**
 * Penjaga run liar untuk adapter Claude: tokens satu run tumbuh kuadratik terhadap jumlah giliran (konteks dikirim ulang tiap giliran). Batas di atas p90 giliran run SUKSES
 * (diukur dari log 4-29 Okt 2026: Researcher p90 96/maks 111, Verifier 48/63, QA 44/52, Copywriter 28/39, Manager 15/31), jadi hanya memotong putaran tak berujung.
 */
export const MAX_TURNS = { Researcher: 110, Verifier: 70, QA: 58, Copywriter: 45, Manager: 35 };
export const isBlocked = (blocked, id, nowMs) => (blocked?.[id] ?? 0) > nowMs;
export const pruneBlocked = (blocked = {}, nowMs) => Object.fromEntries(Object.entries(blocked).filter(([, until]) => until > nowMs));
const providerOf = (e) => e.provider ?? e.id;
/**
 * Entri pertama menurut urutan prioritas yang boleh dipakai: bukan yang baru gagal (exclude), tidak diblokir, dan tidak melanggar pengecualian bersama
 * (bila agent lain sedang memakai salah satu penyedia eksklusif, entri eksklusif penyedia lain tidak boleh dipilih).
 */
export function pickEntry({ chain, blocked = {}, nowMs, exclude = null, activeProviders = [], exclusive = [] }) {
  const usable = chain.filter((e) => e.id !== exclude && !isBlocked(blocked, e.id, nowMs));
  const lockedTo = activeProviders.find((p) => exclusive.includes(p));
  const allowed = lockedTo ? usable.filter((e) => !exclusive.includes(providerOf(e)) || providerOf(e) === lockedTo) : usable;
  return allowed[0] ?? null;
}
/** Kembali ke entri berprioritas lebih tinggi bila blokirnya sudah berakhir (hanya dipanggil saat agent menganggur). */
export function returnTarget({ chain, currentIdx, blocked, nowMs, activeProviders, exclusive }) {
  const best = pickEntry({ chain, blocked, nowMs, activeProviders, exclusive });
  const bi = best ? chain.findIndex((e) => e.id === best.id) : -1;
  return bi >= 0 && bi < currentIdx ? best : null;
}

/** Accept agent names as one shell argument or as multiple tokens before the next flag. */
export function resolveAgentName(args, names, fallback = 'Manager') {
  const i = args.indexOf('--agent');
  if (i < 0) return fallback;
  const rest = args.slice(i + 1);
  return [...names].sort((x, y) => y.length - x.length).find((name) =>
    rest[0] === name || rest.slice(0, name.split(/\s+/).length).join(' ') === name,
  ) ?? rest[0] ?? fallback;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

// Multi-agent: setiap agent di agent-models.json punya rantai modelnya sendiri; keadaan (kapan terakhir berpindah, entri aktif) per agent.
async function main() {
  const a = process.argv.slice(2);
  const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
  const API = arg('--api', 'http://127.0.0.1:3177/api');
  // --division <slug>: tiap divisi punya rantai model sendiri (divisions/<slug>/agent-models.json), state, log, kunci, dan detak sendiri. Bawaan: edukasiai (perilaku lama tidak berubah).
  const division = arg('--division', 'edukasiai');
  const sfx = division === 'edukasiai' ? '' : `-${division}`;
  const cfg = JSON.parse(readFileSync(path.join(ROOT, 'divisions', division, 'agent-models.json'), 'utf8'));
  const agentArg = (fallback = 'Manager') => resolveAgentName(a, Object.keys(cfg.agents), fallback);
  const stateFile = path.join(ROOT, 'workspace', `failover-state${sfx}.json`);
  const logFile = path.join(ROOT, 'reports', `failover${sfx}.log`);
  const readAll = () => readJsonSafe(stateFile, {});
  const readState = (name) => readAll()[name] ?? { switchedAtMs: 0, entry: null };
  const writeState = (name, st) => { const all = readAll(); all[name] = st; writeJsonAtomic(stateFile, all); };
  const log = (m) => { const l = `${new Date().toISOString()} ${m}`; console.log(l); mkdirSync(path.dirname(logFile), { recursive: true }); appendFileSync(logFile, l + '\n'); };

  const j = async (p, o, { allowError = false } = {}) => {
    const r = await fetch(API + p, o);
    const t = await r.text();
    let data;
    try { data = JSON.parse(t); } catch { data = t; }
    if (!r.ok && !allowError) throw new Error(`HTTP ${r.status} ${p}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    return data;
  };
  const jb = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) });
  if (!(await waitForPaperclip(API, { log, maxMs: a.includes('--watch') ? 20 * 60_000 : 0 })) && a.includes('--watch')) { log('Paperclip tidak siap dalam 20 menit; keluar agar pengawas memulai ulang'); process.exit(1); }
  const companyName = division === 'edukasiai' ? null : JSON.parse(readFileSync(path.join(ROOT, 'divisions', division, 'division.json'), 'utf8')).companyName;
  const company = (await j('/companies')).find((c) => (companyName ? c.name === companyName : /edukasi/i.test(c.name)));
  if (!company) throw new Error(`company untuk divisi ${division} tidak ditemukan`);
  const agentOf = async (name) => (await j(`/companies/${company.id}/agents`)).find((x) => x.name === name);
  const idxOf = (name, agent) => {
    const chain = cfg.agents[name];
    const byState = chain.findIndex((e) => e.id === readState(name).entry);
    if (byState >= 0) return byState;
    const byAdapter = chain.findIndex((e) => e.adapterType === agent.adapterType && (e.adapterConfig.model ?? null) === (agent.adapterConfig?.model ?? null));
    return byAdapter; // -1 = di luar rantai
  };

  const dotenv = () => {
    const f = path.join(ROOT, '.env');
    const m = new Map();
    if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split(/\r?\n/)) { const i = l.indexOf('='); if (i > 0) m.set(l.slice(0, i), l.slice(i + 1).trim()); }
    return m;
  };

  // opencode dipanggil lewat jalur absolut ke binernya: pencarian PATH di dalam run Paperclip terbukti gagal ("Command not found in PATH: opencode",
  // 16 Okt 2026) padahal PATH prosesnya benar. Adapter lain: kosongkan (null) agar tidak mewarisi command adapter sebelumnya.
  // Terbukti lewat endpoint test-environment: server Paperclip TIDAK dapat melihat folder %APPDATA%\npm sama sekali (folder, claude.cmd, opencode.exe: semuanya tak terlihat),
  // sedangkan %LOCALAPPDATA% dan D: terlihat. Karena itu dipakai SALINAN biner di %LOCALAPPDATA%\Programs\opencode-bin (disalin dari paket npm; perbarui bila opencode di-upgrade).
  // PENYEBAB SEBENARNYA (16 Okt 2026): aplikasi Claude adalah paket MSIX; instalasi npm global buatannya (claude, gemini, opencode) dan folder ms-playwright yang
  // dia ubah tersimpan di penyimpanan virtual paket itu. Proses yang menyala dari login Windows melihat disk ASLI tanpa semua itu. Karena itu CLI dipanggil dari
  // salinan di repo (tools\npm-global, di D:, tidak diredirect). Urutan: salinan repo, lalu salinan Programs, lalu lokasi npm biasa.
  const TOOLS_BIN = path.join(ROOT, 'tools', 'npm-global');
  const CLI_CANDIDATES = {
    opencode_local: [path.join(TOOLS_BIN, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe'), path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'opencode-bin', 'opencode.exe'), path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')],
    claude_local: [path.join(TOOLS_BIN, 'claude.cmd')],
  };
  const commandFor = (adapterType) => ((CLI_CANDIDATES[adapterType] ?? []).map((p) => p.split(path.sep).join('/')).find((p) => existsSync(p)) ?? null);

  async function apply(name, entry, why) {
    const agent = await agentOf(name);
    const live = (await j(`/companies/${company.id}/heartbeat-runs?limit=60`)).filter((r) => r.agentId === agent.id);
    if (isBusy(live) && !a.includes('--force')) { log(`ditunda: ${name} sedang menjalankan run, tidak ganti model ke ${entry.label}`); return false; }
    const base = { cwd: path.join(ROOT, 'workspace', 'agent'), timeoutSec: 1500, nonInteractivePermissions: 'deny', ...(entry.adapterType === 'claude_local' && MAX_TURNS[name] ? { maxTurnsPerRun: MAX_TURNS[name] } : { maxTurnsPerRun: null }) };
    const env = { ...(entry.adapterConfig.env ?? {}) };
    const de = dotenv();
    for (const spec of entry.envFromDotenv ?? []) { const [k, src = k] = spec.split('='); if (!de.has(src)) throw new Error(`${src} tidak ada di .env`); env[k] = de.get(src); }
    // PATCH menggabungkan config lama; kunci model dari adapter sebelumnya harus dikosongkan bila entri tidak menyebut model.
    const adapterConfig = { ...base, ...(entry.adapterConfig.model ? {} : { model: null }), ...entry.adapterConfig, env, command: commandFor(entry.adapterType) };
    await j(`/agents/${agent.id}`, jb('PATCH', { adapterType: entry.adapterType, adapterConfig }));
    await j(`/agents/${agent.id}/runtime-state/reset-session`, jb('POST', {})); // sesi lama harus dibersihkan sebelum failover dinyatakan selesai
    await j(`/agents/${agent.id}/resume`, jb('POST', {}));
    const confirmed = await j(`/agents/${agent.id}`);
    if (confirmed.adapterType !== entry.adapterType || (confirmed.adapterConfig?.model ?? null) !== (entry.adapterConfig.model ?? null)) throw new Error(`Konfigurasi failover ${name} belum terkonfirmasi oleh Hub`);
    writeState(name, { ...readState(name), switchedAtMs: Date.now(), entry: entry.id });
    log(`${name} -> ${entry.label} (${entry.adapterType}) — ${why}`);
    return true;
  }

  /** Penyedia eksklusif yang SEDANG dipakai agent lain (run aktif), supaya ChatGPT dan Claude tidak berjalan bersamaan. */
  async function activeProvidersExcept(name) {
    const out = new Set();
    const all = await j(`/companies/${company.id}/agents`);
    const runs = await j(`/companies/${company.id}/heartbeat-runs?limit=60`);
    for (const other of Object.keys(cfg.agents)) {
      if (other === name) continue;
      const ag = all.find((x) => x.name === other);
      if (!ag || !isBusy(runs.filter((r) => r.agentId === ag.id))) continue;
      const cur = cfg.agents[other][idxOf(other, ag)];
      if (cur) out.add(providerOf(cur));
    }
    return [...out];
  }

  async function once(name) {
    const chain = cfg.agents[name];
    const exclusive = cfg.exclusiveProviders ?? [];
    const agent = await agentOf(name);
    if (!agent) return;
    const idx = idxOf(name, agent);
    const nowMs = Date.now();
    let st = readState(name);
    st = { ...st, blocked: pruneBlocked(st.blocked, nowMs) };
    // Pemulihan setelah internet kembali: agent berstatus error karena galat jaringan di-resume otomatis (tanpa trigger tambahan).
    if (agent.status === 'error' && !isOffline(readNetworkState(path.join(ROOT, 'workspace', 'network-state.json')))) {
      const recent = (await j(`/companies/${company.id}/heartbeat-runs?limit=60`)).filter((r) => r.agentId === agent.id && r.status !== 'cancelled' && r.status !== 'scheduled_retry')[0];
      if (recent && isNetworkError(`${recent.error ?? ''} ${recent.errorCode ?? ''}`)) {
        await j(`/agents/${agent.id}/resume`, jb('POST', {}));
        log(`${name} dipulihkan otomatis setelah galat jaringan`);
        return;
      }
    }
    const allRuns = (await j(`/companies/${company.id}/heartbeat-runs?limit=60`)).filter((r) => r.agentId === agent.id);
    const busy = isBusy(allRuns);
    // Perbaikan otomatis: agen berstatus error yang menganggur di-resume paling sering tiap 5 menit, supaya satu run gagal tidak membuat divisi diam
    // (penyebab sebenarnya ditangani logika pindah model di bawah). Hanya untuk divisi non-bawaan agar perilaku EdukasiAI tidak berubah sampai terbukti efektif di Mega.
    if (division !== 'edukasiai' && agent.status === 'error' && !busy && nowMs - (st.repairedMs ?? 0) > 5 * 60_000) {
      await j(`/agents/${agent.id}/resume`, jb('POST', {})).catch(() => {});
      st = { ...st, repairedMs: nowMs }; writeState(name, st);
      log(`${name}: status error saat menganggur, di-resume otomatis`);
    }
    const activeProviders = await activeProvidersExcept(name);
    const cur = chain[idx];
    // TERKUNCI OLEH OWNER: tidak ada pindah otomatis (kuota, login, hari baru, kembali ke prioritas). Hanya memastikan model yang dikunci terpasang saat menganggur.
    if (st.pinned) {
      const pinnedIdx = chain.findIndex((e) => e.id === st.pinned);
      if (pinnedIdx < 0) { writeState(name, { ...st, pinned: null }); log(`${name}: kunci model "${st.pinned}" tidak dikenal; kunci dilepas`); }
      else if (!isBlocked(st.blocked, st.pinned, nowMs)) {
        if (idx !== pinnedIdx && !busy) await apply(name, chain[pinnedIdx], 'terkunci oleh owner');
        const lastRun = allRuns.filter((r) => r.status !== 'cancelled')[0];
        // Galat run milik model SEBELUM kunci dipasang (mis. limit Codex) bukan bukti model terkunci gagal: nilai hanya run yang mulai setelah pemasangan (bug 25 Nov: Claude yang baru pulih diblokir lagi oleh galat Codex lama).
        const appliedMs = Math.max(st.switchedAtMs ?? 0, readState(name).switchedAtMs ?? 0);
        if (lastRun && ['failed', 'error', 'timed_out'].includes(lastRun.status) && Date.parse(lastRun.startedAt ?? 0) > Math.max(st.pinWarnedMs ?? 0, appliedMs) && isFailoverError(`${lastRun.error ?? ''} ${lastRun.errorCode ?? ''}`) && !isNetworkError(`${lastRun.error ?? ''}`)) {
          // Kunci owner = model PILIHAN, bukan satu-satunya. Bila kuota/login habis, blokir sementara dan biarkan rantai mengambil alih; kunci berlaku lagi otomatis begitu blokir berakhir.
          const errText = `${lastRun.error ?? ''} ${lastRun.errorCode ?? ''}`;
          const until = nowMs + blockDurationMs(errText);
          const blocked = { ...st.blocked }; for (const id of blockFamilyIds(chain, chain[pinnedIdx], errText)) blocked[id] = until;
          writeState(name, { ...readState(name), blocked, pinWarnedMs: nowMs });
          log(`${name}: model terkunci "${chain[pinnedIdx].label}" gagal (${String(lastRun.error).slice(0, 100)}); dilewati sementara, rantai cadangan mengambil alih, kunci kembali otomatis saat pulih.`);
          st = { ...st, blocked };
        } else return;
      }
    }
    // Hari baru: blokir dihapus dan kembali ke prioritas utama.
    if (shouldReset({ currentIdx: idx, lastSwitchMs: st.switchedAtMs, nowMs })) {
      // Login Claude kosong (auth-signal "absent"): jangan kembali ke Claude, tetap di penyedia lain (kejadian 13 Nov 2026 00:00 WIB: semua agen balik ke Claude dan gagal OAuth).
      const keep = {};
      try { const au = await j(`/companies/${company.id}/adapters/claude_local/auth-signal`); if (au?.status === 'absent') for (const e of chain) if (e.provider === 'claude') keep[e.id] = nowMs + 12 * HOUR_MS; } catch { /* sinyal tak terbaca: perilaku lama */ }
      const skip = Object.keys(keep).length > 0;
      writeState(name, { ...st, blocked: keep });
      const t = skip ? pickEntry({ chain, blocked: keep, nowMs, activeProviders, exclusive }) : null;
      return apply(name, t ?? chain[0], 'hari baru, kembali ke prioritas utama' + (skip ? ' (Claude belum login: dilewati)' : ''));
    }
    // Di luar rantai (mis. model manual/warisan): kembali ke rantai bila menganggur.
    if (idx < 0) {
      if (busy) return;
      const t = pickEntry({ chain, blocked: st.blocked, nowMs, activeProviders, exclusive });
      if (t) { writeState(name, st); return apply(name, t, 'di luar rantai model, kembali ke rantai'); }
      return;
    }
    // Entri aktif diblokir (mis. dipakai owner/gagal) dan agent menganggur: pindah ke yang tersedia, dua arah.
    if (isBlocked(st.blocked, cur.id, nowMs) && !busy) {
      const t = pickEntry({ chain, blocked: st.blocked, nowMs, exclude: cur.id, activeProviders, exclusive });
      if (t) { writeState(name, st); return apply(name, t, `${cur.label} sedang diblokir; ${t.label} mengambil alih`); }
      return log(`SEMUA model ${name} diblokir/gagal; butuh owner (login ulang atau tunggu kuota)`);
    }
    // Blokir entri berprioritas lebih tinggi sudah berakhir: kembali (hanya saat menganggur).
    if (!busy) {
      const back = returnTarget({ chain, currentIdx: idx, blocked: st.blocked, nowMs, activeProviders, exclusive });
      if (back) { writeState(name, st); return apply(name, back, `${back.label} tersedia lagi, kembali ke prioritas`); }
    }
    // Run yang dibatalkan (mis. agent sedang di-pause) bukan bukti kuota/model; yang dinilai adalah run terakhir yang benar-benar berjalan.
    // Run yang baru jalan (percobaan ulang orkestrator) tidak boleh menutupi run sebelumnya yang gagal karena kuota: nilai run selesai terakhir (kasus Designer EDU-356, Gemini kuota habis tetapi dicoba ulang di model yang sama).
    const notCancelled = allRuns.filter((r) => r.status !== 'cancelled' && r.status !== 'scheduled_retry');
    const last = ['running', 'queued'].includes(notCancelled[0]?.status) ? (notCancelled.find((r) => !['running', 'queued'].includes(r.status)) ?? notCancelled[0]) : notCancelled[0];
    if (!last || Date.parse(last.startedAt ?? 0) <= st.switchedAtMs) { if (st.blocked && Object.keys(st.blocked).length !== Object.keys(readState(name).blocked ?? {}).length) writeState(name, st); return; }
    if (!['failed', 'error', 'timed_out'].includes(last.status)) return;
    let errText = `${last.error ?? ''} ${last.errorCode ?? ''}`;
    if (isGenericAdapterFailure(last) && !isFailoverError(errText)) { try { const lg = await j(`/heartbeat-runs/${last.id}/log`); errText = runErrorText(last, typeof lg === 'string' ? lg : JSON.stringify(lg)); } catch { /* log tidak terbaca: tetap pakai pesan singkat */ } }
    // Putus internet BUKAN masalah model: jangan pernah berpindah model karenanya (orkestrator menahan dan melanjutkan sendiri).
    const online = !isOffline(readNetworkState(path.join(ROOT, 'workspace', 'network-state.json')));
    // Model gratis opencode yang mogok (hang tanpa jawaban / "Cannot connect to API" berulang saat internet sendiri hidup) adalah masalah model, bukan jaringan:
    // timed_out atau dua kegagalan koneksi beruntun pada entri opencode memicu pindah ke cadangan (blokir 45 menit). Tanpa ini agent berputar di model mati (Mega, 8-11 Nov 2026).
    const isFail = (r) => ['failed', 'error', 'timed_out'].includes(r.status);
    const stuck = online && cur.adapterType === 'opencode_local' && (last.status === 'timed_out' || (isNetworkError(errText) && notCancelled.slice(0, 2).length === 2 && notCancelled.slice(0, 2).every((r) => isFail(r) && (r.status === 'timed_out' || isNetworkError(`${r.error ?? ''}`)))));
    if (stuck) {
      st.blocked = { ...st.blocked, [cur.id]: nowMs + 45 * 60_000 };
      writeState(name, st);
      const t = pickEntry({ chain, blocked: st.blocked, nowMs, exclude: cur.id, activeProviders, exclusive });
      if (!t) return log(`SEMUA model ${name} habis/gagal; butuh owner (login ulang atau tunggu kuota)`);
      return void (await apply(name, t, `${cur.label} mogok (${last.status}: ${String(last.error).slice(0, 60)}); diblokir 45 menit`));
    }
    if (isNetworkError(errText) || !online) return;
    if (!isFailoverError(errText)) return; // galat tugas biasa / galat sementara: bukan urusan failover
    // Gagal karena kuota/login: blokir entri ini, lalu pilih yang lain menurut prioritas (ChatGPT <-> Claude bergantian, Gemini cadangan terakhir).
    st.blocked = { ...st.blocked };
    for (const id of blockFamilyIds(chain, cur, errText)) st.blocked[id] = nowMs + blockDurationMs(errText);
    writeState(name, st);
    const t = pickEntry({ chain, blocked: st.blocked, nowMs, exclude: cur.id, activeProviders, exclusive });
    if (!t) return log(`SEMUA model ${name} habis/gagal; butuh owner (login ulang atau tunggu kuota)`);
    await apply(name, t, `${cur.label} gagal (${String(last.error).slice(0, 80)}${/resource_exhausted|quota/i.test(errText) ? ', kuota habis' : ''}); diblokir ${Math.round(blockDurationMs(errText) / HOUR_MS * 10) / 10} jam`);
  }

  const names = a.includes('--agent') ? [agentArg()] : Object.keys(cfg.agents);
  if (a.includes('--status')) {
    for (const name of names) {
      const agent = await agentOf(name);
      const ix = idxOf(name, agent);
      const bl = Object.entries(pruneBlocked(readState(name).blocked, Date.now())).map(([id, until]) => `${id} sampai ${new Date(until).toISOString().slice(11, 16)}Z`);
      console.log(`${name}: ${agent.adapterType}${agent.adapterConfig?.model ? ' ' + agent.adapterConfig.model : ''} (${agent.status}), ${ix < 0 ? 'DI LUAR rantai' : `urutan ${ix + 1}/${cfg.agents[name].length}`}${bl.length ? ' · diblokir: ' + bl.join(', ') : ''}`);
    }
    for (const t of ['codex_local', 'gemini_local', 'claude_local']) console.log(`- auth ${t}: ${JSON.stringify(await j(`/companies/${company.id}/adapters/${t}/auth-signal`, undefined, { allowError: true }))}`);
  } else if (a.includes('--block') || a.includes('--unblock')) {
    // Penyedia sedang dipakai owner (mis. sesi Claude Code/ChatGPT pribadi): blokir sementara agar agent memakai yang lain.
    const name = agentArg();
    const id = arg('--block') ?? arg('--unblock');
    if (!cfg.agents[name].some((x) => x.id === id)) throw new Error(`id tidak dikenal: ${cfg.agents[name].map((x) => x.id).join('|')}`);
    const st = readState(name);
    const blocked = pruneBlocked(st.blocked, Date.now());
    if (a.includes('--block')) blocked[id] = Date.now() + Number(arg('--hours', 2)) * HOUR_MS; else delete blocked[id];
    writeState(name, { ...st, blocked });
    log(`${name}: ${id} ${a.includes('--block') ? 'DIBLOKIR ' + arg('--hours', 2) + ' jam (dipakai owner)' : 'dibuka blokirnya'}`);
    await once(name);
  } else if (a.includes('--status-json')) {
    const out = {};
    for (const name of names) {
      const agent = await agentOf(name); const st = readState(name); const ix = idxOf(name, agent);
      out[name] = {
        status: agent.status, adapterType: agent.adapterType, model: agent.adapterConfig?.model ?? null, effort: agent.adapterConfig?.effort ?? null,
        current: ix >= 0 ? cfg.agents[name][ix].id : null, pinned: st.pinned ?? null, blocked: pruneBlocked(st.blocked, Date.now()),
        chain: cfg.agents[name].map((e) => ({ id: e.id, label: e.label, provider: providerOf(e) })),
      };
    }
    console.log(JSON.stringify(out));
  } else if (a.includes('--pin') || a.includes('--unpin')) {
    const name = agentArg();
    const st = readState(name);
    if (a.includes('--unpin')) { writeState(name, { ...st, pinned: null }); log(`${name}: kunci model dilepas (kembali otomatis)`); await once(name); }
    else {
      const id = arg('--pin'); const e = cfg.agents[name].find((x) => x.id === id);
      if (!e) throw new Error(`id tidak dikenal: ${cfg.agents[name].map((x) => x.id).join('|')}`);
      const blocked = pruneBlocked(st.blocked, Date.now()); delete blocked[id]; // pilihan owner mengalahkan blokir otomatis
      writeState(name, { ...st, blocked, pinned: id, pinWarnedMs: Date.now() });
      log(`${name}: model DIKUNCI ke ${e.label} oleh owner`);
      const ok = await apply(name, e, 'dikunci oleh owner');
      if (!ok) log(`${name}: sedang bekerja; ${e.label} dipasang otomatis begitu agent menganggur`);
    }
  } else if (a.includes('--use')) {
    const name = agentArg();
    const e = cfg.agents[name].find((x) => x.id === arg('--use'));
    if (!e) throw new Error(`id tidak dikenal: ${cfg.agents[name].map((x) => x.id).join('|')}`);
    await apply(name, e, 'dipilih manual');
  } else if (a.includes('--reset')) {
    for (const name of names) { writeState(name, { ...readState(name), blocked: {} }); await apply(name, cfg.agents[name][0], 'reset ke prioritas utama'); }
  } else if (a.includes('--watch')) {
    const ms = Number(arg('--interval', 30)) * 1000;
    const lockFile = path.join(ROOT, 'workspace', `failover${sfx}.lock`);
    const hb = readJsonSafe(path.join(ROOT, 'workspace', 'heartbeats', `failover${sfx}.json`), {});
    if (existsSync(lockFile) && lockIsLive({ lockPid: Number(readFileSync(lockFile, 'utf8')), hbPid: hb.pid, hbAtMs: hb.at, nowMs: Date.now(), alive: undefined })) { console.error('watcher lain sudah berjalan; keluar'); process.exitCode = 3; return; }
    mkdirSync(path.dirname(lockFile), { recursive: true });
    writeFileSync(lockFile, String(process.pid));
    log(`watch dimulai untuk: ${names.join(', ')}`);
    for (;;) {
      let connOk = true; let err = null;
      for (const name of names) { try { await once(name); } catch (e) { log(`galat ${name}: ${e.message}`); err = String(e?.message ?? e); if (isConnectionError(err)) connOk = false; } }
      writeHeartbeat(ROOT, `failover${sfx}`, { ok: err === null, paperclipOk: connOk, error: err ? err.slice(0, 160) : null, intervalMs: ms });
      await new Promise((r) => setTimeout(r, ms));
    }
  } else for (const name of names) await once(name);
}
