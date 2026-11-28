// autonomy-core.mjs — keputusan MURNI kapan Mega Class boleh memulai konten baru (tanpa I/O, dites). Meniru lapisan operasional EdukasiAI (scripts/autonomy-core.mjs):
// pemanasan setelah boot, jaga RAM (render 3D berat), jam tenang, batas per hari, batas konten menunggu owner, dan PEMUTUS bila konten berturut-turut terblokir.
// Berkas milik owner: settings.json. Status untuk UI/TV: status.json. Keputusan tidak memakai LLM.
import { capacityGate } from '../capacity-core.mjs';
export const DEFAULTS = Object.freeze({
  enabled: true, maxPerDay: 3, maxAwaitingOwner: 3, minFreeMemMB: 900, warmupMinutes: 3,
  quietHours: null, // mis. { from: 23, to: 5 } (jam lokal); null = tanpa jam tenang
  utcOffsetMinutes: 420, breakerFails: 2, breakerHours: 6,
  capacity: { hematMaxPerDay: 1, hematMaxActive: 1, daruratHoldsNewContent: true }, // saat model utama (Claude) kena limit: lihat scripts/capacity-core.mjs
});
const HOUR = 3_600_000; const MIN = 60_000;

export function mergeSettings(s = {}) {
  const m = { ...DEFAULTS, ...(s ?? {}) };
  for (const k of ['maxPerDay', 'maxAwaitingOwner', 'minFreeMemMB', 'warmupMinutes', 'breakerFails', 'breakerHours']) if (!Number.isFinite(m[k]) || m[k] < 0) m[k] = DEFAULTS[k];
  return m;
}

export function inQuietHours(nowMs, q, offsetMin = 420) {
  if (!q || !Number.isFinite(q.from) || !Number.isFinite(q.to)) return false;
  const h = new Date(nowMs + offsetMin * MIN).getUTCHours();
  return q.from <= q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
}

/** outcomes: hasil konten sejak pemutus terakhir, urut lama→baru; tiap elemen 'blocked' | 'ok'. */
export function breakerShouldTrip(outcomes, fails) {
  if (!fails || outcomes.length < fails) return false;
  return outcomes.slice(-fails).every((o) => o === 'blocked');
}

/**
 * @returns {{ allow:boolean, code:string, reason:string, trip?:boolean, retryAtMs?:number|null, limit?:number }}
 * limit = berapa konten baru boleh dimulai pada putaran ini (0 bila tidak boleh).
 */
export const MIN_FREE_DISK_MB = 1024;
export function decideStart({ settings, nowMs, bootMs, freeMemMB, freeDiskMB = null, awaitingOwner = 0, startedToday = 0, breakerUntilMs = null, outcomes = [], paused = false, capacity = null, turn = null }) {
  const s = mergeSettings(settings);
  if (!s.enabled) return { allow: false, code: 'dimatikan', reason: 'Mega Class otonom dimatikan owner (settings.enabled=false)' };
  if (paused) return { allow: false, code: 'dijeda', reason: 'Kantor dijeda owner' };
  if (breakerUntilMs && nowMs < breakerUntilMs) return { allow: false, code: 'pemutus', reason: 'Pemutus aktif: konten berturut-turut terblokir; menunggu perbaikan', retryAtMs: breakerUntilMs };
  if (breakerShouldTrip(outcomes, s.breakerFails)) return { allow: false, trip: true, code: 'pemutus', reason: `${s.breakerFails} konten berturut-turut terblokir; konten baru dihentikan ${s.breakerHours} jam`, retryAtMs: nowMs + s.breakerHours * HOUR };
  if (nowMs - bootMs < s.warmupMinutes * MIN) return { allow: false, code: 'pemanasan', reason: 'Sistem baru dinyalakan: menunggu stabil sebelum memulai konten', retryAtMs: bootMs + s.warmupMinutes * MIN };
  if (inQuietHours(nowMs, s.quietHours, s.utcOffsetMinutes)) return { allow: false, code: 'jam-tenang', reason: 'Jam tenang: tidak memulai konten baru' };
  const minMem = Math.max(250, s.minFreeMemMB); // lantai keras 250 MB: di bawah itu Paperclip dan agen ikut mati
  if (freeMemMB < minMem) return { allow: false, code: 'ram-sesak', reason: `RAM kosong ${Math.round(freeMemMB)} MB < ${minMem} MB (render 3D berat); menunggu lega` };
  if (freeDiskMB != null && freeDiskMB < MIN_FREE_DISK_MB) return { allow: false, code: 'disk-sesak', reason: `Disk C: bebas ${Math.round(freeDiskMB)} MB < ${MIN_FREE_DISK_MB} MB; konten baru ditahan agar percobaan tidak terbuang (OB sedang/akan membersihkan)` };
  if (awaitingOwner >= s.maxAwaitingOwner) return { allow: false, code: 'menunggu-owner', reason: `${awaitingOwner} konten menunggu keputusan owner (batas ${s.maxAwaitingOwner}); jangan menumpuk` };
  const cg = capacityGate(capacity, s.capacity, { maxPerDay: s.maxPerDay });
  if (!cg.allow) return { allow: false, code: cg.code, reason: cg.reason, retryAtMs: cg.retryAtMs ?? null };
  const maxPerDay = cg.maxPerDay ?? s.maxPerDay;
  if (startedToday >= maxPerDay) return { allow: false, code: 'batas-harian', reason: `${startedToday} konten dimulai dalam 24 jam (batas ${maxPerDay}${cg.note ? ', ' + cg.note : ''})` };
  if (turn && !turn.allow) return { allow: false, code: 'giliran', reason: turn.reason };
  return { allow: true, code: cg.note ? 'hemat-limit' : 'boleh', reason: cg.note ?? 'Boleh memulai konten baru', limit: Math.min(maxPerDay - startedToday, s.maxAwaitingOwner - awaitingOwner), maxActive: cg.maxActive ?? null };
}
