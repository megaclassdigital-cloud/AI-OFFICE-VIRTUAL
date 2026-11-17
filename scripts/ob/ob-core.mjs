// ob-core.mjs — OB (Office Boy) AI Office: logika MURNI pembersihan berkas sementara. Tanpa LLM, tanpa token.
// Prinsip aman: hanya menghapus ANAK LANGSUNG dari akar yang di-whitelist, lebih tua dari batas umur, tidak dipakai proses hidup,
// tidak pernah menyentuh akar itu sendiri, drive root, atau jalur di luar whitelist.
import path from 'node:path';

export const DAY = 86_400_000;
export const GB = 1024 ** 3;
export const MB = 1024 ** 2;
export const LOW_DISK_BYTES = 3 * GB;

const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();

/** Jalur aman dihapus? Harus di dalam salah satu akar whitelist, bukan akar itu sendiri, dan akarnya cukup dalam (bukan drive/direktori sistem). */
export function isSafeTarget(full, roots) {
  const t = norm(full);
  return roots.some((r) => {
    const root = norm(r);
    if (root.split(path.sep).filter(Boolean).length < 3) return false; // C:\Users\x minimal 3 segmen
    return t.startsWith(root + path.sep) && t.length > root.length + 1;
  });
}

/**
 * Definisi aturan pembersihan. ctx: { tempDir, localAppData, repoRoot, videoTmp, freeBytes, renderBusy }.
 * Tiap aturan: { id, label, root, minAgeMs, when?, exclude(name), whole? }.
 */
export function buildRules(ctx) {
  const npm = ctx.npmCache ?? path.join(ctx.localAppData, 'npm-cache');
  const low = (ctx.freeBytes ?? Infinity) < LOW_DISK_BYTES;
  const rules = [
    { id: 'temp-user', label: 'Temp Windows (pengguna)', root: ctx.tempDir, minAgeMs: 2 * DAY, exclude: (n) => /^claude$/i.test(n) },
    { id: 'npm-logs', label: 'Log npm', root: path.join(npm, '_logs'), minAgeMs: 2 * DAY, exclude: () => false },
    { id: 'npm-cacache-tmp', label: 'Sisa unduhan npm', root: path.join(npm, '_cacache', 'tmp'), minAgeMs: 1 * DAY, exclude: () => false },
    { id: 'video-tmp', label: 'Temp render video (D:)', root: ctx.videoTmp, minAgeMs: 2 * DAY, exclude: () => false, skip: ctx.renderBusy ? 'render sedang berjalan' : null },
    { id: 'diag-scratch', label: 'Skrip sementara diagnosa', root: path.join(ctx.repoRoot, 'workspace', 'diag'), minAgeMs: 7 * DAY, exclude: () => false },
  ];
  // Paket npx lama (hash acak per perintah npx). Yang dipakai AI Office (paperclipai terpin, hyperframes; lihat `keepNpx`) TIDAK disentuh; sisanya dihapus bila 3 hari tak dipakai (langsung bila disk menipis) dan diunduh ulang otomatis bila dibutuhkan. Folder yang sedang dipakai proses hidup dilewati.
  rules.push({ id: 'npx-old', label: 'Paket npx lama tak terpakai', root: path.join(npm, '_npx'), minAgeMs: low ? 0 : 3 * DAY, exclude: (n, full) => ctx.keepNpx?.(n, full) ?? true });
  // Cache isi npm hanya dibersihkan saat disk C: menipis (otomatis diunduh ulang bila perlu). _npx (paperclipai terpin) TIDAK pernah disentuh.
  rules.push({ id: 'npm-cache-content', label: 'Cache unduhan npm (disk menipis)', root: path.join(npm, '_cacache'), minAgeMs: 0, exclude: (n) => !/^(content-v2|index-v5)$/.test(n), skip: low ? null : 'disk C: masih lega' });
  return rules;
}

/**
 * Pilih apa yang dihapus. children: [{ name, full, mtimeMs }]. busyText: gabungan baris perintah proses hidup (huruf kecil).
 * Mengembalikan { remove: [child], keep: [{ name, reason }] }.
 */
export function selectDeletions(rule, children, nowMs, busyText = '', roots = [rule.root]) {
  const remove = []; const keep = [];
  if (rule.skip) return { remove, keep: [{ name: '*', reason: rule.skip }] };
  for (const c of children) {
    if (rule.exclude(c.name, c.full)) { keep.push({ name: c.name, reason: 'dikecualikan' }); continue; }
    if (!isSafeTarget(c.full, roots)) { keep.push({ name: c.name, reason: 'di luar whitelist' }); continue; }
    if (nowMs - c.mtimeMs < rule.minAgeMs) { keep.push({ name: c.name, reason: 'masih baru' }); continue; }
    if (busyText && busyText.includes(norm(c.full))) { keep.push({ name: c.name, reason: 'dipakai proses hidup' }); continue; }
    remove.push(c);
  }
  return { remove, keep };
}

export const fmtBytes = (b) => (b >= GB ? `${(b / GB).toFixed(1).replace('.', ',')} GB` : `${Math.round(b / MB)} MB`);

/** Ringkasan satu kalimat untuk owner. run: { freedBytes, removedCount, freeBefore, freeAfter, rules: [{label, removed, bytes}] } */
export function summarize(run) {
  const parts = (run.rules ?? []).filter((r) => r.removed > 0).map((r) => `${r.label} ${fmtBytes(r.bytes)} (${r.removed} item)`);
  if (!parts.length) return `OB: tidak ada yang perlu dibersihkan. Disk C: bebas ${fmtBytes(run.freeAfter ?? run.freeBefore ?? 0)}.`;
  return `OB membersihkan ${fmtBytes(run.freedBytes)}: ${parts.join(', ')}. Disk C: bebas ${fmtBytes(run.freeBefore ?? 0)} → ${fmtBytes(run.freeAfter ?? 0)}.`;
}

/** Perlu membersihkan sekarang? Harian (>=24 jam sejak terakhir), atau darurat saat disk menipis (jeda 30 menit). */
export function shouldClean({ nowMs, lastRunAt = 0, freeBytes, lastEmergencyAt = 0 }) {
  if (nowMs - lastRunAt >= DAY) return { go: true, why: 'jadwal harian' };
  if (freeBytes < LOW_DISK_BYTES && nowMs - Math.max(lastRunAt, lastEmergencyAt) >= 30 * 60_000) return { go: true, why: `disk menipis (${fmtBytes(freeBytes)})` };
  return { go: false, why: 'belum waktunya' };
}
