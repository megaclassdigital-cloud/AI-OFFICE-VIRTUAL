import { describe, it, expect } from 'vitest';
import { slopBriefErrors } from '../scripts/slop-check.mjs';

const brief = (over = {}) => ({ hook: 'Pesanan WhatsApp numpuk dan ada yang lupa dibalas', story: ['Toko kecil membalas chat jam berikutnya'], video: { scenes: [{ narration: 'Chat masuk terus tiap jam' }, { narration: 'Pelanggan menunggu lalu pergi' }] }, design: { headline: 'Chat tidak lagi terlewat', points: ['Balasan otomatis'], caption: 'Follow, like, dan komen: bagian mana yang paling bikin pusing?' }, ...over });

describe('R-SLOP untuk brief Mega', () => {
  it('brief spesifik dan lisan lolos', () => { expect(slopBriefErrors(brief())).toEqual([]); });
  it('frasa mesin dan klise pemasaran ditolak', () => {
    expect(slopBriefErrors(brief({ hook: 'Di era digital, tidak dapat dipungkiri website adalah kunci sukses' })).length).toBeGreaterThanOrEqual(3);
    expect(slopBriefErrors(brief({ story: ['Bawa bisnismu ke level berikutnya dengan solusi terbaik'] })).some((x) => /level berikutnya/.test(x))).toBe(true);
  });
  it('janji berlebihan ditolak', () => { expect(slopBriefErrors(brief({ hook: 'Website ini dijamin bikin usahamu laris' })).some((x) => /janji berlebihan/.test(x))).toBe(true); });
  it('tanda pisah panjang: satu boleh, dua ditolak', () => {
    expect(slopBriefErrors(brief({ story: ['Satu — saja'] }))).toEqual([]);
    expect(slopBriefErrors(brief({ story: ['Satu — dua', 'Tiga — empat'] })).some((x) => /tanda pisah/.test(x))).toBe(true);
  });
  it('ritme monoton: 4 narasi diawali kata sama ditolak, 3 masih boleh', () => {
    const sc = (n) => ({ video: { scenes: Array.from({ length: n }, (_, i) => ({ narration: `Kesalahan nomor ${i + 1} sering terjadi` })) } });
    expect(slopBriefErrors(brief(sc(3)))).toEqual([]);
    expect(slopBriefErrors(brief(sc(4))).some((x) => /kata sama/.test(x))).toBe(true);
  });
  it('emoji klise dan tanda seru ganda ditolak', () => { expect(slopBriefErrors(brief({ hook: 'Ayo mulai 🚀 sekarang!!' })).length).toBe(2); });
});
