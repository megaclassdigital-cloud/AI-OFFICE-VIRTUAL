import { describe, it, expect } from 'vitest';
import { checkTikTokListing, listingNote } from '../scripts/autopost/tiktok.mjs';

const fakePage = (text) => ({ evaluate: async () => text, waitForTimeout: async () => {} });

describe('verifikasi daftar konten TikTok (setelah konfirmasi URL)', () => {
  it('baris tayang normal: ditemukan tanpa peringatan', async () => {
    const c = await checkTikTokListing({ page: fakePage('Posts Bikin website bukan cuma soal ada, tapi hasil Nov 25 Everyone 0 0 0'), title: 'Bikin website bukan cuma soal ada, tapi hasil' });
    expect(c.found).toBe(true); expect(listingNote(c)).toBeUndefined();
  });
  it('"Content under review" dan "Only me" dilaporkan sebagai peringatan', async () => {
    const t = 'Follow kami untuk tips website yang benar-benar ubah angka';
    const c = await checkTikTokListing({ page: fakePage(`Posts ${t} Only me Content under review 0 0 0`), title: t });
    expect(c.found && c.underReview && c.onlyMe).toBe(true); expect(listingNote(c)).toMatch(/ditinjau/);
    expect(listingNote({ found: true, onlyMe: true })).toMatch(/Only me/);
  });
  it('baris belum terlihat: dilaporkan, tidak melempar galat', async () => {
    const c = await checkTikTokListing({ page: fakePage('Posts kosong'), title: 'Judul yang cukup panjang untuk dicocokkan', timeoutMs: 10 });
    expect(c.found).toBe(false); expect(listingNote(c)).toMatch(/belum terlihat/);
  });
  it('judul terlalu pendek tidak dicocokkan (hindari salah cocok)', async () => {
    const c = await checkTikTokListing({ page: fakePage('apa saja'), title: 'Hai' });
    expect(c.found).toBe(false);
  });
});
