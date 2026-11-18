import { describe, it, expect } from 'vitest';
import { renderOutreachReport, statusOf } from '../scripts/marketing/outreach-report.mjs';

const NOW = Date.parse('2026-11-18T08:00:00Z'); // 15.00 WIB
const base = (over = {}) => ({ nowMs: NOW, settings: { email_aktif: true, email_pengirim: 'a@outlook.com', email_maks_per_hari: 5, tanda_tangan: 'Farrel' }, wa: { ready: 1, total: 2, startDate: null }, db: { total: 3, website: 2, email: 1, phone: 3 },
  email: { startDate: '2026-11-18', cap: 3, warmupDay: '2026-11-18', sentToday: 1, pausedUntilMs: 0, slots: [NOW - 3600e3, NOW + 600e3, NOW + 3600e3], rejects: [{ at: '2026-11-18T05:00:00Z', to: 'x@y.id', subject: 'S', alasan: 'isi harus 200-900 karakter' }], writing: true, ledger: [{ at: '2026-11-18T07:55:00Z', type: 'warmup', to: 'o@gmail.com', via: 'outlook' }],
    queue: [
      { to: 'sent@a.id', nama: 'A', subject: 'Subjek terkirim', body: 'Isi A baris1\nbaris2', status: 'terkirim', sentAt: '2026-11-18T07:30:00Z', via: 'outlook', addedAt: '2026-11-18T06:00:00Z' },
      { to: 'siap@b.id', nama: 'B', subject: 'Subjek siap', body: 'Isi B', temuan: 'situs lambat di ponsel', status: 'siap', addedAt: '2026-11-18T06:30:00Z' },
      { to: 'err@c.id', nama: 'C', subject: 'Subjek error', body: 'Isi C', status: 'siap', tries: 2, lastTry: { at: '2026-11-18T07:00:00Z', hasil: 'error', detail: 'tombol Kirim tidak muncul' }, addedAt: '2026-11-18T06:40:00Z' },
    ], ...over } });

describe('outreach-report', () => {
  it('status terbaca manusia', () => {
    expect(statusOf({ status: 'terkirim' })).toMatch(/Terkirim/); expect(statusOf({ status: 'siap' })).toMatch(/menunggu jadwal/);
    expect(statusOf({ status: 'siap', lastTry: { hasil: 'error' } })).toMatch(/Error/); expect(statusOf({ status: 'gagal-alamat' })).toMatch(/pentalan/);
  });
  it('memuat ringkasan, jadwal, daftar, isi lengkap, penolakan', () => {
    const md = renderOutreachReport(base());
    expect(md).toMatch(/Siap dikirim \| \*\*2\*\*/); expect(md).toMatch(/Terkirim hari ini \| \*\*1\*\* dari batas \*\*3\*\*/);
    expect(md).toMatch(/## Jadwal reach hari ini/); expect(md).toMatch(/siap@b\.id/); expect(md).toMatch(/err@c\.id/);
    expect(md).toMatch(/> Isi A baris1\n> baris2/); expect(md).toMatch(/Farrel[\s\S]*STOP/); // tanda tangan + jalan keluar ikut tampil
    expect(md).toMatch(/Percobaan terakhir:.*tombol Kirim tidak muncul/); expect(md).toMatch(/Draf yang ditolak kode[\s\S]*isi harus 200-900/);
    expect(md).toMatch(/Agen sedang menulis draf \| ya/);
  });
  it('tanpa email: pesan kosong yang jelas', () => {
    const md = renderOutreachReport(base({ queue: [], slots: [], sentToday: 0, rejects: [], writing: false }));
    expect(md).toMatch(/Belum ada draf email/); expect(md).toMatch(/Belum ada slot/);
  });
});
