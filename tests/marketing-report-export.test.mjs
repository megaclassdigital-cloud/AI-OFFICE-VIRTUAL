import { describe, it, expect } from 'vitest';
import { buildSheets, toXlsx, toHtml, planSend, parseTargets, parseFormats } from '../scripts/marketing/report-export.mjs';

const NOW = Date.parse('2026-11-19T02:00:00Z'); // 09.00 WIB
const base = { laporan_wa_aktif: true, laporan_wa_tujuan: '081234567890\n+62 812-1111-2222, 0812345', laporan_wa_jam: 8, laporan_wa_format: 'xlsx,pdf' };

describe('nomor dan format tujuan', () => {
  it('menormalkan 08.. dan +62, membuang nomor tak valid dan duplikat', () => {
    expect(parseTargets('081234567890\n6281234567890, 0812345, abc')).toEqual(['6281234567890']);
    expect(parseTargets('+62 812-1111-2222;081211112222')).toEqual(['6281211112222']);
  });
  it('format default xlsx,pdf dan hanya format dikenal', () => {
    expect(parseFormats(undefined)).toEqual(['xlsx', 'pdf']);
    expect(parseFormats('pdf,exe')).toEqual(['pdf']);
  });
});

describe('planSend', () => {
  it('harian: kirim setelah jam yang diatur, hanya ke nomor yang belum menerima hari itu', () => {
    const p = planSend({ settings: base, state: { done: { 'daily:2026-11-19': ['6281234567890'] } }, nowMs: NOW });
    expect(p.reason).toBe('harian'); expect(p.targets).toEqual(['6281211112222']);
  });
  it('harian: belum jam kirim atau tidak aktif = tidak ada tugas', () => {
    expect(planSend({ settings: { ...base, laporan_wa_jam: 10 }, nowMs: NOW })).toBeNull();
    expect(planSend({ settings: { ...base, laporan_wa_aktif: false }, nowMs: NOW })).toBeNull();
  });
  it('semua nomor sudah menerima = tidak mengirim ulang', () => {
    expect(planSend({ settings: base, state: { done: { 'daily:2026-11-19': ['6281234567890', '6281211112222'] } }, nowMs: NOW })).toBeNull();
  });
  it('tombol Kirim sekarang: jalan walau jadwal harian mati, sekali per permintaan', () => {
    const s = { ...base, laporan_wa_aktif: false, laporan_kirim_sekarang_at: '2026-11-19T01:50:00Z' };
    const p = planSend({ settings: s, nowMs: NOW }); expect(p.reason).toBe('permintaan'); expect(p.targets).toHaveLength(2);
    expect(planSend({ settings: s, state: { lastRequestMs: Date.parse('2026-11-19T01:50:00Z') }, nowMs: NOW })).toBeNull();
  });
  it('tanpa nomor tujuan atau tanpa format = tidak mengirim', () => {
    expect(planSend({ settings: { ...base, laporan_wa_tujuan: '' }, nowMs: NOW })).toBeNull();
    expect(planSend({ settings: { ...base, laporan_wa_format: 'doc' }, nowMs: NOW })).toBeNull();
  });
});

describe('lembar dan berkas', () => {
  const companies = [{ nama: 'PT Contoh <A>', badan_usaha: ['PT Contoh'], personil: [{ nama: 'Budi', jabatan: 'Direktur' }], kategori: 'Pabrik', kota: 'Tangerang', whatsapp: ['6281234567890'], email: ['a@b.id'], website: 'https://b.id', diambil_at: '2026-11-18T00:00:00Z' }];
  const outreach = [{ channel: 'email', tujuan: 'a@b.id', nama: 'PT Contoh', status: 'terkirim', subject: 'Halo', body: 'Isi\nbaris dua', tahap: 1, sent_at: '2026-11-18T03:00:00Z' }, { channel: 'whatsapp', tujuan: '6281234567890', nama: 'PT Contoh', status: 'siap', body: 'Selamat siang', tahap: 1 }];
  const sheets = buildSheets({ companies, outreach, nowMs: NOW });
  it('empat lembar dengan ringkasan benar', () => {
    expect(sheets.map((s) => s.name)).toEqual(['Ringkasan', 'Baru Hari Ini', 'Per Tanggal', 'Perusahaan', 'Email', 'WhatsApp']);
    expect(sheets[0].rows.find((r) => r[0] === 'Email: terkirim')[1]).toBe(1);
    expect(sheets[5].rows[0][1]).toBe('081234567890');
    expect(sheets[2].rows[0][1]).toBe(1); expect(sheets[2].head[0]).toMatch(/dihasilkan/);
    expect(sheets[3].rows[0][0]).toBe('Lama'); expect(sheets[3].rows[0][2]).toMatch(/2026/);
    expect(sheets[1].rows[0][0]).toMatch(/Tidak ada perusahaan baru/);
  });
  it('XLSX berupa zip dengan bagian wajib; PDF html meloloskan karakter khusus', () => {
    const z = toXlsx(sheets); expect(z.subarray(0, 2).toString()).toBe('PK');
    const text = z.toString('latin1'); for (const n of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet6.xml']) expect(text).toContain(n);
    const html = toHtml(sheets); expect(html).toContain('PT Contoh &lt;A&gt;'); expect(html).not.toContain('<A>');
  });
});

describe('laporan harian: data baru dipisah', () => {
  it('perusahaan yang diambil di tanggal laporan masuk Baru Hari Ini dan ditandai BARU', () => {
    const c = [{ nama: 'Baru Jaya', diambil_at: '2026-11-19T01:00:00Z', whatsapp: [], email: [] }, { nama: 'Lama Abadi', diambil_at: '2026-11-17T01:00:00Z', whatsapp: [], email: [] }];
    const sh = buildSheets({ companies: c, outreach: [], nowMs: NOW });
    expect(sh[1].rows.map((r) => r[0])).toEqual(['Baru Jaya']);
    expect(sh[3].rows.map((r) => [r[0], r[1]])).toEqual([['BARU', 'Baru Jaya'], ['Lama', 'Lama Abadi']]);
    expect(sh[0].rows.find((r) => /baru hari ini/i.test(r[0]))[1]).toBe(1);
  });
});
