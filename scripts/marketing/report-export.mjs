#!/usr/bin/env node
// report-export.mjs — laporan Marketing sebagai berkas XLSX + PDF, dikirim ke WhatsApp tujuan yang diatur admin di situs (Pengaturan > Laporan ke WhatsApp).
// Sumber data: berkas lokal yang sama dengan db-sync (perusahaan.jsonl, antrean email, prospek WhatsApp). Tanpa LLM, tanpa pustaka tambahan:
// XLSX ditulis sendiri (zip + XML), PDF dibuat Chromium Playwright, pengiriman lewat jembatan WhatsApp JARVIS (/send-media).
//   node scripts/marketing/report-export.mjs status          -> pengaturan, apa yang jatuh tempo, jembatan
//   node scripts/marketing/report-export.mjs build           -> hanya membuat berkas di workspace/marketing/reports-out/
//   node scripts/marketing/report-export.mjs tick            -> kirim bila jatuh tempo (harian pada jam yang diatur, atau tombol "Kirim sekarang")
//   node scripts/marketing/report-export.mjs send <nomor>    -> kirim ke satu nomor (uji), di luar jadwal
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildOutreachRows } from './outreach-rows.mjs';
import { toRow } from './db-sync.mjs';
import { loadDays } from './daily-model.mjs';
import { daysToSheets, blocksOf, toCsv, tidyText } from './daily-sheets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'workspace', 'marketing', 'reports-out');
const STATE = path.join(OUT, 'state.json');
const BRIDGE = () => `http://127.0.0.1:${Number(process.env.WHATSAPP_BRIDGE_PORT || 3000)}`;
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const wib = (ms) => new Date(ms + 7 * 3600e3);
const dayKey = (ms) => wib(ms).toISOString().slice(0, 10);
const out = (o) => console.log(JSON.stringify(o, null, 1));

// ---------- data ----------
const STATUS_ID = { siap: 'Menunggu jadwal', terjadwal: 'Menunggu jadwal', terkirim: 'Terkirim', dibalas: 'Dibalas', error: 'Error', alamat_gagal: 'Alamat gagal', dibatalkan: 'Dibatalkan' };
const ts = (v) => (v ? new Date(v).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) : '');
const show = (n) => String(n ?? '').replace(/^62/, '0');

const dateWib = (v) => (v ? new Date(Date.parse(v) + 7 * 3600e3).toISOString().slice(0, 10) : '');
const dateId = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('id-ID', { timeZone: 'UTC', dateStyle: 'medium' }) : '');

/** Murni: lembar laporan dari baris perusahaan (bentuk tabel marketing_companies) dan baris outreach. pdf = kolom ringkas untuk PDF. */
export function buildSheets({ companies = [], outreach = [], nowMs = Date.now(), kpis = [] }) {
  const email = outreach.filter((r) => r.channel === 'email'); const wa = outreach.filter((r) => r.channel === 'whatsapp');
  const cnt = (rows, st) => rows.filter((r) => r.status === st).length;
  const sorted = [...companies].sort((a, b) => String(b.diambil_at ?? '').localeCompare(String(a.diambil_at ?? '')));
  const today = dateWib(new Date(nowMs).toISOString()); const newToday = sorted.filter((c) => dateWib(c.diambil_at) === today);
  const days = [...new Set(sorted.map((c) => dateWib(c.diambil_at)).filter(Boolean))];
  const first = days.length ? dateId(days[days.length - 1]) : '-'; const last = days.length ? dateId(days[0]) : '-';
  const summary = {
    name: 'Ringkasan', head: ['Ukuran', 'Jumlah / keterangan'],
    rows: [
      ['LAPORAN', 'Marketing Mega Class Digital: database perusahaan hasil pengumpulan agen Marketing (Google Maps dan situs perusahaan) dan daftar cold reach email serta WhatsApp.'],
      ['Dibuat', ts(nowMs) + ' WIB'],
      ['Database dihasilkan', `${first} sampai ${last} (${days.length} hari pengumpulan). Rincian per tanggal ada di lembar "Per Tanggal"; tanggal ambil tiap perusahaan ada di kolom "Diambil" lembar "Perusahaan".`],
      ...kpis.map((k) => ['KPI: ' + k.label + ' (' + k.period + ', ' + k.periodLabel + ')', `${k.value ?? 'belum terbaca'} dari target ${k.target} (${k.status}); target naik ke ${k.nextTarget} bila tercapai ${k.raiseAfter}x berturut-turut (sekarang ${k.streak})`]),
      ['Perusahaan baru hari ini (' + dateId(dateWib(new Date(nowMs).toISOString())) + ')', newToday.length], ['Perusahaan di database (total)', companies.length], ['Punya WhatsApp', companies.filter((c) => c.whatsapp?.length).length], ['Punya email', companies.filter((c) => c.email?.length).length], ['Punya website', companies.filter((c) => c.website).length],
      ['Email: terkirim', cnt(email, 'terkirim') + cnt(email, 'dibalas')], ['Email: menunggu jadwal', cnt(email, 'siap') + cnt(email, 'terjadwal')], ['Email: dibalas', cnt(email, 'dibalas')], ['Email: error atau alamat gagal', cnt(email, 'error') + cnt(email, 'alamat_gagal')],
      ['WhatsApp: terkirim', cnt(wa, 'terkirim') + cnt(wa, 'dibalas')], ['WhatsApp: menunggu', cnt(wa, 'siap')], ['WhatsApp: dibalas', cnt(wa, 'dibalas')],
      ['Isi lembar', 'Baru Hari Ini = hanya perusahaan yang dihasilkan pada tanggal laporan ini (laporan harian). Per Tanggal = jumlah perusahaan yang dihasilkan tiap hari. Perusahaan = daftar lengkap, terbaru di atas. Email dan WhatsApp = pesan cold reach beserta waktu draf terbit, jadwal, dan terkirim.'],
    ],
  };
  const perDay = {
    name: 'Per Tanggal', head: ['Tanggal database dihasilkan', 'Perusahaan baru', 'Punya WhatsApp', 'Punya email', 'Punya website', 'Kota terbanyak'],
    rows: days.map((d) => { const g = sorted.filter((c) => dateWib(c.diambil_at) === d); const k = {}; for (const c of g) if (c.kota) k[c.kota] = (k[c.kota] ?? 0) + 1; const top = Object.entries(k).sort((a, b) => b[1] - a[1])[0];
      return [dateId(d), g.length, g.filter((c) => c.whatsapp?.length).length, g.filter((c) => c.email?.length).length, g.filter((c) => c.website).length, top ? `${top[0]} (${top[1]})` : '']; }),
  };
  const row = (c) => [c.nama, ts(c.diambil_at), (c.badan_usaha ?? []).join('; '), (c.personil ?? []).map((p) => `${p.nama} (${p.jabatan})`).join('; '), c.kategori, c.kota, c.alamat, c.maps_url, c.website,
    (c.telepon ?? []).join('; '), (c.whatsapp ?? []).join('; '), (c.email ?? []).join('; '), (c.sosial ?? []).join('; ')];
  const HEAD = ['Nama', 'Diambil (tanggal database dihasilkan)', 'Badan usaha', 'Personil', 'Kategori', 'Kota', 'Alamat', 'Link Maps', 'Website', 'Telepon', 'WhatsApp', 'Email', 'Sosial'];
  const fresh = {
    name: 'Baru Hari Ini', head: HEAD,
    rows: newToday.length ? newToday.map(row) : [['(Tidak ada perusahaan baru pada ' + dateId(today) + ')', ...HEAD.slice(1).map(() => '')]],
    pdf: [0, 1, 4, 5, 10, 11, 8],
  };
  const comp = {
    name: 'Perusahaan', head: ['Status', 'Nama', 'Diambil (tanggal database dihasilkan)', 'Badan usaha', 'Personil', 'Kategori', 'Kota', 'Alamat', 'Link Maps', 'Website', 'Telepon', 'WhatsApp', 'Email', 'Sosial'],
    rows: sorted.map((c) => [dateWib(c.diambil_at) === today ? 'BARU' : 'Lama', ...row(c)]),
    pdf: [0, 1, 2, 5, 6, 11, 12, 9],
  };
  const chan = (name, rows, isMail) => ({
    name, head: ['Nama', 'Tujuan', 'Tahap', 'Status', 'Draft terbit', 'Jadwal', 'Terkirim', ...(isMail ? ['Subjek'] : []), 'Isi pesan', 'Dasar pesan'],
    rows: rows.map((r) => [r.nama, isMail ? r.tujuan : show(r.tujuan), r.tahap === 2 ? 'follow up' : 'pertama', STATUS_ID[r.status] ?? r.status, ts(r.created_at), ts(r.scheduled_at), ts(r.sent_at), ...(isMail ? [r.subject] : []), r.body, r.temuan]),
    pdf: [0, 1, 3, 4, 6, isMail ? 7 : 7],
  });
  return [summary, fresh, perDay, comp, chan('Email', email, true), chan('WhatsApp', wa, false)];
}

/** Laporan HARIAN gaya ERP (keputusan owner 20 Nov 2026): satu model data dengan halaman admin (daily-model + daily-sheets), tabel bertumpuk per hari. */
export async function loadDaily(nowMs = Date.now()) {
  const days = await loadDays(nowMs); return { days, sheets: daysToSheets(days) };
}
export async function loadSheets(nowMs = Date.now()) { return (await loadDaily(nowMs)).sheets; }

// ---------- XLSX (zip + XML sendiri) ----------
const xmlEsc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

function zip(files) {
  const parts = []; const cd = []; let off = 0;
  for (const [name, data] of files) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'); const comp = zlib.deflateRawSync(buf); const nm = Buffer.from(name, 'utf8'); const crc = zlib.crc32(buf) >>> 0;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(0x21, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(buf.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(0x21, 14); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(buf.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, comp); cd.push(c, nm); off += 30 + nm.length + comp.length;
  }
  const cdBuf = Buffer.concat(cd); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cdBuf.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdBuf, e]);
}

export function toXlsx(sheets) {
  const safeName = (n, i) => String(n || `Lembar${i + 1}`).replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31);
  const sheetXml = (sh) => {
    const blocks = blocksOf(sh); const ncol = Math.max(1, ...blocks.map((b) => b.head.length));
    const width = Array.from({ length: ncol }, (_, c) => Math.min(60, Math.max(10, ...blocks.flatMap((b) => [b.head[c], ...b.rows.slice(0, 200).map((r) => r[c])]).map((v) => String(v ?? '').split('\n')[0].length + 2))));
    const cell = (v, r, c, s) => { const x = typeof v === 'number' && Number.isFinite(v) ? `<c r="${colName(c)}${r}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>` : `<c r="${colName(c)}${r}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xmlEsc(String(v ?? '').slice(0, 32000))}</t></is></c>`; return x; };
    // Tiap blok: baris judul (tebal), baris kepala (abu), baris data, satu baris kosong. Tabel per hari menumpuk ke bawah, terbaru di atas.
    const rows = []; let r = 0; const push = (cells, s) => { r++; const rr = r; rows.push(`<row r="${rr}">${cells.map((v, c) => cell(v, rr, c, typeof s === 'function' ? s(v) : s)).join('')}</row>`); };
    for (const b of blocks) { if (b.title) push([b.title], 3); push(b.head, 1); for (const row of b.rows) push(row, (v) => (v && String(v).includes('\n') ? 2 : 0)); r++; }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${width.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
  };
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(safeName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>'],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(files);
}

// ---------- PDF (Chromium Playwright) ----------
const hEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function toHtml(sheets, title = 'Laporan Marketing Mega Class Digital') {
  const trunc = (v) => tidyText(v, 200);
  const body = sheets.map((sh, n) => `<section${n ? ' class="brk"' : ''}><h2>${hEsc(sh.name)}</h2>${blocksOf(sh).map((b) => {
    const idx = b.pdf ?? b.head.map((_, i) => i);
    return `${b.title ? `<h3>${hEsc(b.title)}</h3>` : ''}<table><thead><tr>${idx.map((i) => `<th>${hEsc(b.head[i])}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${idx.map((i) => `<td>${hEsc(trunc(r[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }).join('')}</section>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${hEsc(title)}</title><style>@page{size:A4 landscape;margin:10mm}body{font:9px/1.35 Arial,sans-serif;color:#0f172a}h1{font-size:16px;margin:0 0 2px}h2{font-size:13px;margin:0 0 6px;padding:3px 6px;background:#0f172a;color:#fff;page-break-after:avoid}h3{font-size:11px;margin:12px 0 3px;color:#0f172a;page-break-after:avoid}.brk{page-break-before:always}p{margin:0 0 6px;color:#475569}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:2px 4px;text-align:left;vertical-align:top;word-break:break-word}th{background:#e2e8f0}tr{page-break-inside:avoid}thead{display:table-header-group}</style></head><body><h1>${hEsc(title)}</h1><p>Dibuat ${hEsc(ts(Date.now()))} WIB. Internal, jangan dibagikan ke pihak luar. Kolom tanggal menunjukkan kapan database tiap perusahaan dihasilkan agen Marketing.</p>${body}</body></html>`;
}

export async function toPdf(html, file) {
  await import('../playwright-env.mjs');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try { const page = await browser.newPage(); await page.setContent(html, { waitUntil: 'load' }); await page.pdf({ path: file, format: 'A4', landscape: true, printBackground: true, margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } }); }
  finally { await browser.close(); }
}

// ---------- jadwal (murni) ----------
export const parseTargets = (v) => [...new Set(String(v ?? '').split(/[\n,;]+/).map((t) => t.replace(/\D/g, '')).map((d) => (d.startsWith('0') ? '62' + d.slice(1) : d)).filter((n) => /^628\d{8,12}$/.test(n)))];
export const parseFormats = (v) => ['xlsx', 'csv', 'pdf'].filter((f) => String(v ?? 'xlsx,pdf').split(',').map((x) => x.trim()).includes(f));

/** Murni: apa yang harus dikirim sekarang. state.done = { kunci: [nomor yang sudah menerima] }. Null bila tidak ada. */
export function planSend({ settings, state = {}, nowMs = Date.now() }) {
  const targets = parseTargets(settings?.laporan_wa_tujuan); const formats = parseFormats(settings?.laporan_wa_format);
  if (!targets.length || !formats.length) return null;
  const done = state.done ?? {}; const pend = (key) => targets.filter((n) => !(done[key] ?? []).includes(n));
  const req = settings?.laporan_kirim_sekarang_at ? Date.parse(settings.laporan_kirim_sekarang_at) : NaN;
  if (Number.isFinite(req) && req > (state.lastRequestMs ?? 0) && nowMs - req < 24 * 3600e3) { const key = `req:${settings.laporan_kirim_sekarang_at}`; const p = pend(key); if (p.length) return { key, reason: 'permintaan', targets: p, formats, requestMs: req }; }
  if (settings?.laporan_wa_aktif) { const hour = wib(nowMs).getUTCHours(); const key = `daily:${dayKey(nowMs)}`; const p = pend(key); if (hour >= (Number(settings.laporan_wa_jam) || 0) && p.length) return { key, reason: 'harian', targets: p, formats }; }
  return null;
}

// ---------- kirim ----------
const bridge = () => fetch(BRIDGE() + '/health', { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => null);
export async function sendFile(phone, filePath, fileName, caption = '') {
  try {
    const res = await fetch(BRIDGE() + '/send-media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(180000), body: JSON.stringify({ chatId: phone + '@s.whatsapp.net', filePath, mediaType: 'document', fileName, caption: caption || undefined }) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok || b.success !== true) return { ok: false, detail: String(b.error || 'HTTP ' + res.status).slice(0, 300) };
    return { ok: true };
  } catch (e) { return { ok: false, detail: String(e.message).slice(0, 300) }; }
}

/** Murni: keterangan singkat untuk WhatsApp dari hari terbaru model harian. */
export function dailyCaption(d, nowMs = Date.now()) {
  if (!d) return `Laporan Marketing Mega Class Digital, ${ts(nowMs)} WIB.`; const r = d.ringkas; const kpi = d.kpi?.find((k) => /lead/i.test(k.label));
  return `Laporan harian Marketing Mega Class Digital, ${d.label}. Email terkirim ${r.email.terkirim}${r.email.target ? ` dari target ${r.email.target} (${r.email.pctTarget ?? 0}%)` : ''}, WhatsApp terkirim ${r.wa.terkirim}${r.wa.target ? ` dari target ${r.wa.target} (${r.wa.pctTarget ?? 0}%)` : ''}, balasan ${r.email.balasan + r.wa.balasan}, perusahaan baru ${r.database.baru}, indexing diajukan ${r.indexing.diajukan}.${d.kpiPct != null ? ` Progres KPI rata-rata ${d.kpiPct}%` : ''}${kpi ? ` (${kpi.label}: ${kpi.nilai ?? 'belum terbaca'} dari ${kpi.target})` : ''}${d.kpiPct != null ? '.' : ''}`;
}

export async function buildFiles(formats, nowMs = Date.now()) {
  fs.mkdirSync(OUT, { recursive: true });
  const { days, sheets } = await loadDaily(nowMs); const stamp = dayKey(nowMs); const files = [];
  if (formats.includes('xlsx')) { const f = path.join(OUT, `laporan-marketing-${stamp}.xlsx`); fs.writeFileSync(f, toXlsx(sheets)); files.push(f); }
  if (formats.includes('csv')) for (const sh of sheets) { const f = path.join(OUT, `laporan-marketing-${stamp}-${sh.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`); fs.writeFileSync(f, toCsv(sh)); files.push(f); }
  if (formats.includes('pdf')) { const f = path.join(OUT, `laporan-marketing-${stamp}.pdf`); await toPdf(toHtml(sheets), f); files.push(f); }
  return { files, caption: dailyCaption(days[0], nowMs) };
}

async function deliver(targets, formats, nowMs = Date.now()) {
  const hb = await bridge(); if (hb?.status !== 'connected') return { ok: false, galat: 'jembatan WhatsApp JARVIS tidak terhubung', sent: [] };
  const { files, caption } = await buildFiles(formats, nowMs); const sent = []; const fail = [];
  for (const n of targets) {
    let okAll = true;
    for (const [i, f] of files.entries()) { const r = await sendFile(n, f, path.basename(f), i === 0 ? caption : ''); if (!r.ok) { okAll = false; fail.push({ n: n.slice(0, 5) + '...', detail: r.detail }); break; } await new Promise((r2) => setTimeout(r2, 2500)); }
    if (okAll) sent.push(n);
  }
  return { ok: !fail.length, sent, fail, files: files.map((f) => path.basename(f)) };
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const settings = rd(path.join(ROOT, 'workspace/marketing/outreach-settings.json'), {}); const state = rd(STATE, { done: {} });
  if (cmd === 'status') return out({ aktif: !!settings.laporan_wa_aktif, jam: settings.laporan_wa_jam, format: parseFormats(settings.laporan_wa_format), tujuan: parseTargets(settings.laporan_wa_tujuan).length, jatuhTempo: planSend({ settings, state }), jembatan: (await bridge())?.status ?? null });
  if (cmd === 'build') { const r = await buildFiles(parseFormats(settings.laporan_wa_format)); return out({ files: r.files, caption: r.caption }); }
  if (cmd === 'send') { const n = parseTargets(arg); if (!n.length) return out({ galat: 'pakai: send <nomor-WhatsApp>' }); return out(await deliver(n, parseFormats(settings.laporan_wa_format))); }
  if (cmd === 'tick') {
    const plan = planSend({ settings, state }); if (!plan) return out({ tugas: null });
    const r = await deliver(plan.targets, plan.formats);
    state.done = { ...(state.done ?? {}) }; state.done[plan.key] = [...new Set([...(state.done[plan.key] ?? []), ...r.sent])];
    if (plan.reason === 'permintaan' && r.ok) state.lastRequestMs = Math.max(state.lastRequestMs ?? 0, plan.requestMs);
    state.done = Object.fromEntries(Object.entries(state.done).slice(-20)); state.last = { at: new Date().toISOString(), reason: plan.reason, ok: r.ok, sent: r.sent.length, fail: r.fail ?? [], galat: r.galat ?? null };
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(state, null, 1)); return out({ tugas: plan.reason, ...r });
  }
  out({ galat: 'perintah: status | build | tick | send <nomor>' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
