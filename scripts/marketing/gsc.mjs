#!/usr/bin/env node
// gsc.mjs — pembaca Google Search Console untuk Mega Class Digital (BACA-SAJA), lewat Chrome profil KHUSUS GSC (terpisah dari browser publikasi dan komentar).
//   node scripts/marketing/gsc.mjs login     -> HANYA owner: jendela login Google TERLIHAT di layar; login manual, tutup jendela bila selesai
//   node scripts/marketing/gsc.mjs fetch     -> baca Performance (28 hari): total, kueri teratas, halaman teratas -> workspace/marketing/seo/gsc-latest.json (+ gsc-history.jsonl)
//   node scripts/marketing/gsc.mjs status    -> apakah sesi Google ada dan kapan terakhir berhasil dibaca
// Tidak mengetik, tidak mengklik tombol aksi (hanya tab laporan "Queries"/"Pages"), tidak mengubah apa pun di Search Console. Angka tak terbaca = tidak ditulis, tidak ditebak.
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openChromeProfile, SOCIAL_PROFILE_ROOT } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/seo'); const LATEST = path.join(DIR, 'gsc-latest.json'); const HISTORY = path.join(DIR, 'gsc-history.jsonl');
const PROFILE = { dir: path.join(SOCIAL_PROFILE_ROOT, 'megaclass-gsc'), port: 9370 };
const SITE = 'megaclassdigital.com';
const RESOURCES = [`sc-domain:${SITE}`, `https://${SITE}/`, `https://www.${SITE}/`];
const perfUrl = (res) => `https://search.google.com/search-console/performance/search-analytics?resource_id=${encodeURIComponent(res)}&num_of_days=28`;

/** Murni: dari innerText halaman Performance → {clicks, impressions, ctr, position}. Tidak terbaca = null. */
export function parseTotals(text) {
  const num = (s) => { if (s == null) return null; const t = String(s).replace(/,/g, '').trim(); const m = t.match(/^([\d.]+)\s*([KkMm])?$/); if (!m) return null; return Number(m[1]) * (m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e6) : 1); };
  const grab = (re) => { const m = String(text).match(re); return m ? m[1] : null; };
  const pct = grab(/Average CTR\s*\n?\s*([\d.]+)%/i);
  return { clicks: num(grab(/Total clicks\s*\n?\s*([\d.,]+[KkMm]?)/i)), impressions: num(grab(/Total impressions\s*\n?\s*([\d.,]+[KkMm]?)/i)), ctr: pct == null ? null : Number(pct), position: num(grab(/Average position\s*\n?\s*([\d.]+)/i)) };
}
/** Murni: baris tabel (kueri/halaman, klik, tayangan, ctr, posisi) dari innerText tabel yang dipisah tab/baris. */
export function parseRows(text, max = 15) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const c = line.split('\t').map((x) => x.trim()).filter(Boolean);
    if (c.length >= 5 && /^[\d.,]+$/.test(c[1].replace(/%/g, '')) && /^[\d.,]+$/.test(c[2])) out.push({ item: c[0], clicks: Number(c[1].replace(/,/g, '')), impressions: Number(c[2].replace(/,/g, '')), ctr: Number(c[3].replace(/[%,]/g, '')), position: Number(c[4]) });
    if (out.length >= max) break;
  }
  return out;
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
    await new Promise((r) => b.browser.on('disconnected', r)); return out({ ok: true, catatan: 'sesi tersimpan di profil megaclass-gsc' });
  }
  if (cmd !== 'fetch') return out({ galat: 'pakai: login | fetch | status' });
  if (!acquireBrowser('gsc', Date.now(), 'gsc')) return out({ galat: 'pembaca GSC sedang berjalan' });
  let b; const at = new Date().toISOString(); const save = (o) => { fs.writeFileSync(LATEST, JSON.stringify(o, null, 1)); if (o.ok) fs.appendFileSync(HISTORY, JSON.stringify({ at: o.at, ...o.totals }) + '\n'); out(o); };
  try {
    b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: true });
    if (!hasGoogleSession(await b.ctx.cookies())) return save({ at, ok: false, note: 'belum login Google; owner jalankan: node scripts/marketing/gsc.mjs login' });
    for (const res of RESOURCES) {
      await b.page.goto(perfUrl(res), { waitUntil: 'domcontentloaded', timeout: 45000 }); await b.page.waitForTimeout(6000);
      const url = b.page.url(); const body = await b.page.evaluate(() => document.body?.innerText ?? '');
      if (/accounts\.google\.com|\/about/.test(url)) return save({ at, ok: false, note: 'sesi Google tidak valid; owner jalankan: node scripts/marketing/gsc.mjs login' });
      if (/don.t have access|do not have access|verify ownership|tidak memiliki akses/i.test(body)) continue;
      const totals = parseTotals(body); if (totals.clicks == null && totals.impressions == null) continue;
      const queries = parseRows(await b.page.evaluate(() => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join('\t')).join('\n')));
      let pages = [];
      const tab = b.page.getByRole('tab', { name: /^Pages$/i }).first(); if (await tab.count()) { await tab.click().catch(() => {}); await b.page.waitForTimeout(3500); pages = parseRows(await b.page.evaluate(() => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join('\t')).join('\n'))); }
      return save({ at, ok: true, property: res, periode: '28 hari', totals, queries, pages });
    }
    return save({ at, ok: false, note: 'akun ini tidak punya akses ke properti megaclassdigital.com di Search Console (atau halaman tak terbaca)' });
  } catch (e) { return save({ at, ok: false, note: String(e.message).split('\n')[0].slice(0, 200) }); }
  finally { await b?.close?.().catch(() => {}); releaseBrowser('gsc', 'gsc'); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { out({ galat: String(e.message).split('\n')[0] }); process.exit(1); });
