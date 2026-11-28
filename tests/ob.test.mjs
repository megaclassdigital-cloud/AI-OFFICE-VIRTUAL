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

describe('OB ketat (darurat < 1 GB)', () => {
  it('temp: normal 2 hari, menipis 4 jam, darurat tanpa batas umur; folder claude tetap dijaga', () => {
    const mk = (free) => buildRules({ ...ctx, freeBytes: free }).find((r) => r.id === 'temp-user');
    expect(mk(10 * GB).minAgeMs).toBe(2 * DAY);
    expect(mk(2 * GB).minAgeMs).toBe(4 * 3_600_000);
    const crit = mk(0.5 * GB);
    expect(crit.minAgeMs).toBe(0);
    const { remove, keep } = selectDeletions(crit, [child(crit.root, 'x', 0.01), child(crit.root, 'claude', 90)], NOW, '', [crit.root]);
    expect(remove.map((c) => c.name)).toEqual(['x']);
    expect(keep.map((k) => k.reason)).toEqual(['dikecualikan']);
  });
  it('cadangan state Mega: hanya pipeline-state/plan *.bak*, dan hanya yang tua', () => {
    const r = buildRules({ ...ctx, megaDir: 'D:\AI-Memory\AI-Agent-Office\workspace\agent\megaclass' }).find((x) => x.id === 'megaclass-bak');
    const kids = ['pipeline-state.json', 'plan.json', 'pipeline-state.bak-20261120-redo5.json', 'pipeline-state.json.bak-qa', 'plan.bak-x.json', 'mega-ledger.json.bak'].map((n) => child(r.root, n, 20));
    const { remove } = selectDeletions(r, kids, NOW, '', [r.root]);
    expect(remove.map((c) => c.name)).toEqual(['pipeline-state.bak-20261120-redo5.json', 'pipeline-state.json.bak-qa', 'plan.bak-x.json']);
    expect(selectDeletions(r, [child(r.root, 'plan.bak-y.json', 3)], NOW, '', [r.root]).remove).toEqual([]);
  });
  it('ringkasan memberi peringatan bila C: masih < 1 GB', () => {
    expect(summarize({ freedBytes: 0, removedCount: 0, freeBefore: 0.1 * GB, freeAfter: 0.1 * GB, rules: [] })).toContain('PERINGATAN');
    expect(summarize({ freedBytes: 0, removedCount: 0, freeBefore: 5 * GB, freeAfter: 5 * GB, rules: [] })).not.toContain('PERINGATAN');
  });
});

describe('penjaga cache C: -> D:', () => {
  it('folder asli di C: dipindah lagi; hilang tapi ada di D: ditautkan; junction dibiarkan; nama asing diabaikan', async () => {
    const { cacheGuardActions } = await import('../scripts/ob/ob-core.mjs');
    const r = cacheGuardActions([
      { name: 'puppeteer', kind: 'dir' }, { name: 'opencode', kind: 'junction' },
      { name: 'hyperframes', kind: 'missing', dstExists: true }, { name: 'huggingface', kind: 'missing', dstExists: false },
      { name: 'dokumen-pribadi', kind: 'dir' },
    ]);
    expect(r).toEqual([{ name: 'puppeteer', action: 'pindah' }, { name: 'hyperframes', action: 'tautkan' }]);
  });
});
