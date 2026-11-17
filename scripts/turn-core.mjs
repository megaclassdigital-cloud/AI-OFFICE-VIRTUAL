// turn-core.mjs — GILIRAN BERGANTIAN antar divisi (15 Nov 2026, usul owner): laptop 8 GB tidak kuat menjalankan produksi Mega Class dan EdukasiAI sekaligus.
// Aturan (murni, dites): satu divisi tidak boleh MEMULAI konten baru selama divisi lain masih memproduksi (job berjalan/render). Konten yang menunggu keputusan
// owner tidak dihitung sibuk. Keadilan: bila divisi lain sedang menunggu giliran dan saya yang terakhir memulai, saya mengalah satu putaran.
// Cek giliran dilakukan PALING AKHIR di gerbang (setelah RAM, pemutus, batas harian), supaya "menunggu" berarti "sebenarnya boleh mulai".
export const LABEL = Object.freeze({ edukasiai: 'EdukasiAI', mega: 'Mega Class' });
export const WAIT_TTL_MS = 3 * 60_000;
// Paralel (17 Nov 2026, usul owner): bila RAM bebas CUKUP, kedua divisi boleh memproduksi bersamaan (esensi office). Di bawah batas ini tetap bergantian.
export const CONCURRENT_MIN_FREE_MB = 1200; // penanda "sedang menunggu giliran" dianggap basi setelah ini

/**
 * @param {{ me:'edukasiai'|'mega', busy:{edukasiai:boolean, mega:boolean}, shared?:{lastStart?:Object, waiting?:Object}, nowMs:number }} a
 * @returns {{ allow:boolean, code?:string, reason?:string }}
 */
export function decideTurn({ me, busy, shared = {}, nowMs, freeMemMB = null, concurrentMinFreeMB = CONCURRENT_MIN_FREE_MB }) {
  const other = me === 'mega' ? 'edukasiai' : 'mega';
  if (!busy) return { allow: true };
  if (Number.isFinite(freeMemMB) && freeMemMB >= concurrentMinFreeMB) return { allow: true, code: 'paralel', reason: `RAM bebas ${Math.round(freeMemMB)} MB cukup: divisi berjalan bersamaan` };
  if (busy[other]) return { allow: false, code: 'giliran', reason: `Giliran bergantian: ${LABEL[other]} sedang memproduksi; menunggu selesai (hemat RAM)` };
  const w = shared.waiting?.[other]; const waiting = Number.isFinite(w) && nowMs - w < WAIT_TTL_MS;
  const lastMe = shared.lastStart?.[me] ?? 0; const lastOther = shared.lastStart?.[other] ?? 0;
  if (waiting && lastMe > lastOther) return { allow: false, code: 'giliran', reason: `Giliran bergantian: ${LABEL[other]} sudah menunggu dan saya yang terakhir memulai; mengalah` };
  return { allow: true };
}
