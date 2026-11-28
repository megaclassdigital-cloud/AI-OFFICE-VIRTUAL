#!/usr/bin/env node
// edu-engage-watch.mjs — penggerak OTONOM balasan komentar EdukasiAI (kode; LLM hanya dipakai reply-draft.mjs untuk menulis draf).
// Sebelumnya tiap langkah (baca, draf, putuskan, kirim) harus dipicu tangan dan keputusan menunggu owner, sehingga komentar menumpuk tanpa balasan.
// Satu ronde: (1) baca komentar TikTok (baca-saja) -> (2) draf Haiku untuk komentar layak -> (3) KODE menyetujui draf yang aman -> (4) reply-publish mengirim.
// Persetujuan otomatis hanya untuk TikTok, jenis pertanyaan/pujian/lain, draf lolos gerbang reply-draft, <=150 karakter, maks per hari.
// Keluhan dan minat produk TIDAK disetujui otomatis (tetap menunggu owner). Instagram belum didukung pengirim, jadi tidak disetujui.
//   node scripts/engagement/edu-engage-watch.mjs --watch | --once
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkTurn } from '../turn.mjs';
import { writeHeartbeat, acquireLock, releaseLock } from '../heartbeat.mjs';
import { collectComments } from './collect-comments.mjs';
import { loadQueue, DECISION_FILE } from './reply-queue.mjs';
import { tickInsight } from '../insight/insight-lane.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const EDU_ENGAGE = Object.freeze({ intervalMs: 30 * 60e3, minFreeMB: 600, platforms: ['tiktok', 'instagram'], igMaxPosts: 5, maxAutoPerDay: 6, maxPerRound: 3, autoKinds: ['pertanyaan', 'pujian', 'lain'] });
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const dayKey = (ms, off = 420) => new Date(ms + off * 60000).toISOString().slice(0, 10);
export const activeHour = (nowMs, off = 420) => { const h = new Date(nowMs + off * 60000).getUTCHours(); return h >= 7 && h < 23; };

/** Murni: pilih draf yang boleh disetujui otomatis. queue = buildQueue(...), decisions = isi reply-decisions.jsonl. */
export function pickAutoApprovals({ queue, decisions = [], nowMs = Date.now(), cfg = EDU_ENGAGE }) {
  const today = dayKey(nowMs);
  const doneToday = decisions.filter((d) => d.by === 'auto' && dayKey(Date.parse(d.at)) === today).length;
  const room = Math.max(0, Math.min(cfg.maxPerRound, cfg.maxAutoPerDay - doneToday));
  return queue.filter((q) => q.state === 'menunggu' && q.platform === 'tiktok' && cfg.autoKinds.includes(q.kind)
    && typeof q.draft === 'string' && q.draft.trim().length >= 5 && q.draft.length <= 150 && q.tone !== 'serius')
    .slice(0, room)
    .map((q) => ({ commentId: q.commentId, action: 'approve', at: new Date(nowMs).toISOString(), by: 'auto', platform: q.platform, text: q.draft.trim() }));
}

// Angka performa semua akun dibaca sekali sehari (mulai 19:00 WIB) supaya analisa memakai data nyata.
let statsDay = null;
export const statsDue = (nowMs, last) => new Date(nowMs + 7 * 3600e3).getUTCHours() >= 19 && last !== dayKey(nowMs);

const run = (script, args = [], timeoutMs = 360000) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'engagement', script), ...args], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: timeoutMs });
  return { code: r.status, out: String(r.stdout ?? '').trim().split('\n').slice(-3).join(' | ').slice(0, 300), err: String(r.stderr ?? '').trim().split('\n').slice(-1)[0]?.slice(0, 200) };
};

export async function round() {
  const out = { collect: null, draft: null, approved: 0, publish: null };
  if (statsDue(Date.now(), statsDay)) { statsDay = dayKey(Date.now()); const r = run('social-stats.mjs', [], 900000); out.stats = r.out || r.err; }
  out.insight = await tickInsight({ log }).catch((e) => 'galat: ' + String(e.message).split('\n')[0]);
  const c = await collectComments({ platforms: EDU_ENGAGE.platforms, maxPosts: EDU_ENGAGE.igMaxPosts, brand: 'edukasiai' }).catch((e) => ({ ok: false, reason: String(e.message).split('\n')[0] }));
  out.collect = c.ok === false ? `ditunda: ${c.reason ?? '-'}` : Object.entries(c.platforms ?? {}).map(([k, v]) => `${k} ${v.status}${v.read != null ? ` baca ${v.read} baru ${v.new}` : ''}${v.reason ? ' ' + v.reason : ''}`).join('; ');
  out.draft = run('reply-draft.mjs', ['--max', '5']).out;
  const st = loadQueue(); const picks = pickAutoApprovals({ queue: st.queue, decisions: st.decisions });
  for (const p of picks) appendFileSync(DECISION_FILE, JSON.stringify(p) + '\n', 'utf8');
  out.approved = picks.length;
  if (loadQueue().queue.some((q) => q.state === 'siap-kirim' || q.state === 'gagal-kirim')) { const r = run('reply-publish.mjs'); out.publish = r.out || r.err || `kode ${r.code}`; }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const watch = process.argv.includes('--watch');
  const lock = acquireLock(ROOT, 'edu-engage'); if (!lock.ok) { console.error(`penggerak balasan EdukasiAI sudah berjalan (pid ${lock.pid})`); process.exit(1); }
  let last = 0;
  const tick = async () => {
    try {
      if (Date.now() - last < EDU_ENGAGE.intervalMs && watch) return;
      if (!activeHour(Date.now())) return;
      if (os.freemem() / 1048576 < EDU_ENGAGE.minFreeMB) { log('RAM tipis: ronde ditunda'); return; }
      const t = checkTurn('edukasiai'); if (!t.allow && t.code === 'ram-prioritas') { log('ditahan pengatur RAM: ' + t.reason); return; }
      last = Date.now(); const r = await round(); log('ronde balas komentar: ' + JSON.stringify(r).slice(0, 500));
      writeHeartbeat(ROOT, 'edu-engage', { ok: true, at: Date.now(), collect: r.collect });
    } catch (e) { log('galat: ' + String(e.message).split('\n')[0]); }
  };
  if (!watch) { last = 0; await tick(); releaseLock(lock.file); process.exit(0); }
  await tick(); setInterval(tick, 5 * 60e3); process.on('SIGINT', () => { releaseLock(lock.file); process.exit(0); });
}
