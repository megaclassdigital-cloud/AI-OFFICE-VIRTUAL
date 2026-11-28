// Usulan jadwal terbit artikel (deterministik, tanpa LLM). Keputusan owner 20 Nov 2026: artikel dibuat hari ini dijadwalkan HARI YANG SAMA.
// Slot terbit WIB (UTC+7): 08, 11, 14, 17, 20 (jeda minimal 3 jam antar-terbit supaya tidak terbaca konten massal). Paling cepat 45 menit dari sekarang
// (waktu bagi owner menahan/menyetujui di admin); tenggat persetujuan 30 menit sebelum slot hanya berlaku di mode minta persetujuan. Pasangan terjemahan memakai jadwal yang sama dengan aslinya.
export const SLOT_HOURS_WIB = [8, 11, 14, 17, 20];
export const MIN_GAP_HOURS = 3;
const WIB_MS = 7 * 3600 * 1000;

export function proposeSchedule(takenIso = [], now = new Date(), { minLeadMinutes = 45, approvalMinutesBefore = 30, minGapHours = MIN_GAP_HOURS } = {}) {
  const taken = takenIso.filter(Boolean).map((d) => new Date(d).getTime()).filter(Number.isFinite);
  const earliest = now.getTime() + minLeadMinutes * 60 * 1000;
  const gap = minGapHours * 3600 * 1000;
  let dayStart = Math.floor((now.getTime() + WIB_MS) / 86400000) * 86400000; // 00:00 WIB hari ini (dalam ms "WIB")
  for (let i = 0; i < 30; i++, dayStart += 86400000) {
    for (const h of SLOT_HOURS_WIB) {
      const slot = dayStart + h * 3600 * 1000 - WIB_MS;
      if (slot < earliest) continue;
      if (taken.some((t) => Math.abs(t - slot) < gap)) continue;
      return { scheduled_at: new Date(slot).toISOString(), approval_deadline: new Date(slot - approvalMinutesBefore * 60 * 1000).toISOString() };
    }
  }
  throw new Error('tidak ada slot jadwal dalam 30 hari');
}

/** Jadwal pasangan terjemahan = jadwal artikel asli (keduanya tayang bersamaan agar hreflang saling menunjuk ke halaman yang sudah terbit). */
export function twinSchedule(original, approvalMinutesBefore = 30) {
  if (!original?.scheduled_at) return null;
  return { scheduled_at: original.scheduled_at, approval_deadline: new Date(new Date(original.scheduled_at).getTime() - approvalMinutesBefore * 60 * 1000).toISOString() };
}
