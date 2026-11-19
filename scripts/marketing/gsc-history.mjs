#!/usr/bin/env node
// gsc-history.mjs — membandingkan performa Search Console per jendela waktu (bulanan) untuk mencari KAPAN dan DI MANA traffic turun.
// Hanya membaca (browser Mega tampil, tidak di latar). Hasil: workspace/marketing/seo/gsc-history.json
//   node scripts/marketing/gsc-history.mjs [YYYYMMDD-YYYYMMDD ...]   -> tanpa argumen: jendela bulanan Jun..bulan ini
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(import.meta.dirname, '../../workspace/marketing/seo');
const PROP = 'https://megaclassdigital.com/';

/** Murni: jendela bulanan dari awal `from` (YYYY-MM) sampai bulan `now`. */
export function monthWindows(from = '2026-06', now = new Date()) {
  const out = []; let [y, m] = from.split('-').map(Number);
  const endY = now.getUTCFullYear(), endM = now.getUTCMonth() + 1;
  while (y < endY || (y === endY && m <= endM)) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); const p = (n) => String(n).padStart(2, '0');
    const isNow = y === endY && m === endM; const endDay = isNow ? Math.max(1, now.getUTCDate() - 2) : last; // data GSC tertunda ~2 hari
    out.push(`${y}${p(m)}01-${y}${p(m)}${p(endDay)}`); m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}


const NL = String.fromCharCode(10);
const BRAND =/mega\s?class|megaclass|megaclassics|megace|mega klasse|artalex|meca|pt mega digital/i;
const NAV = /^https:\/\/megaclassdigital\.com\/(portfolio|kontak|tentang|jasa-website|artikel)?\/?$/;
const sum = (a, k) => (a ?? []).reduce((n, x) => n + (x[k] ?? 0), 0);
/** Murni: ringkas tiap jendela dan tarik kesimpulan (brand vs non-brand, halaman navigasional, kapan turun). */
export function analyzeHistory(windows) {
  const rows = Object.entries(windows).filter(([, r]) => r.totals?.clicks != null).map(([w, r]) => {
    const qB = (r.queries ?? []).filter((q) => BRAND.test(q.item)); const qN = (r.queries ?? []).filter((q) => !BRAND.test(q.item));
    const navClicks = sum((r.pages ?? []).filter((p) => NAV.test(p.item) || p.item === 'https://megaclassdigital.com/'), 'clicks');
    return { window: w, clicks: r.totals.clicks, impressions: r.totals.impressions, position: r.totals.position, navClicks, brandQueryImpr: sum(qB, 'impressions'), nonBrandQueryImpr: sum(qN, 'impressions'), nonBrandQueryClicks: sum(qN, 'clicks'), nonIndonesia: sum((r.countries ?? []).filter((c) => !/^Indonesia$/i.test(c.item)), 'impressions') };
  });
  const findings = []; if (rows.length < 2) return { rows, findings };
  const peak = rows.reduce((a, b) => (b.clicks > a.clicks ? b : a)); const last = rows[rows.length - 1];
  if (peak !== last && peak.clicks >= 5 && last.clicks < peak.clicks * 0.5) {
    const navShare = peak.clicks ? Math.round((peak.navClicks / peak.clicks) * 100) : 0;
    findings.push({ severity: 'tinggi', area: 'Penurunan', finding: `Klik puncak ${peak.clicks} (${peak.window}) turun ke ${last.clicks} (${last.window}). ${navShare}% klik puncak ke halaman navigasional (beranda/portfolio/kontak/jasa), bukan artikel.`, hypothesis: navShare >= 70 ? 'Kemungkinan besar puncak berasal dari pencarian merek/navigasional (orang yang sudah kenal), mis. dari outreach/sosial/pengujian pada masa peluncuran, lalu pudar; bukan hukuman Google. Belum terbukti: kueri pemicu klik disamarkan GSC, jadi cocokkan dengan jadwal outreach/posting bulan itu.' : 'Penurunan lintas jenis halaman; periksa perubahan teknis dan indexing pada periode itu.' });
  }
  const nbClicks = sum(rows, 'nonBrandQueryClicks'); const nbImpr = sum(rows, 'nonBrandQueryImpr');
  findings.push({ severity: nbClicks === 0 ? 'tinggi' : 'sedang', area: 'Non-brand', finding: `Kueri non-merek: ${nbImpr} tayangan dan ${nbClicks} klik di semua jendela (hanya baris teratas yang terbaca). Permintaan organik non-merek praktis belum ada.`, hypothesis: 'Artikel belum ranking di halaman 1 untuk kueri umum; ukuran keberhasilan harus tayangan dan posisi non-merek, bukan total klik yang didominasi merek.' });
  if (peak.position < 10 && last.position > peak.position + 5) findings.push({ severity: 'sedang', area: 'Posisi', finding: `Posisi rata-rata memburuk ${peak.position} -> ${last.position}.`, hypothesis: 'Bisa artefak: halaman/kueri baru berposisi buruk menambah baris, sementara kueri merek (posisi tinggi) menyusut. Cek per kueri sebelum menyimpulkan penurunan peringkat.' });
  const intl = sum(rows, 'nonIndonesia'); const all = sum(rows, 'impressions');
  findings.push({ severity: 'rendah', area: 'Internasional', finding: `${all ? Math.round((intl / all) * 100) : 0}% tayangan dari luar Indonesia, klik hampir nol.`, hypothesis: 'Tayangan luar negeri tanpa klik sering lalu lintas bot/pusat data atau kueri tak relevan; target pasar Inggris butuh konten Inggris yang memang menjawab kueri.' });
  return { rows, findings };
}

async function main() {
  const wins = process.argv.slice(2).length ? process.argv.slice(2) : monthWindows();
  const { openChromeProfile, profileDirFor, portFor } = await import('../autopost/social-login.mjs');
  const { acquireBrowser, releaseBrowser } = await import('../autopost/browser-lock.mjs');
  const { parseRows, parseTotals } = await import('./gsc.mjs');
  const { cleanItem } = await import('./gsc-audit.mjs');
  if (!acquireBrowser('gsc-history')) { console.log(JSON.stringify({ galat: 'browser Mega dipakai proses lain' })); return; }
  let b; const result = { at: new Date().toISOString(), windows: {} };
  try {
    b = await openChromeProfile({ dir: profileDirFor('tiktok', 'megaclass'), port: portFor('tiktok', 'megaclass'), url: 'about:blank', headless: false, offscreen: false });
    await b.page.setViewportSize({ width: 1400, height: 1000 }).catch(() => {});
    const text = () => b.page.evaluate(() => document.body?.innerText ?? '');
    const table = () => b.page.evaluate(() => [...document.querySelectorAll('table tr')].map((r) => [...r.querySelectorAll('td,th')].map((c) => c.innerText).join('\t')).join('\n'));
    for (const w of wins) {
      const [s, e] = w.split('-');
      await b.page.goto(`https://search.google.com/search-console/performance/search-analytics?resource_id=${encodeURIComponent(PROP)}&start_date=${s}&end_date=${e}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await b.page.waitForTimeout(8000);
      const seen = new Set(); const fresh = (rows) => rows.map((r) => ({ ...r, item: cleanItem(r.item) })).filter((r) => r.item && !seen.has(r.item) && seen.add(r.item));
      const rec = { totals: parseTotals(await text()), queries: fresh(parseRows(await table(), 40)).slice(0, 20) };
      for (const [key, re] of [['pages', /^(Pages|Halaman)$/i], ['countries', /^(Countries|Negara)$/i], ['devices', /^(Devices|Perangkat)$/i]]) {
        const tab = b.page.getByRole('tab', { name: re }).first(); if (!(await tab.count())) continue;
        await tab.click().catch(() => {}); await b.page.waitForTimeout(3000); rec[key] = fresh(parseRows(await table(), 40)).slice(0, 20);
      }
      result.windows[w] = rec; console.log(w, JSON.stringify(rec.totals));
    }
  } finally { await b?.close?.().catch(() => {}); releaseBrowser('gsc-history'); }
  const an = analyzeHistory(result.windows); result.analysis = an;
  fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, 'gsc-history.json'), JSON.stringify(result, null, 1));
  const L = ['# Riwayat performa Search Console', '', '| Jendela | Klik | Tayangan | Posisi | Klik halaman navigasional | Tayangan kueri non-merek |', '|---|---|---|---|---|---|', ...an.rows.map((r) => `| ${r.window} | ${r.clicks} | ${r.impressions} | ${r.position} | ${r.navClicks} | ${r.nonBrandQueryImpr} |`), '', '## Temuan', ...an.findings.map((f) => `- [${f.severity}] ${f.area}: ${f.finding} Hipotesis: ${f.hypothesis}`)];
  fs.writeFileSync(path.join(DIR, 'gsc-history.md'), L.join(NL)); console.log(L.join(NL));
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
