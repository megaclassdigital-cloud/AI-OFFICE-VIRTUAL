import { describe, it, expect, afterEach } from 'vitest';
import { BRANDS, DEFAULT_BRAND, PLATFORMS, SEARCH_PROFILE, chromeArgs, portFor, profileDirFor, revealWindow } from '../scripts/autopost/social-login.mjs';

const fwd = (p) => p.split(String.fromCharCode(92)).join('/');

describe('merek (akun) dengan profil Chrome terpisah', () => {
  it('EdukasiAI tetap memakai jalur dan port lama (tidak ada perubahan perilaku)', () => {
    expect(DEFAULT_BRAND).toBe('edukasiai');
    expect(fwd(profileDirFor('instagram'))).toMatch(/workspace\/browser-profile-social\/instagram$/);
    expect(portFor('instagram')).toBe(9341); expect(portFor('tiktok')).toBe(9342);
  });

  it('Mega Class: profil sendiri per platform dan port berbeda dari EdukasiAI dan profil pencarian', () => {
    expect(fwd(profileDirFor('tiktok', 'megaclass'))).toMatch(/workspace\/browser-profile-social\/megaclass\/tiktok$/);
    expect(portFor('instagram', 'megaclass')).toBe(9351); expect(portFor('tiktok', 'megaclass')).toBe(9352);
    const ports = Object.keys(BRANDS).flatMap((b) => Object.keys(PLATFORMS).map((p) => portFor(p, b)));
    expect(new Set([...ports, SEARCH_PROFILE.port]).size).toBe(ports.length + 1); // semua port unik
    const dirs = Object.keys(BRANDS).flatMap((b) => Object.keys(PLATFORMS).map((p) => profileDirFor(p, b)));
    expect(new Set(dirs).size).toBe(dirs.length);
  });

  it('merek atau platform tak dikenal ditolak (tidak membuat folder profil sembarangan)', () => {
    expect(() => profileDirFor('tiktok', '../x')).toThrow(/merek tidak dikenal/);
    expect(() => portFor('tiktok', 'ngawur')).toThrow(/merek tidak dikenal/);
    expect(() => portFor('youtube', 'megaclass')).toThrow(/platform tidak dikenal/);
  });
});

describe('menonton browser otomatis', () => {
  const prev = process.env.AAO_SHOW_BROWSER;
  afterEach(() => { if (prev === undefined) delete process.env.AAO_SHOW_BROWSER; else process.env.AAO_SHOW_BROWSER = prev; });
  const args = () => chromeArgs({ dir: 'D:/p', port: 9352, url: 'https://x.test/', headless: false, offscreen: true });

  it('bawaan: di luar layar; AAO_SHOW_BROWSER=1: di layar (render tetap penuh)', () => {
    delete process.env.AAO_SHOW_BROWSER;
    expect(args()).toContain('--window-position=-32000,0');
    process.env.AAO_SHOW_BROWSER = '1';
    expect(args().some((x) => /window-position/.test(x))).toBe(false);
    expect(args().join(' ')).not.toMatch(/enable-automation/);
  });

  it('revealWindow mengembalikan false bila tidak ada Chrome di port itu (bukan galat)', async () => {
    expect(await revealWindow(59999, { show: true })).toBe(false);
  }, 15000);
});
