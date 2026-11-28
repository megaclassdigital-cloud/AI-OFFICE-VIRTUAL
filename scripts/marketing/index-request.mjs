#!/usr/bin/env node
// index-request.mjs — mengajukan indexing URL baru/berubah ke Google Search Console (Pemeriksaan URL -> "Minta pengindeksan") lewat sesi browser
// Mega Class yang sudah login (sama dengan gsc.mjs). Hanya URL milik situs sendiri dari sitemap.xml; kuota harian dijaga KODE (Google membatasi ~10/hari).
//   node scripts/marketing/index-request.mjs status          -> antrean dan riwayat
//   node scripts/marketing/index-request.mjs plan            -> URL yang akan diajukan (tanpa membuka browser)
//   node scripts/marketing/index-request.mjs run [--max N]   -> ajukan sebanyak kuota hari ini
//   node scripts/marketing/index-request.mjs one <url>       -> ajukan satu URL milik situs (untuk artikel yang baru terbit)
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { closeDialogs, hideHelpPanel } from './gsc-dialog.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/seo');
const STATE = path.join(DIR, 'index-requests.json');
const SITE = 'https://megaclassdigital.com';
export const DAILY_LIMIT = 10; // batas Google sekitar 10 per hari; owner 20 Nov: agresif, pakai penuh (pengajuan manual owner berbagi kuota yang sama)
const dayOf = (ms) => (Number.isFinite(ms) ? new Date(ms + 7 * 3600e3).toISOString().slice(0, 10) : ''); // hari WIB; tanggal rusak tidak dihitung

/** Murni: ambil {loc, lastmod} dari teks sitemap.xml. */
export function parseSitemap(xml) {
  return [...String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({ loc: (/<loc>([^<]+)<\/loc>/.exec(m[1]) ?? [])[1]?.trim(), lastmod: (/<lastmod>([^<]+)<\/lastmod>/.exec(m[1]) ?? [])[1]?.trim() ?? null })).filter((x) => x.loc && x.loc.startsWith(SITE + '/') || x.loc === SITE);
}
/** Murni: URL yang perlu diajukan: belum pernah, atau lastmod lebih baru dari pengajuan terakhir. Terbaru dulu, dibatasi kuota hari ini. */
export function pickPending(entries, state, { now = Date.now(), limit = DAILY_LIMIT, max = Infinity } = {}) {
  const today = dayOf(now); const doneToday = Object.values(state.requests ?? {}).filter((r) => r.ok && dayOf(Date.parse(r.at)) === today).length;
  const room = Math.max(0, Math.min(limit - doneToday, max));
  const need = entries.filter((e) => {
    const r = state.requests?.[e.loc]; if (!r?.ok) return !(r && r.fail >= 3 && now - Date.parse(r.at) < 24 * 3600e3);
    return e.lastmod && Date.parse(e.lastmod) > Date.parse(r.at);
  }).sort((a, b) => String(b.lastmod ?? '').localeCompare(String(a.lastmod ?? '')));
  return { pick: need.slice(0, room), pending: need.length, doneToday, room };
}
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const out = (o) => process.stdout.write(JSON.stringify(o, null, 1) + '\n');
const loadState = () => rd(STATE, { requests: {} });
const saveState = (s) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 1)); };
const getSitemap = async () => parseSitemap(await fetch(`${SITE}/sitemap.xml`, { signal: AbortSignal.timeout(30000) }).then((r) => r.text()));

/** Simpan tangkapan layar + teks saat alur gagal, supaya penyebabnya bisa ditelusuri tanpa menebak. */
async function shot(b, name) {
  try { const d = path.join(DIR, 'look'); fs.mkdirSync(d, { recursive: true }); await b.page.screenshot({ path: path.join(d, name + '.png') }); fs.writeFileSync(path.join(d, name + '.txt'), `URL: ${b.page.url()}\n\n${await b.page.evaluate(() => document.body?.innerText ?? '')}`); } catch { /* diagnosis opsional */ }
}

async function requestOne(b, url) {
  const res = encodeURIComponent('https://megaclassdigital.com/'); // properti Search Console kita bertipe URL-prefix (terbukti dari gsc.mjs fetch)
  // Deep link inspect sudah 404: pakai kotak "Periksa URL apa pun" di atas halaman ringkasan properti.
  await b.page.goto(`https://search.google.com/search-console?resource_id=${res}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await b.page.waitForTimeout(7000);
  if (/accounts\.google\.com/.test(b.page.url())) return { ok: false, note: 'sesi Google tidak valid' };
  await closeDialogs(b.page); // sisa dialog dari URL sebelumnya atau banner awal tidak boleh menghalangi kotak Periksa URL
  const box = b.page.getByRole('combobox', { name: /inspect|periksa/i }).or(b.page.getByRole('textbox', { name: /inspect|periksa/i })).or(b.page.getByRole('searchbox')).first();
  if (!(await box.count())) { await shot(b, 'tanpa-kotak-periksa'); return { ok: false, note: 'kotak Periksa URL tidak ditemukan' }; }
  await box.click({ timeout: 10000 }); await box.fill(url); await b.page.keyboard.press('Enter');
  await b.page.waitForTimeout(12000);
  const btn = b.page.getByRole('button', { name: /request indexing|minta pengindeksan/i }).first();
  if (!(await btn.count())) {
    const t = await b.page.evaluate(() => document.body?.innerText ?? '');
    if (/URL is on Google|URL ada di Google/i.test(t) && !/Request indexing/i.test(t)) return { ok: true, note: 'sudah di Google' };
    await shot(b, 'tanpa-tombol-indeks'); return { ok: false, note: 'tombol Minta pengindeksan tidak ditemukan' };
  }
  await hideHelpPanel(b.page); // panel bisa muncul belakangan, setelah hasil inspeksi dimuat
  await btn.click({ timeout: 20000 });
  const done = b.page.getByText(/indexing requested|pengindeksan diminta|permintaan pengindeksan/i).first();
  await done.waitFor({ timeout: 150000 }).catch(() => {});
  const body = await b.page.evaluate(() => document.body?.innerText ?? '');
  const ok = /indexing requested|pengindeksan diminta/i.test(body);
  const closed = await closeDialogs(b.page); if (!closed) await shot(b, 'dialog-tidak-tertutup');
  if (!ok && /quota|kuota/i.test(body)) return { ok: false, quota: true, note: 'kuota harian Google habis' };
  return { ok, note: (ok ? 'diajukan' : 'tidak ada konfirmasi "Indexing requested"') + (closed ? '' : ' (dialog hasil tidak bisa ditutup otomatis)') };
}

async function runBatch(targets) {
  const { openChromeProfile, profileDirFor, portFor } = await import('../autopost/social-login.mjs');
  const { acquireBrowser, releaseBrowser } = await import('../autopost/browser-lock.mjs');
  if (!acquireBrowser('gsc-index')) return out({ galat: 'browser Mega sedang dipakai proses lain; coba lagi nanti' });
  const state = loadState(); const results = []; let b;
  try {
    b = await openChromeProfile({ dir: profileDirFor('tiktok', 'megaclass'), port: portFor('tiktok', 'megaclass'), url: 'about:blank', headless: false, offscreen: false });
    for (const t of targets) {
      const r = await requestOne(b, t.loc).catch(async (e) => { await shot(b, 'galat'); try { fs.appendFileSync(path.join(DIR, 'look', 'galat.log'), `${new Date().toISOString()} ${t.loc}\n${String(e.message).slice(0, 1500)}\n\n`); } catch { /* diagnosis opsional */ } return { ok: false, note: String(e.message).split('\n')[0].slice(0, 120) }; });
      const prev = state.requests[t.loc];
      state.requests[t.loc] = { at: new Date().toISOString(), ok: r.ok, note: r.note, fail: r.ok ? 0 : (prev?.fail ?? 0) + 1 };
      results.push({ url: t.loc, ...r }); saveState(state);
      if (r.quota || /sesi Google/.test(r.note ?? '')) break;
    }
  } catch (e) { results.push({ galat: String(e.message).split('\n')[0] }); }
  finally { await b?.close?.().catch(() => {}); releaseBrowser('gsc-index'); }
  out({ at: new Date().toISOString(), hasil: results });
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [cmd, a1, a2] = process.argv.slice(2); const state = loadState();
  if (cmd === 'status') out({ diajukanHariIni: pickPending([], state).doneToday, jumlahRiwayat: Object.keys(state.requests).length, riwayat: state.requests });
  else if (cmd === 'plan') out(pickPending(await getSitemap(), state, {}));
  else if (cmd === 'run') { const max = a1 === '--max' ? Number(a2) : Infinity; const p = pickPending(await getSitemap(), state, { max }); if (!p.pick.length) out({ tugas: 'tidak ada', ...p }); else await runBatch(p.pick); }
  else if (cmd === 'one') { if (!a1 || !(a1.startsWith(SITE + '/') || a1 === SITE)) out({ galat: `URL harus milik ${SITE}` }); else await runBatch([{ loc: a1 }]); }
  else out({ galat: 'pakai: status | plan | run [--max N] | one <url>' });
}
