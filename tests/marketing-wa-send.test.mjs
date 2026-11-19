import { describe, it, expect } from 'vitest';
import { greetNow } from '../scripts/marketing/wa-send.mjs';

const at = (h) => Date.parse('2026-11-19T00:00:00Z') + (h - 7) * 3600e3; // jam WIB
describe('greetNow', () => {
  it('mengikuti jam WIB saat kirim', () => {
    const m = 'Selamat siang Bapak/Ibu, saya Farrel dari Mega Class Digital.';
    expect(greetNow(m, at(9))).toMatch(/^Selamat pagi Bapak/);
    expect(greetNow(m, at(13))).toMatch(/^Selamat siang Bapak/);
    expect(greetNow(m, at(16))).toMatch(/^Selamat sore Bapak/);
    expect(greetNow(m, at(19))).toMatch(/^Selamat malam Bapak/);
  });
});
