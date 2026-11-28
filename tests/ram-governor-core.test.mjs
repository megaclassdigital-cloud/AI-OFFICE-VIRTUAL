import { describe, it, expect } from 'vitest';
import { snapshot, gate, GOV } from '../scripts/ram-governor-core.mjs';

const T = 1_000_000;
describe('ram-governor-core', () => {
  it('RAM lega: ketiga divisi boleh', () => {
    const s = snapshot({ freeMB: 2000, prev: null, nowMs: T });
    expect(s.allowed).toEqual({ marketing: true, mega: true, edukasiai: true }); expect(s.held).toEqual([]);
  });
  it('RAM menipis: yang ditahan lebih dulu mega saja, bukan semuanya', () => {
    const a = snapshot({ freeMB: 2000, prev: null, nowMs: T });
    const b = snapshot({ freeMB: 800, prev: a, nowMs: T + 30_000 }); // 700 <= 800 < 900 (GOV.allMB): hanya mega ditahan
    expect(b.allowed).toEqual({ marketing: true, mega: false, edukasiai: true });
  });
  it('turun satu tingkat per langkah walau RAM sangat tipis; baru edukasiai ditahan setelah jeda', () => {
    const a = snapshot({ freeMB: 2000, prev: null, nowMs: T });
    const b = snapshot({ freeMB: 300, prev: a, nowMs: T + 30_000 }); expect(b.level).toBe(2);
    const c = snapshot({ freeMB: 300, prev: b, nowMs: T + 35_000 }); expect(c.level).toBe(2); // belum lewat jeda
    const d = snapshot({ freeMB: 300, prev: b, nowMs: T + 30_000 + GOV.dropDwellMs }); expect(d.allowed).toEqual({ marketing: true, mega: false, edukasiai: false });
  });
  it('marketing tidak pernah ditahan', () => {
    let s = snapshot({ freeMB: 100, prev: null, nowMs: T }); for (let i = 1; i < 6; i++) s = snapshot({ freeMB: 100, prev: s, nowMs: T + i * 60_000 });
    expect(s.allowed.marketing).toBe(true); expect(s.level).toBe(1);
  });
  it('membuka lagi butuh histeresis dan jeda, satu divisi sekali', () => {
    const lo = snapshot({ freeMB: 300, prev: null, nowMs: T }); expect(lo.level).toBe(1);
    expect(snapshot({ freeMB: GOV.twoMB + 10, prev: lo, nowMs: T + 120_000 }).level).toBe(1); // belum melewati histeresis
    const up = snapshot({ freeMB: 3000, prev: lo, nowMs: T + 120_000 }); expect(up.level).toBe(2); // satu tingkat dulu
    expect(snapshot({ freeMB: 3000, prev: up, nowMs: T + 120_001 }).level).toBe(2); // belum lewat jeda
    expect(snapshot({ freeMB: 3000, prev: up, nowMs: T + 120_000 + GOV.dwellMs }).level).toBe(3);
  });
  it('gate: ditahan, diizinkan, dan basi/tak dikenal kembali ke aturan lama', () => {
    const s = snapshot({ freeMB: 800, prev: snapshot({ freeMB: 2000, prev: null, nowMs: T }), nowMs: T + 30_000 });
    expect(gate(s, 'mega', s.at + 1000)).toMatchObject({ known: true, allow: false, code: 'ram-prioritas' });
    expect(gate(s, 'edukasiai', s.at + 1000)).toMatchObject({ known: true, allow: true });
    expect(gate(s, 'mega', s.at + GOV.staleMs + 1)).toEqual({ known: false, allow: true });
    expect(gate(null, 'mega', T)).toEqual({ known: false, allow: true });
  });
});
