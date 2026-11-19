import { describe, it, expect } from 'vitest';
import { hasRecentSentRow } from '../scripts/marketing/outlook-web.mjs';

// 19 Nov 2026 (Kamis) 10.00 WIB = 03.00 UTC
const NOW = Date.parse('2026-11-19T03:00:00Z');
const q = { to: 'farrelkha@gmail.com', subject: 'Uji pengirim Mega Class 1000', nowMs: NOW };

describe('hasRecentSentRow', () => {
  it('menerima baris baru bersubjek dan penerima sama', () => {
    expect(hasRecentSentRow(['F farrelkha@gmail.com Uji pengirim Mega Class 1000 Kam 09.58 Ini email uji'], q)).toBe(true);
    expect(hasRecentSentRow(['F farrelkha@gmail.com Uji pengirim Mega Class 1000 09.58 Ini email uji'], q)).toBe(true);
  });
  it('menolak baris lama bersubjek sama (bug 19 Nov)', () => {
    expect(hasRecentSentRow(['F farrelkha@gmail.com Uji pengirim Mega Class 1000 Rab 13.36 Ini email uji'], q)).toBe(false);
    expect(hasRecentSentRow(['F farrelkha@gmail.com Uji pengirim Mega Class 1000 Kam 08.00 Ini email uji'], q)).toBe(false);
  });
  it('menolak penerima atau subjek berbeda, dan baris tanpa waktu', () => {
    expect(hasRecentSentRow(['D dreamdermis@gmail.com Uji pengirim Mega Class 1000 Kam 09.58'], q)).toBe(false);
    expect(hasRecentSentRow(['F farrelkha@gmail.com Subjek lain Kam 09.58'], q)).toBe(false);
    expect(hasRecentSentRow(['F farrelkha@gmail.com Uji pengirim Mega Class 1000'], q)).toBe(false);
    expect(hasRecentSentRow([], q)).toBe(false);
  });
});
