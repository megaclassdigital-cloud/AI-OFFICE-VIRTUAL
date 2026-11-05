import { describe, it, expect } from 'vitest';
import { slopErrors, visualClicheErrors } from '../scripts/slop-check.mjs';
const rules = { enforceFromIso: '2026-11-05T00:00:00Z' };
const mk = (slides, over = {}) => ({ createdAt: '2026-11-06T00:00:00Z', contentMeta: { angleType: 'hot_take' }, slides, ...over });
const s = (index, heading, body = 'Isi singkat bersumber.', extra = {}) => ({ index, role: 'point', heading, body, ...extra });

describe('slopErrors', () => {
  it('teks spesifik lolos', () => { expect(slopErrors(mk([s(1, 'Claude jawab 3x lebih cepat?', 'Uji internal: 2,1 detik vs 6,4 detik.')]), rules)).toEqual([]); });
  it('konten lama tidak diperiksa', () => { expect(slopErrors({ createdAt: '2026-10-01T00:00:00Z', slides: [s(1, 'Di era digital ini')] }, rules)).toEqual([]); });
  it('menolak frasa klise dan kosakata khas mesin', () => {
    const e = slopErrors(mk([s(1, 'Di era digital ini', 'Tidak dapat dipungkiri, solusi ini revolusioner dan komprehensif.')]), rules);
    expect(e.length).toBeGreaterThanOrEqual(3);
    expect(e.every((x) => x.startsWith('slide 1: [R-SLOP]'))).toBe(true);
  });
  it('menolak emoji klise dan tanda seru berlebih', () => {
    expect(slopErrors(mk([s(1, 'Wow!!', 'Keren banget 🚀')]), rules).length).toBe(2);
  });
  it('tanda pisah panjang maksimal satu per carousel', () => {
    expect(slopErrors(mk([s(1, 'A — B', 'C — D')]), rules).some((x) => x.includes('tanda pisah'))).toBe(true);
  });
  it('pola "bukan sekadar X, tapi Y" dua kali ditolak, sekali boleh', () => {
    const one = mk([s(1, 'Bukan sekadar chatbot, tapi rekan kerja', 'Detail.'), s(2, 'Fitur', 'Detail.')]);
    expect(slopErrors(one, rules)).toEqual([]);
    const two = mk([s(1, 'Bukan sekadar chatbot, tapi rekan kerja', 'x'), s(2, 'Bukan hanya cepat, tetapi akurat', 'y')]);
    expect(slopErrors(two, rules).some((x) => x.includes('bukan sekadar'))).toBe(true);
  });
  it('tiga judul diawali kata yang sama ditolak', () => {
    const c = mk([s(1, 'Cara satu'), s(2, 'Cara dua'), s(3, 'Cara tiga')]);
    expect(slopErrors(c, rules).some((x) => x.includes('diawali kata sama'))).toBe(true);
  });
});

describe('visualClicheErrors', () => {
  it('menolak klise visual AI, menerima tangkapan layar nyata', () => {
    expect(visualClicheErrors(mk([s(1, 'x', 'y', { visualIdea: 'robot menyentuh otak biru neon' })]), rules)[0]).toMatch(/^slide 1: \[R-KLISE-VISUAL\]/);
    expect(visualClicheErrors(mk([s(1, 'x', 'y', { visualIdea: 'tangkapan layar halaman rilis resmi dengan tabel harga' })]), rules)).toEqual([]);
  });
});
