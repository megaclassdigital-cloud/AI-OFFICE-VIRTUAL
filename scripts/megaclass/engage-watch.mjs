#!/usr/bin/env node
// engage-watch.mjs — pembaca komentar + metrik Mega Class secara BERKALA, memakai browser KHUSUS pembaca (profil megaclass-engage, kunci 'engage')
// yang terpisah dari browser posting. Hanya membaca. Jam aktif 07:00-23:00 WIB, tiap 2 jam, hanya bila RAM cukup. Sesi belum login = dilaporkan, bukan galat.
//   node scripts/megaclass/engage-watch.mjs --watch | --once
import os from 'node:os';
import { checkTurn } from '../turn.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeHeartbeat, acquireLock, releaseLock } from '../heartbeat.mjs';
import { collectComments } from '../engagement/collect-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INTERVAL_MS = 2 * 3600e3; const MIN_FREE_MB = 700;
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
export const activeHour = (nowMs, off = 420) => { const h = new Date(nowMs + off * 60000).getUTCHours(); return h >= 7 && h < 23; };

export async function round() {
  const out = { comments: null, metrics: null };
  const r = await collectComments({ platforms: ['tiktok', 'instagram'], brand: 'megaclass' });
  out.comments = Object.fromEntries(Object.entries(r.platforms ?? {}).map(([k, v]) => [k, v.status + (v.read != null ? ` (baca ${v.read}, baru ${v.new})` : '') + (v.reason ? ` — ${v.reason}` : '')]));
  try { const { collectMetrics } = await import('./collect-metrics.mjs'); if (typeof collectMetrics === 'function') out.metrics = await collectMetrics({ platforms: ['tiktok', 'instagram'] }); } catch (e) { out.metrics = { error: String(e.message).split('\n')[0] }; }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const watch = process.argv.includes('--watch');
  const lock = acquireLock(ROOT, 'megaclass-engage'); if (!lock.ok) { console.error(`pembaca engagement sudah berjalan (pid ${lock.pid})`); process.exit(1); }
  let last = 0;
  const tick = async () => {
    try {
      try { const { writeStreak } = await import('./streak.mjs'); writeStreak(); } catch { /* laporan konsistensi opsional */ }
      if (Date.now() - last < INTERVAL_MS && watch) return;
      if (!activeHour(Date.now())) return; if (os.freemem() / 1048576 < MIN_FREE_MB) { log('RAM tipis: pembacaan ditunda'); return; } { const t = checkTurn('mega'); if (!t.allow && t.code === 'ram-prioritas') { log('ditahan pengatur RAM: ' + t.reason); return; } }
      last = Date.now(); const r = await round(); log('ronde engagement: ' + JSON.stringify(r).slice(0, 400));
      writeHeartbeat(ROOT, 'megaclass-engage', { ok: true, at: Date.now() });
    } catch (e) { log('galat: ' + String(e.message).split('\n')[0]); }
  };
  if (!watch) { last = 0; await tick(); releaseLock(lock.file); process.exit(0); }
  await tick(); setInterval(tick, 5 * 60e3); process.on('SIGINT', () => { releaseLock(lock.file); process.exit(0); });
}
