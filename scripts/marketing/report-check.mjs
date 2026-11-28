// Gerbang KODE untuk laporan riset kompetitor: kompetitor tanpa URL yang hidup dianggap karangan (insiden MAR-338, 28 Nov 2026).
// Dipakai: node scripts/marketing/report-check.mjs <berkas.md> [minimal situs, bawaan 3]. Keluar 0 = lolos.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const OWN = /(^|\.)(megaclassdigital\.com|localhost)$|^127\./i;

export function externalUrls(text) {
  const urls = (String(text).match(/https?:\/\/[^\s)\]>"'`|]+/g) ?? []).map((u) => u.replace(/[.,;:*_]+$/, ''));
  return [...new Set(urls)].filter((u) => { try { return !OWN.test(new URL(u).hostname); } catch { return false; } });
}

// 404/410 dan domain yang tidak ada = mati. 401/403/429 (penolak bot) tetap berarti halamannya ada.
const alive = async (url, fetcher) => {
  try {
    const r = await fetcher(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'Mozilla/5.0 report-check' } });
    return r.status !== 404 && r.status !== 410 && r.status < 500;
  } catch { return false; }
};

export async function checkSources(text, { min = 3, fetcher = fetch } = {}) {
  const urls = externalUrls(text).slice(0, 30);
  const results = await Promise.all(urls.map(async (u) => ({ url: u, ok: await alive(u, fetcher) })));
  const dead = results.filter((r) => !r.ok).map((r) => r.url);
  const hosts = new Set(results.filter((r) => r.ok).map((r) => new URL(r.url).hostname.replace(/^www\./, '')));
  const ok = hosts.size >= min && dead.length <= 1;
  return { ok, hosts: hosts.size, dead, reason: ok ? '' : `butuh minimal ${min} situs luar yang bisa dibuka (ada ${hosts.size}), tautan mati ${dead.length}${dead.length ? `: ${dead.slice(0, 3).join(' ')}` : ''}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [file, min] = process.argv.slice(2);
  const r = await checkSources(fs.readFileSync(file, 'utf8'), { min: Number(min) || 3 });
  console.log(JSON.stringify(r));
  process.exitCode = r.ok ? 0 : 1;
}
