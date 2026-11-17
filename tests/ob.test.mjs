import { describe, it, expect } from 'vitest';
import { isSafeTarget, buildRules, selectDeletions, shouldClean, summarize, fmtBytes, DAY, GB } from '../scripts/ob/ob-core.mjs';

const ctx = { tempDir: 'C:\\Users\\Farrel\\AppData\\Local\\Temp', localAppData: 'C:\\Users\\Farrel\\AppData\\Local', repoRoot: 'D:\\AI-Memory\\AI-Agent-Office', videoTmp: 'D:\\Video-Agent\\tmp', freeBytes: 50 * GB, renderBusy: false };
const NOW = Date.parse('2026-11-12T12:00:00Z');
const child = (root, name, ageDays) => ({ name, full: `${root}\\${name}`, mtimeMs: NOW - ageDays * DAY });

describe('isSafeTarget (sabuk pengaman)', () => {
  it('hanya anak di dalam akar whitelist; akar, drive, dan luar akar ditolak', () => {
    const roots = [ctx.tempDir];
    expect(isSafeTarget(ctx.tempDir + '\\abc', roots)).toBe(true);
    expect(isSafeTarget(ctx.tempDir, roots)).toBe(false);
    expect(isSafeTarget('C:\\Users\\Farrel\\Documents\\x', roots)).toBe(false);
    expect(isSafeTarget(ctx.tempDir + '\\..\\..\\Roaming\\x', roots)).toBe(false);
    expect(isSafeTarget('C:\\x', ['C:\\'])).toBe(false);
    expect(isSafeTarget('C:\\Windows\\x', ['C:\\Windows'])).toBe(false); // akar terlalu dangkal
  });
});

describe('selectDeletions', () => {
  const rule = buildRules(ctx).find((r) => r.id === 'temp-user');
  it('menghapus yang tua; menjaga yang baru, folder claude, dan yang dipakai proses hidup', () => {
    const kids = [child(rule.root, 'lama', 5), child(rule.root, 'baru', 0.5), child(rule.root, 'claude', 30), child(rule.root, 'dipakai', 9)];
    const busy = 'node.exe c:\\users\\farrel\\appdata\\local\\temp\\dipakai\\x.js';
    const { remove, keep } = selectDeletions(rule, kids, NOW, busy, [rule.root]);
    expect(remove.map((c) => c.name)).toEqual(['lama']);
    expect(keep.map((k) => k.reason).sort()).toEqual(['dikecualikan', 'dipakai proses hidup', 'masih baru']);
  });
  it('cache isi npm hanya saat disk menipis; _npx tidak pernah masuk aturan', () => {
    expect(buildRules(ctx).find((r) => r.id === 'npm-cache-content').skip).toBeTruthy();
    const low = buildRules({ ...ctx, freeBytes: 1 * GB }).find((r) => r.id === 'npm-cache-content');
    expect(low.skip).toBeNull();
    const { remove } = selectDeletions(low, [child(low.root, 'content-v2', 1), child(low.root, 'index-v5', 1), child(low.root, 'tmp', 1)], NOW, '', [low.root]);
    expect(remove.map((c) => c.name)).toEqual(['content-v2', 'index-v5']);
  });
  it('paket npx: paperclipai terpin dan yang tak terbaca dipertahankan; hanya yang jelas lain dan lama dihapus', () => {
    const none = buildRules(ctx).find((r) => r.id === 'npx-old'); // tanpa keepNpx: semua dipertahankan
    expect(selectDeletions(none, [child(none.root, 'abc', 30)], NOW, '', [none.root]).remove).toEqual([]);
    const r = buildRules({ ...ctx, keepNpx: (n) => n === 'pinned' }).find((x) => x.id === 'npx-old');
    const { remove } = selectDeletions(r, [child(r.root, 'pinned', 30), child(r.root, 'lain', 30), child(r.root, 'baru', 1)], NOW, '', [r.root]);
    expect(remove.map((c) => c.name)).toEqual(['lain']);
  });
  it('temp render ditunda saat render berjalan', () => {
    const r = buildRules({ ...ctx, renderBusy: true }).find((x) => x.id === 'video-tmp');
    expect(selectDeletions(r, [child(r.root, 'x', 9)], NOW).remove).toEqual([]);
  });
});

describe('jadwal dan laporan', () => {
  it('harian atau darurat saat disk menipis (jeda 30 menit)', () => {
    expect(shouldClean({ nowMs: NOW, lastRunAt: NOW - 2 * 3600_000, freeBytes: 50 * GB }).go).toBe(false);
    expect(shouldClean({ nowMs: NOW, lastRunAt: NOW - 25 * 3600_000, freeBytes: 50 * GB }).go).toBe(true);
    expect(shouldClean({ nowMs: NOW, lastRunAt: NOW - 2 * 3600_000, freeBytes: 1 * GB }).go).toBe(true);
    expect(shouldClean({ nowMs: NOW, lastRunAt: NOW - 10 * 60_000, freeBytes: 1 * GB }).go).toBe(false);
  });
  it('ringkasan mudah dibaca', () => {
    expect(fmtBytes(1.8 * GB)).toBe('1,8 GB');
    const s = summarize({ freedBytes: 2 * GB, freeBefore: 0, freeAfter: 2 * GB, rules: [{ label: 'Temp', removed: 3, bytes: 2 * GB }, { label: 'Log', removed: 0, bytes: 0 }] });
    expect(s).toMatch(/OB membersihkan 2,0 GB/); expect(s).toMatch(/Temp 2,0 GB \(3 item\)/); expect(s).not.toMatch(/Log/);
    expect(summarize({ rules: [], freeAfter: GB })).toMatch(/tidak ada yang perlu/);
  });
});
