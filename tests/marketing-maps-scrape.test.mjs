import { describe, it, expect } from 'vitest';
import { cleanSocial, normPhone, findEntity, findPersonnel, placeKey, toCsv } from '../scripts/marketing/maps-scrape.mjs';

describe('maps-scrape (murni)', () => {
  it('normPhone: nomor Indonesia → 62..., selain itu null', () => {
    expect(normPhone('0812-3456-7890')).toBe('6281234567890');
    expect(normPhone('+62 21 555 1234')).toBe('622155512 34'.replace(' ', ''));
    expect(normPhone('021')).toBeNull();
    expect(normPhone('+1 415 555 0100')).toBeNull();
  });
  it('findEntity: PT/CV, bukan platform besar', () => {
    const r = findEntity('Hak cipta PT Maju Jaya Sentosa. Mitra CV Karya Bersama, PT Google Indonesia');
    expect(r).toContain('PT Maju Jaya Sentosa'); expect(r.join()).not.toMatch(/Google/);
  });
  it('findPersonnel: nama berkapital dengan jabatan eksplisit', () => {
    const r = findPersonnel('Budi Santoso, Pemilik klinik kami. Direktur: Ani Wijaya. Hubungi kami sekarang');
    expect(r.map((x) => x.nama)).toEqual(expect.arrayContaining(['Budi Santoso', 'Ani Wijaya']));
  });
  it('findPersonnel tidak menangkap "DR" di dalam kata (DREAM) dan membuang kalimat promosi', () => {
    expect(findPersonnel('DREAM DERMIS Make Your Skin Glow. Ahli Ditangani Langsung Oleh dokter')).toEqual([]);
  });
  it('cleanSocial: hanya profil, bukan reel/CDN/profile.php', () => {
    expect(cleanSocial(['https://www.instagram.com/reel/Cs1/', 'https://www.instagram.com/estetiderma/?x=1', 'https://scontent.cdninstagram.com/a.jpg', 'https://www.facebook.com/profile.php'])).toEqual(['https://www.instagram.com/estetiderma/']);
  });
  it('placeKey memakai place id; toCsv menggandakan tanda kutip', () => {
    expect(placeKey('https://x/maps/place/A/data=!4m7!1s0x2e69f:0xabc123!8m2')).toBe('0x2e69f:0xabc123');
    expect(toCsv([{ nama: 'Toko "A"', kontak: {} }])).toContain('"Toko ""A"""');
  });
});
