// ram-governor-core.mjs — PENGATUR RAM lintas divisi (18 Nov 2026, perintah owner). Murni, dites.
// Prioritas: 1 marketing, 2 edukasiai, 3 mega. RAM lega -> semua divisi boleh MEMULAI tugas bersamaan.
// RAM menipis -> hanya divisi berprioritas terendah yang ditahan dulu (satu saja), baru berikutnya bila masih tipis. Marketing tidak pernah ditahan
// oleh pengatur ini (gerbang RAM-nya sendiri tetap berlaku). "Ditahan" = tidak boleh MEMULAI tugas baru; pekerjaan yang sudah berjalan selesai sendiri.
export const PRIORITY = Object.freeze(['marketing', 'edukasiai', 'mega']); // owner 28 Nov: konten Mega hasilnya paling lemah
export const GOV = Object.freeze({
  allMB: 900,        // free >= ini: ketiganya boleh (tiga run agen ~400 MB + sisa untuk owner)
  twoMB: 700,        // free >= ini: marketing + edukasiai; di bawahnya hanya marketing
  hysteresisMB: 100, // naik tingkat (membuka divisi lagi) butuh free >= ambang + ini
  dwellMs: 60_000,   // jarak minimal sebelum membuka divisi lagi (naik)
  dropDwellMs: 20_000, // jarak minimal antar penahanan berturut-turut (turun satu tingkat per langkah)
  staleMs: 120_000,  // berkas pengatur lebih tua dari ini dianggap mati (pembaca kembali ke aturan lama)
});

/** Tingkat = jumlah divisi yang boleh jalan (1..3, urut PRIORITY). */
export function decideLevel({ freeMB, prev = null, nowMs, cfg = GOV }) {
  const raw = freeMB >= cfg.allMB ? 3 : freeMB >= cfg.twoMB ? 2 : 1;
  if (!prev) return { level: raw, changedAt: nowMs };
  const cur = prev.level;
  // Turun SATU tingkat per langkah (menahan satu divisi dulu), langkah berikutnya baru bila RAM masih tipis setelah jeda pendek.
  if (raw < cur) return nowMs - prev.changedAt >= cfg.dropDwellMs ? { level: cur - 1, changedAt: nowMs } : { level: cur, changedAt: prev.changedAt };
  if (raw > cur) {
    const need = (cur === 1 ? cfg.twoMB : cfg.allMB) + cfg.hysteresisMB; // ambang tingkat berikutnya + histeresis
    if (freeMB >= need && nowMs - prev.changedAt >= cfg.dwellMs) return { level: cur + 1, changedAt: nowMs };
  }
  return { level: cur, changedAt: prev.changedAt };
}

export function snapshot({ freeMB, prev, nowMs, cfg = GOV }) {
  const d = decideLevel({ freeMB, prev, nowMs, cfg });
  const allowed = {}; PRIORITY.forEach((n, i) => { allowed[n] = i < d.level; });
  const held = PRIORITY.filter((n) => !allowed[n]);
  return { at: nowMs, freeMB: Math.round(freeMB), level: d.level, changedAt: d.changedAt, allowed, held,
    reason: held.length ? `RAM bebas ${Math.round(freeMB)} MB: ${held.join(', ')} ditahan (prioritas: ${PRIORITY.join(' > ')})` : `RAM bebas ${Math.round(freeMB)} MB: semua divisi berjalan` };
}

/** Pembaca: apakah divisi `me` boleh memulai sekarang? snap = isi berkas pengatur atau null. Tidak ada/basi -> { known:false } agar pembaca memakai aturan lama. */
export function gate(snap, me, nowMs, cfg = GOV) {
  if (!snap || !Number.isFinite(snap.at) || nowMs - snap.at > cfg.staleMs || !snap.allowed || !(me in snap.allowed)) return { known: false, allow: true };
  return snap.allowed[me] ? { known: true, allow: true } : { known: true, allow: false, code: 'ram-prioritas', reason: snap.reason };
}
