import { describe, it, expect } from 'vitest';
import { tightenText } from '../scripts/normalize-design-slots.mjs';

const templates = { 'hero-cover': { slots: { subtitle: { maxChars: 20 }, headline: { maxChars: 10 } } } };
const mk = (subtitle, headline = 'ok') => ({ slides: [{ index: 1, template: 'hero-cover', slots: { subtitle, headline } }] });

describe('tightenText', () => {
  it('membuang titik penutup bila itu satu-satunya kelebihan (kasus EDU-356: 101 dari 100)', () => {
    const r = tightenText(mk('aaaaaaaaaaaaaaaaaaaa.'), templates);
    expect(r.design.slides[0].slots.subtitle).toBe('aaaaaaaaaaaaaaaaaaaa');
    expect(r.fixes).toEqual([{ slide: 1, slot: 'subtitle', from: 21, to: 20 }]);
  });
  it('tidak memotong kata: kelebihan yang lebih besar dibiarkan ditolak', () => {
    const r = tightenText(mk('kalimat yang terlalu panjang sekali.'), templates);
    expect(r.fixes).toEqual([]); expect(r.design.slides[0].slots.subtitle).toBe('kalimat yang terlalu panjang sekali.');
  });
  it('membuang kalimat terakhir bila sisanya utuh dan memadai, tidak pernah memotong di tengah kalimat', () => {
    const r = tightenText(mk('Kalimat satu cukup. Kalimat dua kelebihan.'), templates);
    expect(r.design.slides[0].slots.subtitle).toBe('Kalimat satu cukup');
  });
  it('teks yang muat tidak disentuh', () => {
    expect(tightenText(mk('pendek.'), templates).fixes).toEqual([]);
  });
});

import { pruneEmphasis } from '../scripts/normalize-design-slots.mjs';
describe('pruneEmphasis: slot tombol', () => {
  it('kata tekanan yang hanya ada di slot action dibuang (kontras 1 di tombol; EDU-356 slide 6)', () => {
    const tpl = { cta: { slots: { heading: {}, action: {} } } };
    const d = { slides: [{ index: 6, template: 'cta', emphasis: ['Coba', 'Opus'], slots: { heading: 'Cek Opus sekarang', action: 'Coba Claude' } }] };
    const r = pruneEmphasis(d, tpl);
    expect(r.design.slides[0].emphasis).toEqual(['Opus']);
    expect(r.fixes).toEqual([{ slide: 6, from: 'Coba', to: null }]);
  });
});
