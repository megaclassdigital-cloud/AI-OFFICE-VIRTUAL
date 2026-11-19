#!/usr/bin/env node
// gsc-audit.mjs — analis Search Console: membuka browser Mega Class (sesi Google yang sudah login) dan membaca SEMUA aspek GSC:
// indexing (alasan tidak terindeks + daftar URL-nya), peta situs, performa menurut kueri/halaman/negara/perangkat/tampilan, tautan,
// Core Web Vitals, statistik crawl, tindakan manual, keamanan, dan pesan. Lalu KODE menganalisis (aturan deterministik) dan menulis temuan + tindakan.
// BACA-SAJA: tidak mengklik tombol aksi apa pun, tidak mengubah setelan Search Console. Antarmuka Indonesia dan Inggris sama-sama dikenali.
//   node scripts/marketing/gsc-audit.mjs collect   -> workspace/marketing/seo/gsc-audit.json  (+ riwayat gsc-audit-history.jsonl)
//   node scripts/marketing/gsc-audit.mjs report    -> reports/seo/gsc-audit-YYYY-MM-DD.md dari data terakhir
//   node scripts/marketing/gsc-audit.mjs run       -> collect lalu report
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/seo');
const LATEST = path.join(DIR, 'gsc-audit.json'); const HIST = path.join(DIR, 'gsc-audit-history.jsonl');
const REPORTS = path.join(ROOT, 'reports/seo');
const PROP = 'https://megaclassdigital.com/';
const SC = 'https://search.google.com/search-console/';

// ---------- parser murni (teks halaman -> data) ----------
const num = (s) => { const n = Number(String(s ?? '').replace(/[.\s]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const after = (t, re) => { const m = re.exec(t); return m ? num(m[1]) : null; };
const body = (t) => { const i = String(t).indexOf('PrivasiPersyaratan'); return i >= 0 ? String(t).slice(i + 18) : String(t); }; // buang menu samping
const VALID = /^(Tidak dimulai|Gagal|Lulus|Dimulai|Sedang berjalan|Tidak ada|Not started|Failed|Passed|Started|N\/A)$/i;

export function parseIndexing(t) {
  const b = body(t);
  const notIndexed = after(b, /(?:Tidak diindeks|Not indexed)\s+(\d+)/i); const indexed = after(b, /(?:^|\n)\s*(?:Terindeks|Indexed)\s+(\d+)/i);
  const sec = b.slice(Math.max(0, b.search(/Penyebab halaman tidak diindeks|Why pages aren.t indexed/i)));
  const lines = sec.split('\n').map((l) => l.trim()).filter(Boolean); const reasons = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(.+?)\t(Sistem Google|Situs Anda|Google systems|Website)$/i.exec(lines[i]); if (!m) continue;
    let validation = null, pages = null;
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) { if (validation == null && VALID.test(lines[j])) validation = lines[j]; else if (pages == null && /^\d+$/.test(lines[j])) pages = Number(lines[j]); }
    reasons.push({ reason: m[1].trim(), source: m[2], validation, pages });
  }
  return { indexed, notIndexed, reasons };
}
export function parseSitemaps(t) {
  const out = []; for (const m of String(t).matchAll(/^(\S+\.xml)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t(\d+)\t(\d+)/gm)) out.push({ path: m[1], type: m[2], submitted: m[3], lastRead: m[4], status: m[5], pagesFound: Number(m[6]), videosFound: Number(m[7]) });
  return out;
}
export function parseLinks(t) {
  const b = body(t); const ext = b.slice(0, Math.max(1, b.search(/Tautan internal|Internal links/i)));
  const total = (s, re) => after(s, re);
  const topSites = []; const mi = /(?:Situs tertaut teratas|Top linking sites)\s*\n([\s\S]*?)(?:SELENGKAPNYA|MORE|\n\s*\n)/i.exec(ext);
  for (const l of (mi?.[1] ?? '').split('\n')) { const m = /^(\S+)\t(\d+)/.exec(l.trim()); if (m) topSites.push({ site: m[1], links: Number(m[2]) }); }
  return { external: total(ext, /Total\s+(\d+)/i), internal: total(b.slice(ext.length), /Total\s+(\d+)/i), topLinkingSites: topSites };
}
export function parseCrawl(t) {
  const b = body(t); const resp = {}; for (const m of b.matchAll(/^(.+?\(\d{3}\))\t(\d+)%/gm)) resp[m[1]] = Number(m[2]);
  return { requests: after(b, /(?:Total permintaan crawl|Total crawl requests)\s+([\d.,]+)/i), avgResponseMs: after(b, /(?:Waktu respons rata-rata \(md\)|Average response time \(ms\))\s+([\d.,]+)/i), hostOk: /tidak mengalami masalah|had no problems/i.test(b), byResponse: resp };
}
export function parseCwv(t) { const b = body(t); const none = (b.match(/tidak memadai|not enough usage data/gi) ?? []).length; return { devicesWithoutData: none, hasData: none < 2 }; }
export const parseClean = (t) => /Tidak ada masalah terdeteksi|No issues detected/i.test(body(t));
/** Murni: daftar pesan dari panel Pesan: judul, tanggal, kategori (urutan baris: judul / tanggal / titik / kategori). */
export function parseInbox(t) {
  const L = String(t).split(/\r?\n/).map((x) => x.trim()).filter(Boolean); const i0 = L.findIndex((x) => /belum dibaca|unread/i.test(x)); if (i0 < 0) return [];
  const out = [];
  for (let i = i0 + 1; i < L.length - 3; i++) if (/^\d{1,2} \w{3,4} \d{4}$/.test(L[i + 1]) && L[i + 2] === '•') { out.push({ title: L[i], date: L[i + 1], type: L[i + 3] }); i += 3; }
  return out;
}
export function parseMessages(t) { const m = /(?:Pesan|Messages)\s*\n?\s*(\d+)/i.exec(String(t)); return { unread: m ? Number(m[1]) : null }; }

/** Murni: buang teks tombol bantu GSC yang ikut terbaca bersama isi sel ("Salin URL ke papan klip", "Periksa URL", ...). */
export function cleanItem(s) { return String(s ?? '').split(/\s+(?:Salin URL|Copy URL|Buka di tab baru|Open in new tab|Periksa URL|Inspect URL)/i)[0].trim(); }

// ---------- analisis murni ----------
const sev = { tinggi: 0, sedang: 1, rendah: 2 };
/** snap = hasil collect; prev = snapshot sebelumnya (atau null); facts = {sitemapUrls}. Mengembalikan temuan terurut {severity, area, finding, action, who}. */
export function analyze(snap, prev = null, facts = {}) {
  const f = []; const add = (severity, area, finding, action, who = 'agen') => f.push({ severity, area, finding, action, who });
  const ix = snap.indexing ?? {};
  if (snap.manual === false) add('tinggi', 'Keamanan', 'Ada tindakan manual dari Google.', 'Buka Search Console > Tindakan manual, baca penyebabnya, perbaiki, lalu ajukan peninjauan.', 'owner');
  if (snap.security === false) add('tinggi', 'Keamanan', 'Ada masalah keamanan terdeteksi.', 'Buka Search Console > Masalah keamanan dan ikuti petunjuknya segera.', 'owner');
  for (const r of ix.reasons ?? []) {
    if (/di-?crawl|crawled/i.test(r.reason)) add('tinggi', 'Indexing', `${r.pages ?? '?'} halaman "${r.reason}"${/gagal|failed/i.test(r.validation ?? '') ? ' dan validasi GAGAL' : ''}. Google sudah membacanya tapi menilai belum layak diindeks (isi tipis, mirip halaman lain, atau kurang sinyal).${(() => { const u = (ix.reasonUrls ?? []).find((x) => x.reason === r.reason)?.urls ?? []; return u.length ? ' URL: ' + u.slice(0, 8).map((x) => x.replace(PROP, '/')).join(', ') + '.' : ''; })()}`, 'Per halaman: tambah isi yang unik dan substansial, tautan internal masuk dari halaman kuat, lalu ajukan indexing ulang. Halaman setara yang bahasanya tidak cocok dengan isi harus disamakan.');
    else if (/alihan|redirect/i.test(r.reason)) add('sedang', 'Indexing', `${r.pages ?? '?'} halaman "${r.reason}". Ini normal bila alamat itu memang dialihkan, tapi tidak boleh ada di sitemap atau tautan internal.`, 'Pastikan sitemap dan tautan internal hanya memuat alamat akhir (tanpa www, tanpa garis miring akhir).');
    else if (/canonical|alternatif|duplikat|duplicate/i.test(r.reason)) add('sedang', 'Indexing', `${r.pages ?? '?'} halaman "${r.reason}".`, 'Periksa canonical dan hreflang halaman-halaman itu; satu isi harus punya satu alamat kanonik.');
    else if (/404|tidak ditemukan|not found|5\d\d|noindex/i.test(r.reason)) add('tinggi', 'Indexing', `${r.pages ?? '?'} halaman "${r.reason}".`, 'Perbaiki alamat atau hapus dari sitemap dan tautan internal.');
    else add('sedang', 'Indexing', `${r.pages ?? '?'} halaman "${r.reason}".`, 'Telusuri alasan ini di laporan Halaman dan perbaiki penyebabnya.');
  }
  const sm = snap.sitemaps ?? [];
  if (!sm.length) add('tinggi', 'Peta situs', 'Tidak ada peta situs terkirim.', 'Kirim /sitemap.xml di Search Console.', 'owner');
  for (const s of sm) {
    if (!/sukses|success/i.test(s.status)) add('tinggi', 'Peta situs', `Peta situs ${s.path} berstatus "${s.status}".`, 'Perbaiki galat peta situs lalu tunggu dibaca ulang.');
    if (facts.sitemapUrls && s.pagesFound < facts.sitemapUrls) add('sedang', 'Peta situs', `Google baru menemukan ${s.pagesFound} dari ${facts.sitemapUrls} URL di sitemap.`, 'Ajukan indexing URL baru dan pastikan sitemap dibaca ulang (terakhir: ' + s.lastRead + ').');
  }
  const lk = snap.links ?? {};
  if (lk.external != null && lk.external < 50) add('sedang', 'Otoritas', `Hanya ${lk.external} tautan eksternal dari ${lk.topLinkingSites?.length ?? 0} situs teratas${lk.topLinkingSites?.length === 1 ? ' (satu sumber saja)' : ''}.`, 'Bangun tautan masuk berkualitas: artikel tamu, direktori bisnis, profil perusahaan, studi kasus klien yang menaut balik.');
  if (snap.cwv && !snap.cwv.hasData) add('rendah', 'Kecepatan', 'Data Core Web Vitals belum tersedia (trafik terlalu kecil).', 'Ukur dengan PageSpeed Insights (data lab) untuk beranda dan 2 artikel; perbaiki bila skor mobile < 75.');
  if (snap.crawl?.avgResponseMs > 600) add('sedang', 'Kecepatan', `Waktu respons server rata-rata ${snap.crawl.avgResponseMs} md.`, 'Periksa cache ISR dan query database halaman yang lambat.');
  if (snap.messages?.unread > 0) add('sedang', 'Pesan', `${snap.messages.unread} pesan Search Console belum dibaca.`, 'Baca isinya (dapat berisi peringatan penyempurnaan atau masalah).');
  // Riwayat pesan Google = sejarah situs: lonjakan klik lama vs sekarang, validasi yang gagal, masalah yang pernah "diperbaiki" lalu kambuh.
  const inbox = snap.inbox?.list ?? [];
  if (inbox.length) {
    const peak = inbox.map((m) => ({ m, n: Number(/memperoleh (\d+) klik/i.exec(m.title)?.[1]) })).find((x) => x.n);
    const now = snap.performance?.totals?.clicks;
    if (peak && Number.isFinite(now) && now < peak.n / 3) add('tinggi', 'Tren traffic', `Google pernah mengabari ${peak.n} klik/28 hari (${peak.m.date}); sekarang hanya ${now}. Traffic organik runtuh sekitar ${Math.round((1 - now / peak.n) * 100)}%.`, 'Cari penyebabnya: halaman yang dulu terindeks kini keluar? (cek daftar tidak terindeks), perubahan massal sejak Juli (migrasi bahasa, redirect, judul), atau kueri lama yang kehilangan posisi. Bandingkan kueri/halaman Juli lewat ekspor GSC.');
    const failed = inbox.filter((m) => /gagal/i.test(m.title));
    if (failed.length) add('tinggi', 'Validasi', `Google melaporkan perbaikan GAGAL (${failed[0].date}): "${failed[0].title}".`, 'Buka isi pesan untuk melihat URL penyebab; perbaiki akarnya (mutu/duplikat/tautan), baru minta validasi ulang.');
    const recur = inbox.filter((m) => /berhasil diperbaiki/i.test(m.title)).length && inbox.filter((m) => /memvalidasi/i.test(m.title)).length >= 2;
    if (recur) add('sedang', 'Pola berulang', 'Masalah pengindeksan pernah dinyatakan beres (Jul) lalu muncul dan divalidasi lagi (Jun, Nov): akar masalah belum tuntas, hanya gejalanya yang hilang sesaat.', 'Jangan hanya minta validasi; naikkan mutu dan sinyal halaman terdampak.');
  }
  // Performa
  const perf = snap.performance ?? {};
  const t = perf.totals ?? {};
  if (t.impressions != null && t.impressions < 100) add('sedang', 'Performa', `Baru ${t.impressions} tayangan dalam ${perf.periode ?? '28 hari'} dan ${t.clicks ?? 0} klik.`, 'Fokus: terbitkan artikel bahasa Inggris dan Indonesia untuk kueri niche, perkuat tautan internal ke halaman jasa.');
  const countries = perf.countries ?? []; const impTot = countries.reduce((a, c) => a + (c.impressions ?? 0), 0);
  if (countries.length && impTot > 0) {
    const nonId = countries.filter((c) => !/indonesia/i.test(c.item)).reduce((a, c) => a + (c.impressions ?? 0), 0);
    const share = Math.round((nonId / impTot) * 100);
    if (share < 20) add('sedang', 'Target internasional', `Tayangan dari luar Indonesia hanya ${share}% (target audiens: Indonesia dan luar negeri).`, 'Perbanyak konten berbahasa Inggris dengan kueri global (mis. "custom website development for small business") dan pasangan hreflang.');
  }
  const q = perf.queries ?? [];
  const near = q.filter((x) => x.position != null && x.position > 8 && x.position <= 20 && (x.impressions ?? 0) >= 1);
  if (near.length) add('rendah', 'Peluang', `${near.length} kueri di posisi 9-20: ${near.slice(0, 4).map((x) => `"${x.item}" (#${Math.round(x.position)})`).join(', ')}.`, 'Perkuat halaman yang relevan untuk kueri itu: judul, H2, isi, dan tautan internal; peluang tercepat naik ke halaman pertama.');
  const lowCtr = (perf.pages ?? []).filter((x) => (x.impressions ?? 0) >= 5 && (x.clicks ?? 0) === 0);
  if (lowCtr.length) add('rendah', 'Peluang', `${lowCtr.length} halaman tayang tapi tanpa klik: ${lowCtr.slice(0, 3).map((x) => x.item.replace(PROP, '/')).join(', ')}.`, 'Perbaiki title dan meta description supaya menjawab kueri pencari.');
  // Perubahan sejak audit sebelumnya
  if (prev?.indexing && ix.indexed != null && prev.indexing.indexed != null) {
    const d = ix.indexed - prev.indexing.indexed; if (d !== 0) add('rendah', 'Perubahan', `Halaman terindeks ${d > 0 ? 'naik' : 'turun'} ${Math.abs(d)} (dari ${prev.indexing.indexed} ke ${ix.indexed}).`, d > 0 ? 'Pertahankan: catat apa yang berubah.' : 'Cari URL yang keluar dari indeks dan penyebabnya.');
  }
  return f.sort((a, b) => sev[a.severity] - sev[b.severity]);
}

export function renderReport(snap, findings, date) {
  const L = [`# Audit Search Console ${date}`, '', `Properti: ${PROP}. Dibaca otomatis dari browser Mega Class (baca-saja).`, ''];
  const ix = snap.indexing ?? {}; const t = snap.performance?.totals ?? {};
  L.push('## Ringkasan', `- Terindeks: ${ix.indexed ?? '?'}; tidak terindeks: ${ix.notIndexed ?? '?'}`, `- Performa ${snap.performance?.periode ?? '28 hari'}: ${t.clicks ?? '?'} klik, ${t.impressions ?? '?'} tayangan, posisi rata-rata ${t.position ?? '?'}`, `- Tautan eksternal: ${snap.links?.external ?? '?'}; internal: ${snap.links?.internal ?? '?'}`, `- Peta situs: ${(snap.sitemaps ?? []).map((s) => `${s.path} ${s.status}, ${s.pagesFound} URL`).join('; ') || 'tidak ada'}`, `- Tindakan manual bersih: ${snap.manual ?? '?'}; keamanan bersih: ${snap.security ?? '?'}`, '');
  L.push('## Temuan dan tindakan');
  if (!findings.length) L.push('Tidak ada temuan.');
  for (const x of findings) L.push(`- **[${x.severity}] ${x.area}** (${x.who}): ${x.finding}\n  - Tindakan: ${x.action}`);
  const urls = (ix.reasonUrls ?? []); if (urls.length) { L.push('', '## URL yang tidak terindeks'); for (const u of urls) L.push(`- ${u.reason}: ${u.urls.join(', ')}`); }
  for (const [k, title] of [['queries', 'Kueri teratas'], ['pages', 'Halaman teratas'], ['countries', 'Negara'], ['devices', 'Perangkat']]) {
    const rows = snap.performance?.[k] ?? []; if (!rows.length) continue; L.push('', `## ${title}`);
    for (const r of rows.slice(0, 10)) L.push(`- ${r.item}: ${r.clicks} klik, ${r.impressions} tayangan, posisi ${r.position}`);
  }
  return L.join('\n') + '\n';
}

// ---------- pengumpul (browser) ----------
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const out = (o) => process.stdout.write(JSON.stringify(o, null, 1) + '\n');

async function collect() {
  const { openChromeProfile, profileDirFor, portFor } = await import('../autopost/social-login.mjs');
  const { acquireBrowser, releaseBrowser } = await import('../autopost/browser-lock.mjs');
  const { parseRows, parseTotals } = await import('./gsc.mjs');
  if (!acquireBrowser('gsc-audit')) return { galat: 'browser Mega sedang dipakai proses lain; coba lagi nanti' };
  const R = encodeURIComponent(PROP); const snap = { at: new Date().toISOString() }; let b;
  const text = () => b.page.evaluate(() => document.body?.innerText ?? '');
  const open = async (p, wait = 7000) => { await b.page.goto(SC + p, { waitUntil: 'domcontentloaded', timeout: 45000 }); await b.page.waitForTimeout(wait); const u = b.page.url(); if (/accounts\.google\.com/.test(u)) throw new Error('sesi Google tidak valid; owner jalankan: node scripts/marketing/gsc.mjs login'); return text(); };
  const tryStep = async (name, fn) => { try { await fn(); } catch (e) { (snap.galat ??= {})[name] = String(e.message).split('\n')[0].slice(0, 140); if (/sesi Google/.test(e.message)) throw e; } };
  try {
    b = await openChromeProfile({ dir: profileDirFor('tiktok', 'megaclass'), port: portFor('tiktok', 'megaclass'), url: 'about:blank', headless: false, offscreen: false });
    await b.page.setViewportSize({ width: 1400, height: 1000 }).catch(() => {});
    await tryStep('indexing', async () => {
      snap.indexing = parseIndexing(await open(`index?resource_id=${R}`));
      // Rincian: klik tiap alasan untuk membaca daftar URL-nya (hanya membuka laporan, tidak menekan tombol aksi).
      snap.indexing.reasonUrls = [];
      for (const r of snap.indexing.reasons.slice(0, 5)) {
        const row = b.page.getByText(r.reason, { exact: false }).first(); if (!(await row.count())) continue;
        await row.click({ timeout: 8000 }).catch(() => {}); await b.page.waitForTimeout(5000);
        const urls = [...new Set((await text()).match(/https?:\/\/megaclassdigital\.com[^\s\t]*/g) ?? [])].slice(0, 30);
        snap.indexing.reasonUrls.push({ reason: r.reason, urls }); await open(`index?resource_id=${R}`, 4000);
      }
    });
    await tryStep('sitemaps', async () => { snap.sitemaps = parseSitemaps(await open(`sitemaps?resource_id=${R}`)); });
    await tryStep('links', async () => { snap.links = parseLinks(await open(`links?resource_id=${R}`)); });
    await tryStep('cwv', async () => { snap.cwv = parseCwv(await open(`core-web-vitals?resource_id=${R}`)); });
    await tryStep('crawl', async () => { snap.crawl = parseCrawl(await open(`settings/crawl-stats?resource_id=${R}`)); });
    await tryStep('manual', async () => { snap.manual = parseClean(await open(`manual-actions?resource_id=${R}`)); });
    await tryStep('security', async () => { snap.security = parseClean(await open(`security-issues?resource_id=${R}`)); });
    await tryStep('messages', async () => { snap.messages = parseMessages(await open(`?resource_id=${R}`)); });
    await tryStep('inbox', async () => {
      // Kotak pesan adalah panel yang dibuka tombol "Pesan" di ringkasan properti; daftar dibaca, lalu beberapa pesan terbaru dibuka isinya (hanya membaca).
      await open(`?resource_id=${R}`, 6000);
      const btn = b.page.getByRole('button', { name: /pesan|messages/i }).first();
      if (!(await btn.count())) throw new Error('tombol Pesan tidak ditemukan');
      await btn.click({ timeout: 8000 }); await b.page.waitForTimeout(4000);
      const list = parseInbox(await text());
      snap.inbox = { list };
    });
    await tryStep('performance', async () => {
      const url = `${SC}performance/search-analytics?resource_id=${R}&num_of_days=28`; await open(`performance/search-analytics?resource_id=${R}&num_of_days=28`, 7000);
      const perf = { periode: '28 hari', totals: parseTotals(await text()) };
      const table = () => b.page.evaluate(() => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join('\t')).join('\n'));
      // Tabel tab sebelumnya tetap ada di DOM: tiap tab hanya mengambil baris yang BELUM pernah terlihat, dan teks tombol bantu ("Salin URL...") dibuang.
      const seen = new Set(); const fresh = (rows) => rows.map((r) => ({ ...r, item: cleanItem(r.item) })).filter((r) => r.item && !seen.has(r.item) && seen.add(r.item));
      perf.queries = fresh(parseRows(await table()));
      for (const [key, re] of [['pages', /^(Pages|Halaman)$/i], ['countries', /^(Countries|Negara)$/i], ['devices', /^(Devices|Perangkat)$/i], ['appearance', /^(Search appearance|Tampilan penelusuran)$/i]]) {
        const tab = b.page.getByRole('tab', { name: re }).first(); if (!(await tab.count())) continue;
        await tab.click().catch(() => {}); await b.page.waitForTimeout(3500); perf[key] = fresh(parseRows(await table(), 40)).slice(0, 25);
      }
      snap.performance = perf; void url;
    });
  } finally { await b?.close?.().catch(() => {}); releaseBrowser('gsc-audit'); }
  return snap;
}

async function getSitemapCount() { try { const x = await fetch('https://megaclassdigital.com/sitemap.xml', { signal: AbortSignal.timeout(30000) }).then((r) => r.text()); return (x.match(/<loc>/g) ?? []).length; } catch { return null; } }

async function report() {
  const hist = fs.existsSync(HIST) ? fs.readFileSync(HIST, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const snap = rd(LATEST, null); if (!snap) return { galat: 'belum ada data; jalankan collect' };
  const prev = hist.length > 1 ? hist[hist.length - 2] : null;
  const findings = analyze(snap, prev, { sitemapUrls: await getSitemapCount() });
  const date = new Date(Date.parse(snap.at) + 7 * 3600e3).toISOString().slice(0, 10);
  fs.mkdirSync(REPORTS, { recursive: true }); const file = path.join(REPORTS, `gsc-audit-${date}.md`);
  fs.writeFileSync(file, renderReport(snap, findings, date)); fs.writeFileSync(path.join(DIR, 'gsc-audit-findings.json'), JSON.stringify({ at: snap.at, findings }, null, 1));
  return { laporan: path.relative(ROOT, file), temuan: findings.length, tinggi: findings.filter((x) => x.severity === 'tinggi').length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const cmd = process.argv[2]; fs.mkdirSync(DIR, { recursive: true });
  try {
    if (cmd === 'collect' || cmd === 'run') { const s = await collect(); if (s.galat && !s.at) { out(s); process.exit(1); } fs.writeFileSync(LATEST, JSON.stringify(s, null, 1)); fs.appendFileSync(HIST, JSON.stringify(s) + '\n'); if (cmd === 'collect') out({ ok: true, galat: s.galat ?? null }); }
    if (cmd === 'report' || cmd === 'run') out(await report());
    if (!['collect', 'report', 'run'].includes(cmd)) out({ galat: 'pakai: collect | report | run' });
  } catch (e) { out({ galat: String(e.message).split('\n')[0] }); process.exit(1); }
}
