// Usulan jadwal terbit artikel (deterministik, tanpa LLM). Slot: Selasa/Kamis/Sabtu 09:00 WIB (UTC+7).
// Aturan: minimal 24 jam dari sekarang agar owner sempat menyetujui; satu artikel per slot; tenggat persetujuan = 12 jam sebelum slot.
export const SLOT_DAYS_WIB = [2, 4, 6]; // 0=Min ... 6=Sab
export const SLOT_HOUR_WIB = 9;
const WIB_MS = 7 * 3600 * 1000;

const slotAt = (wibDayStartMs) => new Date(wibDayStartMs + SLOT_HOUR_WIB * 3600 * 1000 - WIB_MS);

export function proposeSchedule(takenIso = [], now = new Date(), { minLeadHours = 24, approvalHoursBefore = 12 } = {}) {
  const taken = new Set(takenIso.filter(Boolean).map((d) => new Date(d).getTime()));
  const earliest = now.getTime() + minLeadHours * 3600 * 1000;
  // Mulai dari awal hari WIB (00:00) hari ini.
  const wibNow = now.getTime() + WIB_MS;
  let dayStart = Math.floor(wibNow / 86400000) * 86400000;
  for (let i = 0; i < 90; i++, dayStart += 86400000) {
    const dow = new Date(dayStart).getUTCDay();
    if (!SLOT_DAYS_WIB.includes(dow)) continue;
    const slot = slotAt(dayStart);
    if (slot.getTime() < earliest || taken.has(slot.getTime())) continue;
    const deadline = new Date(slot.getTime() - approvalHoursBefore * 3600 * 1000);
    return { scheduled_at: slot.toISOString(), approval_deadline: deadline.toISOString() };
  }
  throw new Error('tidak ada slot jadwal dalam 90 hari');
}
