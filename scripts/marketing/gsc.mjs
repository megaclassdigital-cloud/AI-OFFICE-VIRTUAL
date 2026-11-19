#!/usr/bin/env node
// gsc.mjs — pembaca Google Search Console untuk Mega Class Digital (BACA-SAJA), lewat browser Mega Class Digital (akun Google sudah tertaut).
//   node scripts/marketing/gsc.mjs login     -> HANYA owner: jendela login Google TERLIHAT di layar; login manual, tutup jendela bila selesai
//   node scripts/marketing/gsc.mjs fetch     -> baca Performance (28 hari): total, kueri teratas, halaman teratas -> workspace/marketing/seo/gsc-latest.json (+ gsc-history.jsonl)
//   node scripts/marketing/gsc.mjs status    -> apakah sesi Google ada dan kapan terakhir berhasil dibaca
// Tidak mengetik, tidak mengklik tombol aksi (hanya tab laporan "Queries"/"Pages"), tidak mengubah apa pun di Search Console. Angka tak terbaca = tidak ditulis, tidak ditebak.
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openChromeProfile, profileDirFor, portFor } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/seo'); const LATEST = path.join(DIR, 'gsc-latest.json'); const HISTORY = path.join(DIR, 'gsc-history.jsonl');
// Browser Mega Class Digital (profil megaclass/tiktok: akun Google pemegang Search Console sudah login di sini). Berbagi kunci browser dengan publisher: tidak berjalan saat posting.
const PROFILE = { dir: profileDirFor('tiktok', 'megaclass'), port: portFor('tiktok', 'megaclass') };
const SITE = 'megaclassdigital.com';
const RESOURCES = [`https://${SITE}/`, `sc-domain:${SITE}`, `https://www.${SITE}/`];
const perfUrl = (res) => `https://search.google.com/search-console/performance/search-analytics?resource_id=${encodeURIComponent(res)}&num_of_days=28`;

/** Murni: angka dari teks GSC. id=true: format Indonesia (titik ribuan, koma desimal); en: koma ribuan, titik desimal, sufiks K/M. */
export function toNum(raw, id = false) {
  if (raw == null) return null; let t = String(raw).replace(/%/g, '').trim(); const m = t.match(/^([\d.,]+)\s*([KkMm]|rb|jt)?$/); if (!m) return null;
  t = id ? m[1].replace(/\./g, '').replace(',', '.') : m[1].replace(/,/g, ''); const n = Number(t); if (!Number.isFinite(n)) return null;
  const suf = (m[2] ?? '').toLowerCase(); return n * (suf === 'k' || suf === 'rb' ? 1e3 : suf === 'm' || suf === 'jt' ? 1e6 : 1);
}
/** Murni: dari innerText halaman Performance (Inggris atau Indonesia) → {clicks, impressions, ctr, position}. Tak terbaca = null. */
export function parseTotals(text) {
  const id = /Total klik/i.test(text); const g = (re) => { const m = String(text).match(re); return m ? m[1] : null; };
  const V = '\\s*[\\n|]*\\s*([\\d.,]+\\s*(?:[KkMm]|rb|jt)?%?)';
  return { clicks: toNum(g(new RegExp((id ? 'Total klik' : 'Total clicks') + V, 'i')), id), impressions: toNum(g(new RegExp((id ? 'Total tayangan(?: iklan)?' : 'Total impressions') + V, 'i')), id), ctr: toNum(g(new RegExp((id ? 'CTR rata-rata' : 'Average CTR') + V, 'i')), id), position: toNum(g(new RegExp((id ? 'Posisi rata-rata' : 'Average position') + V, 'i')), id) };
}
/** Murni: baris tabel (item, klik, tayangan, ctr, posisi) dari teks dipisah tab/baris. */
export function parseRows(text, max = 15) {
  const out = []; const id = /\d,\d/.test(String(text)) && !/\d,\d{3}\b/.test(String(text));
  for (const line of String(text).split('\n')) {
    const c = line.split('\t').map((x) => x.trim()).filter(Boolean); if (c.length < 5) continue;
    const [k, i, r, p] = [toNum(c[1], id), toNum(c[2], id), toNum(c[3], id), toNum(c[4], id)]; if (k == null || i == null) continue;
    out.push({ item: c[0], clicks: k, impressions: i, ctr: r, position: p }); if (out.length >= max) break;
  }
  return out;
}

/** Murni: tayangan NON-merek = tayangan total dikurangi halaman navigasional (beranda, portfolio, kontak, tentang, jasa, meca): orang yang sudah kenal mengetik nama. */
export const NAV_PAGE = /^https?:\/\/(?:www\.)?megaclassdigital\.com(?:\/(?:portfolio|kontak|tentang|jasa-website|artikel|meca(?:\/.*)?)?)?\/?$/;
export function nonBrandImpressions(total, pages) {
  if (!Number.isFinite(total)) return null;
  const nav = (pages ?? []).filter((r) => NAV_PAGE.test(r.item)).reduce((n, r) => n + (r.impressions ?? 0), 0);
  return Math.max(0, total - nav);
}

async function closeExisting() {
  try {
    const v = await fetch(`http://127.0.0.1:${PROFILE.port}/json/version`, { signal: AbortSignal.timeout(2500) }).then((r) => r.json());
    if (!v?.webSocketDebuggerUrl) return;
    const { chromium } = await import('playwright'); const b = await chromium.connectOverCDP(`http://127.0.0.1:${PROFILE.port}`);
    await (await b.newBrowserCDPSession()).send('Browser.close').catch(() => {}); await new Promise((r) => setTimeout(r, 2500));
  } catch { /* tidak ada instans lama */ }
}
const out = (o) => { process.stdout.write(JSON.stringify(o, null, 1) + '\n'); };
const hasGoogleSession = (cookies) => cookies.some((c) => /google\.com$/.test(String(c.domain).replace(/^\./, '')) && ['SID', '__Secure-1PSID'].includes(c.name) && (c.expires === -1 || c.expires > Date.now() / 1000));

async function main() {
  const [cmd] = process.argv.slice(2); fs.mkdirSync(DIR, { recursive: true });
  if (cmd === 'status') { let last = null; try { last = JSON.parse(fs.readFileSync(LATEST, 'utf8')); } catch { /* belum ada */ } return out({ profil: fs.existsSync(PROFILE.dir), terakhirDibaca: last?.at ?? null, ok: last?.ok ?? null, catatan: last?.note ?? null }); }
  if (cmd === 'login') {
    await closeExisting(); process.env.AAO_SHOW_BROWSER = '1';
    console.error('Jendela login Google dibuka DI LAYAR. Login dengan akun yang memegang Search Console megaclassdigital.com, lalu tutup jendela Chrome ini.');
    const b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: false });
    await b.page.goto('https://accounts.google.com/ServiceLogin?continue=https://search.google.com/search-console').catch(() => {}); await b.page.bringToFront().catch(() => {});
    await new Promise((r) => b.browser.on('disconnected', r)); return out({ ok: true, catatan: 'sesi tersimpan di profil browser Mega Class (megaclass/tiktok)' });
  }
  if (cmd !== 'fetch') return out({ galat: 'pakai: login | fetch | status' });
  if (!acquireBrowser('gsc')) return out({ galat: 'browser Mega sedang dipakai proses lain; coba lagi nanti' });
  let b; const at = new Date().toISOString(); const save = (o) => { fs.writeFileSync(LATEST, JSON.stringify(o, null, 1)); if (o.ok) fs.appendFileSync(HISTORY, JSON.stringify({ at: o.at, ...o.totals, clicks7: o.totals7?.clicks ?? null, impressions7: o.totals7?.impressions ?? null, nonBrand7: o.totals7?.nonBrand ?? null }) + '\n'); out(o); };
  try {
    b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: false });
    if (!hasGoogleSession(await b.ctx.cookies())) return save({ at, ok: false, note: 'belum login Google; owner jalankan: node scripts/marketing/gsc.mjs login' });
    for (const res of RESOURCES) {
      await b.page.goto(perfUrl(res), { waitUntil: 'domcontentloaded', timeout: 45000 }); await b.page.waitForTimeout(6000);
      const url = b.page.url(); const body = await b.page.evaluate(() => document.body?.innerText ?? '');
      if (/accounts\.google\.com|\/about/.test(url)) return save({ at, ok: false, note: 'sesi Google tidak valid; owner jalankan: node scripts/marketing/gsc.mjs login' });
      if (/not-verified/.test(url) || /don.t have access|do not have access|verify ownership|tidak memiliki akses|not-verified/i.test(body)) continue;
      const totals = parseTotals(body); if (totals.clicks == null && totals.impressions == null) continue;
      const queries = parseRows(await b.page.evaluate(() => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join('\t')).join('\n')));
      let pages = [];
      const tab = b.page.getByRole('tab', { name: /^(Pages|Halaman)$/i }).first(); if (await tab.count()) { await tab.click().catch(() => {}); await b.page.waitForTimeout(3500); pages = parseRows(await b.page.evaluate(() => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join('\t')).join('\n'))).filter((r) => /^https?:/.test(r.item)); }
      // Angka 7 hari (sesi sama) untuk KPI mingguan: gagal baca tidak menggagalkan pembacaan 28 hari.
      let totals7 = null;
      try { await b.page.goto(perfUrl(res).replace('num_of_days=28', 'num_of_days=7'), { waitUntil: 'domcontentloaded', timeout: 45000 }); await b.page.waitForTimeout(6000); const t7 = parseTotals(await b.page.evaluate(() => document.body?.innerText ?? '')); if (t7.clicks != null || t7.impressions != null) { totals7 = t7; const tab7 = b.page.getByRole('tab', { name: /^(Pages|Halaman)$/i }).first(); if (await tab7.count()) { await tab7.click().catch(() => {}); await b.page.waitForTimeout(3500); const p7 = parseRows(await b.page.evaluate((sep) => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join(sep[0])).join(sep[1]), [String.fromCharCode(9), String.fromCharCode(10)]), 60).filter((r) => /^https?:/.test(r.item)); totals7.nonBrand = nonBrandImpressions(t7.impressions, p7); } } } catch { /* 7 hari opsional */ }
      return save({ at, ok: true, property: res, periode: '28 hari', totals, totals7, queries, pages });
    }
    return save({ at, ok: false, note: 'akun ini tidak punya akses ke properti megaclassdigital.com di Search Console (atau halaman tak terbaca)' });
  } catch (e) { return save({ at, ok: false, note: String(e.message).split('\n')[0].slice(0, 200) }); }
  finally { await b?.close?.().catch(() => {}); releaseBrowser('gsc'); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { out({ galat: String(e.message).split('\n')[0] }); process.exit(1); });
