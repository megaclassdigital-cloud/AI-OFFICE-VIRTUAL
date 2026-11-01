import { describe, it, expect } from 'vitest';
import { periodKey, groupByPeriod, perContent } from '../scripts/usage-core.mjs';

const rows = [
  { d: '2026-10-26', a: 'Researcher', c: 'EDU-1', i: 80, o: 20, t: 100, f: 0 },   // Senin
  { d: '2026-10-31', a: 'Designer', c: 'EDU-1', i: 40, o: 10, t: 50, f: 1 },      // Sabtu, minggu yang sama
  { d: '2026-11-01', a: 'QA', c: 'EDU-2', i: 8, o: 2, t: 10, f: 0 },              // Minggu, minggu yang sama, bulan berbeda
  { d: '2026-11-02', a: 'QA', c: null, i: 4, o: 1, t: 5, f: 0 },
];
describe('token per periode dan per konten', () => {
  it('kunci minggu = Senin, bulan = YYYY-MM', () => {
    expect(periodKey('2026-10-31', 'minggu')).toBe('2026-10-26'); expect(periodKey('2026-11-01', 'minggu')).toBe('2026-10-26');
    expect(periodKey('2026-11-02', 'minggu')).toBe('2026-11-02'); expect(periodKey('2026-11-01', 'bulan')).toBe('2026-11'); expect(periodKey('2026-10-31', 'hari')).toBe('2026-10-31');
  });
  it('groupByPeriod menjumlah token dan token terbuang', () => {
    expect(groupByPeriod(rows, 'minggu').map((x) => [x.key, x.total, x.wasted])).toEqual([['2026-10-26', 160, 50], ['2026-11-02', 5, 0]]);
    expect(groupByPeriod(rows, 'bulan').map((x) => [x.key, x.total])).toEqual([['2026-10', 150], ['2026-11', 15]]);
  });
  it('perContent: terbesar dulu, rincian per agent, filter hari, konten tanpa kode diabaikan', () => {
    const all = perContent(rows);
    expect(all.map((x) => [x.key, x.total, x.runs])).toEqual([['EDU-1', 150, 2], ['EDU-2', 10, 1]]);
    expect(all[0].agents).toEqual({ Researcher: 100, Designer: 50 }); expect(all[0].wasted).toBe(50);
    expect(perContent(rows, '2026-11-01').map((x) => x.key)).toEqual(['EDU-2']);
  });
});
