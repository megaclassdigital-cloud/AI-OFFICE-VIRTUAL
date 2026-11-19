import { describe, it, expect } from 'vitest';
import { repairPlanItems, validatePlan, ensureBofu } from '../scripts/megaclass/plan-core.mjs';

describe('repairPlanItems', () => {
  it('memotong teks melebihi batas skema di batas kata, isi lain tidak berubah', () => {
    const tren = 'ransomware menyerang situs UMKM dan vendor IT '.repeat(10);
    const [o] = repairPlanItems([{ id: 'MC-1', tren, hypothesis: 'x', sumber: [{ judul: 'j', url: 'https://a.id/' + 'x'.repeat(300), terbit: '2026-11-18', ringkasan: 'r'.repeat(900) }] }]);
    expect(o.tren.length).toBeLessThanOrEqual(200); expect(o.tren).toMatch(/\.$/); expect(o.hypothesis).toBe('x');
    expect(o.sumber[0].ringkasan.length).toBeLessThanOrEqual(500); expect(o.sumber[0].url.length).toBe(313);
  });
  it('tidak menyentuh teks yang sudah pendek dan menerima non-array', () => {
    expect(repairPlanItems([{ id: 'a', tren: 'pendek' }])[0].tren).toBe('pendek'); expect(repairPlanItems(null)).toBeNull();
  });
  it('draf yang dulu ditolak karena tren > 200 kini lolos cek panjang', () => {
    const it = { id: 'MC-011', week: '2026-W48', platforms: ['instagram', 'tiktok', 'threads'], funnel: 'tofu', segment: 'umkm', angle: 'a', format: 'carousel', style: 'edukasi', cta: 'follow', sistem: 'website', masalahAudiens: 'm', tren: 'tren '.repeat(80), hypothesis: 'h' };
    const bad = validatePlan([it]).errors.join('|'); const good = validatePlan(repairPlanItems([it])).errors.join('|');
    expect(bad).toMatch(/tren/); expect(good).not.toMatch(/tren/);
  });
});

import { dedupeSumber, checkSumber } from '../scripts/megaclass/plan-core.mjs';
describe('sumber: dedupe dan BOFU', () => {
  const s = (u) => ({ judul: 'j', url: u, terbit: new Date().toISOString() });
  it('membuang butir yang memakai ulang URL, mempertahankan yang pertama', () => {
    const r = dedupeSumber([{ id: 'A', sumber: [s('https://x.id/1')] }, { id: 'B', sumber: [s('https://x.id/1')] }, { id: 'C', sumber: [s('https://x.id/2')] }]);
    expect(r.items.map((i) => i.id)).toEqual(['A', 'C']); expect(r.dropped).toEqual(['B']);
  });
  it('BOFU tanpa sumber lolos, TOFU tanpa sumber tetap ditolak', () => {
    expect(checkSumber([{ id: 'MC-14', funnel: 'bofu' }])).toEqual([]);
    expect(checkSumber([{ id: 'MC-15', funnel: 'tofu' }])[0]).toMatch(/wajib mengisi "sumber"/);
  });
});

describe('ensureBofu', () => {
  const mk = (id, funnel, style = 'edukasi') => ({ id, week: '2026-W48', funnel, style, cta: 'follow' });
  it('mempromosikan MOFU terakhir bila minggu tanpa BOFU', () => {
    const r = ensureBofu([mk('A', 'tofu'), mk('B', 'mofu'), mk('C', 'tofu'), mk('D', 'mofu')]);
    expect(r.promoted).toEqual(['D']); expect(r.items[3]).toMatchObject({ funnel: 'bofu', cta: 'wa' }); expect(r.items[1].funnel).toBe('mofu');
  });
  it('tidak mengubah minggu yang sudah punya BOFU', () => {
    expect(ensureBofu([mk('A', 'tofu'), mk('B', 'bofu')]).promoted).toEqual([]);
  });
});

describe('repairPlanItems experiment', () => {
  it('membuang experiment yang bukan objek lengkap, mempertahankan yang valid', () => {
    const r = repairPlanItems([{ id: 'A', experiment: 'ya' }, { id: 'B', experiment: null }, { id: 'C', experiment: { id: 'exp-1', variable: 'angle' } }]);
    expect('experiment' in r[0]).toBe(false); expect('experiment' in r[1]).toBe(false); expect(r[2].experiment.id).toBe('exp-1');
  });
});
