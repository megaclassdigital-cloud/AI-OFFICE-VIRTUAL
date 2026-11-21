import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildDays, classifyLog, dayOf } from '../scripts/marketing/daily-model.mjs';
import { daysToSheets, toCsv, blocksOf } from '../scripts/marketing/daily-sheets.mjs';
import { toXlsx, toHtml, dailyCaption } from '../scripts/marketing/report-export.mjs';

// 20 Nov 2026 10:00 WIB = 03:00Z
const NOW = Date.parse('2026-11-20T03:00:00Z');
const base = () => buildDays({
  nowMs: NOW, keep: 5,
  emailLedger: [{ type: 'sent', to: 'a@x.com', at: '2026-11-20T02:00:00Z', market: 'id' }, { type: 'fail', to: 'b@x.com', at: '2026-11-19T08:00:00Z', market: 'us', hasil: 'timeout' }],
  emailQueue: [{ to: 'a@x.com', nama: 'PT A', subject: 'Halo', tahap: 1, verifiedAt: 'x' }],
  waLedger: [{ type: 'sent', prospectId: 'p1', wa: '6281', at: '2026-11-20T02:30:00Z' }],
  waProspects: [{ id: 'p1', nama: 'Toko B', wa: '6281' }],
  companies: [{ nama: 'PT A', diambil_at: '2026-11-20T01:00:00Z', pasar: 'id', email: ['a@x.com'], whatsapp: ['6281'] }, { nama: 'Co US', diambil_at: '2026-11-19T15:00:00Z', pasar: 'us', email: [], whatsapp: [] }],
  logLines: ['2026-11-20T02:00:00.000Z email terkirim: a@x.com', '2026-11-20T02:05:00.000Z dijeda (PAUSED)'],
  indexRequests: { 'https://x.com/a': { at: '2026-11-20T01:00:00Z', ok: true } },
  kpis: [{ id: 'lead', label: 'Lead', periodLabel: 'minggu ini', value: 1, target: 4, status: 'tertinggal' }],
  caps: { email: { '2026-11-20': 5 }, wa: { '2026-11-20': 5 } },
});

describe('model harian', () => {
  it('memisahkan data per hari WIB, terbaru di atas', () => {
    const d = base(); expect(d.map((x) => x.day)).toEqual(['2026-11-20', '2026-11-19', '2026-11-18', '2026-11-17', '2026-11-16']);
    expect(d[0].email).toHaveLength(1); expect(d[1].email[0].status).toBe('GAGAL'); expect(d[1].email[0].pasar).toBe('US');
    expect(d[0].database).toHaveLength(1); expect(d[1].database[0].pasar).toBe('US');
  });
  it('hari WIB bukan hari UTC', () => { expect(dayOf('2026-11-19T20:00:00Z')).toBe('2026-11-20'); });
  it('persen target dan progres KPI', () => {
    const t = base()[0]; expect(t.ringkas.email.pctTarget).toBe(20); expect(t.ringkas.wa.terkirim).toBe(1); expect(t.kpi[0].pct).toBe(25); expect(t.kpiPct).toBe(25);
    expect(t.ringkas.indexing.diajukan).toBe(1); expect(t.aktivitas).toHaveLength(1);
  });
  it('klasifikasi log: kebisingan dibuang, kejadian penting dikelompokkan', () => {
    expect(classifyLog('2026-11-20T02:05:00.000Z dijeda (PAUSED)')).toBeNull();
    expect(classifyLog('2026-11-20T02:00:00.000Z WhatsApp terkirim: x').agen).toBe('Prospek WhatsApp');
    expect(classifyLog('2026-11-20T02:00:00.000Z audit GSC: {}').agen).toBe('SEO Specialist');
    expect(classifyLog('2026-11-20T02:00:00.000Z galat: fetch failed').aktivitas).toMatch(/Galat/);
  });
});

describe('lembar harian', () => {
  it('lembar bertumpuk per hari, hanya hari berisi, dengan KPI dan rata-rata', () => {
    const s = daysToSheets(base()); expect(s.map((x) => x.name)).toEqual(['Ringkasan', 'Jadwal Harian', 'Aktivitas Harian', 'Cold Reach Email', 'Cold Reach WhatsApp', 'Database Perusahaan', 'GSC dan Indexing']);
    const em = blocksOf(s[3]); expect(em).toHaveLength(2); expect(em[0].title).toMatch(/20 Nov 2026/); expect(em[1].title).toMatch(/19 Nov 2026/);
    const sum = blocksOf(s[0]); expect(sum[0].rows.at(-1)[0]).toBe('RATA-RATA PROGRES KPI'); expect(sum[0].rows.at(-1)[4]).toBe('25%');
    expect(sum[1].rows.length).toBeLessThanOrEqual(3); // hari kosong tidak ditampilkan
  });
  it('CSV: judul, kepala, data, baris kosong, BOM', () => {
    const csv = toCsv(daysToSheets(base())[4]); expect(csv.charCodeAt(0)).toBe(0xfeff); expect(csv).toMatch(/Toko B/); expect(csv.split(String.fromCharCode(10)).length).toBeGreaterThan(3);
  });
  it('XLSX dan HTML dibangun dari blok', () => {
    const s = daysToSheets(base()); const x = toXlsx(s); expect(x.subarray(0, 2).toString()).toBe('PK'); expect(x.length).toBeGreaterThan(1000);
    const h = toHtml(s); expect(h).toMatch(/<h3>/); expect(h).toMatch(/Cold Reach Email/);
  });
  it('keterangan WhatsApp memuat persen target dan progres KPI', () => {
    const c = dailyCaption(base()[0]); expect(c).toMatch(/20%/); expect(c).toMatch(/Progres KPI rata-rata 25%/);
  });
  it('modul lembar di situs identik dengan di agen (satu definisi)', () => {
    const site = 'D:/Website Megaclass/Mega-Class-Digital-Legacy/lib/marketingDailySheets.js';
    if (!fs.existsSync(site)) return;
    const norm = (s) => s.replace(/\r\n/g, String.fromCharCode(10));
    expect(norm(fs.readFileSync(site, 'utf8'))).toBe(norm(fs.readFileSync(path.resolve(import.meta.dirname, '../scripts/marketing/daily-sheets.mjs'), 'utf8')));
  });
});

import { tidyText } from '../scripts/marketing/daily-sheets.mjs';
describe('tidyText', () => {
  it('tidak memotong di tengah kata dan membuang istilah mesin lama', () => {
    const t = tidyText('weekly-plan blocked (gagal): Paperclip cannot safely continue automatic recovery because the original assignee is not invokable. The source assignment was cancelled and nobody can resume it automatically from here.', 120);
    expect(t).not.toMatch(/paperclip/i); expect(t.endsWith('.') || t.endsWith('...')).toBe(true); expect(t.length).toBeLessThanOrEqual(125);
    expect(tidyText('indexing gagal: ', 50)).toBe('indexing gagal');
    expect(tidyText('**tebal** `kode`', 50)).toBe('tebal kode');
  });
});

import { buildAgenda } from '../scripts/marketing/daily-model.mjs';
describe('jadwal harian (timeline)', () => {
  it('menandai menunggu / berjalan / selesai / terlewat sesuai jam dan capaian', () => {
    const d = base()[0]; // 20 Nov, jam 10:00 WIB, email ID terkirim 1, WA 1/5, indexing 1
    const j = Object.fromEntries(buildAgenda(d, NOW).map((x) => [x.jam + '|' + x.kegiatan.slice(0, 18), x]));
    const by = (re) => buildAgenda(d, NOW).find((x) => re.test(x.kegiatan));
    expect(by(/WhatsApp/).status).toBe('berjalan'); expect(by(/WhatsApp/).capaian).toBe('1 / 5');
    expect(by(/Amerika/).status).toBe('menunggu'); expect(by(/Eropa/).status).toBe('menunggu');
    expect(by(/Artikel pagi/).status).toBe('berjalan'); expect(by(/Artikel malam/).status).toBe('menunggu');
    expect(Object.keys(j).length).toBeGreaterThan(8);
    const lewat = buildAgenda(d, NOW + 20 * 3600e3); // hari berikutnya: hari 20 Nov sudah lampau
    expect(lewat.find((x) => /Artikel pagi/.test(x.kegiatan)).status).toBe('terlewat'); expect(lewat.find((x) => /Indonesia$/.test(x.kegiatan)).status).toBe('selesai');
  });
  it('Minggu: WhatsApp libur', () => { const sun = buildDays({ nowMs: Date.parse('2026-11-22T03:00:00Z'), keep: 1 })[0]; expect(buildAgenda(sun, Date.parse('2026-11-22T03:00:00Z'))[0].status).toBe('libur'); });
});

describe('jadwal: slot email yang sudah diundi', () => {
  it('menampilkan jam persis tiap slot dan statusnya menurut jam dan jumlah terkirim', () => {
    const d = base()[0]; // 20 Nov 10:00 WIB, email terkirim 1
    const t = (hhmmWib) => Date.parse(`2026-11-20T${hhmmWib}:00+07:00`);
    const plan = { day: '2026-11-20', slots: [t('09:30'), t('10:20'), t('15:00')], markets: ['id', 'id', 'eu'] };
    const rows = buildAgenda(d, NOW, plan).filter((x) => /^Slot kirim email/.test(x.kegiatan));
    expect(rows.map((r) => r.jam)).toEqual(['09:30', '10:20', '15:00']);
    expect(rows.map((r) => r.status)).toEqual(['selesai', 'menunggu', 'menunggu']);
    const late = buildAgenda(d, Date.parse('2026-11-20T11:00:00+07:00'), plan).filter((x) => /^Slot kirim email/.test(x.kegiatan));
    expect(late[1].status).toBe('tertunda');
    expect(buildAgenda(d, NOW, { ...plan, day: '2026-11-19' }).some((x) => /^Slot kirim email/.test(x.kegiatan))).toBe(false);
  });
});
