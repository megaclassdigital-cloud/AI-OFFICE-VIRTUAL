import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { consolidate, normalizeWa, pickNext, readyCount, validateDraft } from '../scripts/marketing/prospects-core.mjs';
import { intake, shouldStart } from '../scripts/marketing/coldreach-lane.mjs';

const ok = (o = {}) => ({ nama: 'Klinik Cantik Sari', kategori: 'klinik', kota: 'Tangerang', whatsapp: '0812-3456-7890', website: null, temuan: 'Belum punya website, hanya Instagram dengan link kosong.', sumberUrl: 'https://instagram.com/kliniksari', source: 'web',
  pesanPertama: 'Selamat siang Bapak/Ibu, perkenalkan saya Farrel dari Mega Class Digital. Mohon maaf mengganggu waktunya. Kami membantu klinik membuat website. Saya sempat melihat Instagram Klinik Cantik Sari yang menampilkan layanan klinik. Kalau berkenan, boleh saya kirimkan contoh tampilannya? Jika belum diperlukan, tidak apa-apa.', ...o });

describe('prospek: nomor dan validasi', () => {
  it('menormalkan nomor Indonesia', () => {
    expect(normalizeWa('0812-3456-7890')).toBe('6281234567890'); expect(normalizeWa('+62 812 3456 7890')).toBe('6281234567890'); expect(normalizeWa('812345678901')).toBe('62812345678901');
    expect(normalizeWa('021-5551234')).toBeNull(); expect(normalizeWa('12345')).toBeNull();
  });
  it('menerima draf sah dan menolak yang cacat dengan alasan', () => {
    const r = validateDraft({ prospects: [ok(), ok({ nama: 'Bengkel B', whatsapp: '021555' }), ok({ whatsapp: '081299998888', pesanPertama: 'Halo Kak, mau tawarkan website murah untuk bisnis Kakak ya, cek https://x.co sekarang juga.' }), ok({ whatsapp: '081277776666', temuan: 'bagus' })] });
    expect(r.accepted).toHaveLength(1); expect(r.accepted[0].wa).toBe('6281234567890'); expect(r.rejected.map((x) => x.alasan).join('|')).toMatch(/nomor WhatsApp tidak valid.*temuan terlalu pendek/s);
  });
  it('menolak duplikat dan nomor di daftar tolak', () => {
    const e = [{ wa: '6281234567890' }];
    expect(validateDraft({ prospects: [ok()] }, { existing: e }).rejected[0].alasan).toMatch(/duplikat/);
    expect(validateDraft({ prospects: [ok()] }, { suppression: ['6281234567890'] }).rejected[0].alasan).toMatch(/daftar tolak/);
  });
  it('draf tanpa array ditolak', () => expect(validateDraft({}).ok).toBe(false));
  it('pickNext dan readyCount mengabaikan yang ditolak/sudah dikirim', () => {
    const ps = [{ wa: '1', status: 'terkirim', addedAt: '1' }, { wa: '2', status: 'siap', addedAt: '3' }, { wa: '3', status: 'siap', addedAt: '2' }, { wa: '4', status: 'siap', addedAt: '1' }];
    expect(pickNext(ps, ['4']).wa).toBe('3'); expect(readyCount(ps, ['4'])).toBe(2);
  });
  it('konsolidasi menggabungkan sumber untuk nomor sama, status tertinggi menang', () => {
    const c = consolidate([{ wa: '1', source: 'web', status: 'siap', temuan: 'a' }, { wa: '1', source: 'email', status: 'dibalas', temuan: 'bb' }, { wa: '2', source: 'web', status: 'siap', temuan: 'c' }]);
    expect(c).toHaveLength(2); expect(c[0].sources).toEqual(['web', 'email']); expect(c[0].status).toBe('dibalas');
  });
});

describe('lane riset prospek', () => {
  const base = { st: {}, ready: 3, freeMemMB: 900, hourWib: 10, runsToday: 0 };
  it('mulai bila stok kurang dan sumber daya cukup', () => expect(shouldStart(base).go).toBe(true));
  it('menahan: masih berjalan, jam sepi, RAM tipis, batas harian, stok cukup', () => {
    expect(shouldStart({ ...base, st: { issueId: 'x' } }).go).toBe(false); expect(shouldStart({ ...base, hourWib: 2 }).go).toBe(false);
    expect(shouldStart({ ...base, freeMemMB: 300 }).go).toBe(false); expect(shouldStart({ ...base, runsToday: 4 }).go).toBe(false); expect(shouldStart({ ...base, ready: 45 }).go).toBe(false);
  });
  it('intake menulis prospek dan ledger research dari draf agen', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')); const f = path.join(dir, 'd.json'); fs.writeFileSync(f, JSON.stringify({ prospects: [ok()] }));
    const r = intake({ draftFile: f, dir });
    expect(r.accepted).toHaveLength(1); expect(fs.readFileSync(path.join(dir, 'prospects.jsonl'), 'utf8')).toMatch(/6281234567890/); expect(fs.readFileSync(path.join(dir, 'ledger.jsonl'), 'utf8')).toMatch(/"type":"research"/);
    expect(intake({ draftFile: f, dir }).accepted).toHaveLength(0); // idempoten: duplikat tak masuk lagi
  });
});

describe('alat browser: ekstraksi kontak', async () => {
  const { extractContacts } = await import('../scripts/marketing/browse.mjs');
  it('mengekstrak email, telepon, nomor WhatsApp (dari tautan, tanpa duplikat), dan sosial', () => {
    const r = extractContacts('hubungi 0812-3456-7890 atau a@b.co', ['https://api.whatsapp.com/send?phone=628881107088&text=x', 'https://api.whatsapp.com/send?phone=628881107088&text=y', 'https://wa.me/6281234567890?text=z', 'https://instagram.com/x/']);
    expect(r.email).toEqual(['a@b.co']); expect(r.telepon).toEqual(['081234567890']); expect(r.whatsapp).toEqual(['628881107088', '6281234567890']); expect(r.sosial).toEqual(['https://instagram.com/x/']);
  });
});

describe('GSC: parser laporan Performance', async () => {
  const { parseTotals, parseRows } = await import('../scripts/marketing/gsc.mjs');
  it('membaca total dan baris tabel; tak terbaca = null', () => {
    const t = parseTotals('Total clicks\n1.2K\nTotal impressions\n34,500\nAverage CTR\n3.5%\nAverage position\n12.4');
    expect(t).toEqual({ clicks: 1200, impressions: 34500, ctr: 3.5, position: 12.4 });
    expect(parseTotals('kosong')).toEqual({ clicks: null, impressions: null, ctr: null, position: null });
    expect(parseRows('Top queries\tClicks\tImpressions\tCTR\tPosition\njasa website\t10\t200\t5%\t8.1\nx')).toEqual([{ item: 'jasa website', clicks: 10, impressions: 200, ctr: 5, position: 8.1 }]);
  });
});
