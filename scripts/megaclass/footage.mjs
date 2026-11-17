// footage.mjs — footage B-roll "tangkapan" (14 Nov 2026, usul owner): gambar nyata diambil KODE lewat browser (screenshot), bukan dikarang LLM
// dan bukan kartu buatan kode. Cara kerja sama dengan Designer EdukasiAI (scripts/capture-asset.mjs): agen hanya MENULIS permintaan di storyboard
// (broll.kind = 'tangkapan' + objek + query/url); kode yang membuka browser dan mengambil gambar.
//   objek 'foto'   : screenshot hasil pencarian gambar tentang topik (ilustrasi nyata, bukan stok berlisensi).
//   objek 'produk' : tampilan produk/rilis ASLI.   objek 'merek': logo ASLI (wajib `merek`).
//   objek 'halaman': screenshot halaman web `url` (https) yang dibuka kode, mis. sumber data yang disitir.
// Aturan: tidak ada gambar pengganti diam-diam; bila tak ditemukan/diblokir, render GAGAL dengan sebab yang jelas dan kembali ke Video Editor.
// CAPTCHA tidak dilewati (mengikuti capture-asset). Owner dapat menaruh berkas sendiri: <folder footage>/owner-<fNN>.png (menang atas pencarian).
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const FOOTAGE_OK = new Set(['captured', 'owner-supplied']);
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const readJ = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** Permintaan footage dari storyboard: satu per adegan ber-broll 'tangkapan'. */
export function footageRequests(storyboard) {
  const out = [];
  (storyboard?.scenes ?? []).forEach((s, i) => {
    const b = s.data?.broll; if (b?.kind !== 'tangkapan') return;
    out.push({ scene: i, file: `f${String(i + 1).padStart(2, '0')}.png`, objek: b.objek, query: String(b.query ?? '').trim(), merek: b.merek ?? null, url: b.url ?? null, title: b.title ?? '' });
  });
  return out;
}

const sameKey = (a, b) => a.objek === b.objek && a.query === b.query && (a.url ?? null) === (b.url ?? null) && (a.merek ?? null) === (b.merek ?? null);

/**
 * Pastikan semua footage ada di `dir`. `capture(reqs, dir, {log})` mengambil yang belum ada dan mengembalikan [{ file, status, source?, engine?, reason? }]
 * (diinjeksi agar bisa diuji tanpa browser). Hasil: { ok, files: {indeksAdegan: {file, host}}, errors, manifest }.
 */
export async function ensureFootage({ storyboard, dir, capture = defaultCapture, log = () => {} }) {
  const reqs = footageRequests(storyboard);
  if (!reqs.length) return { ok: true, files: {}, errors: [], manifest: null };
  mkdirSync(dir, { recursive: true });
  const manifestFile = path.join(dir, 'footage-manifest.json'); const prev = readJ(manifestFile)?.assets ?? [];
  const entries = []; const todo = [];
  for (const r of reqs) {
    const out = path.join(dir, r.file); const owner = path.join(dir, 'owner-' + r.file);
    if (existsSync(owner)) { copyFileSync(owner, out); entries.push({ ...r, status: 'owner-supplied', source: 'owner' }); continue; }
    const was = prev.find((x) => x.file === r.file);
    if (was && FOOTAGE_OK.has(was.status) && sameKey(was, r) && existsSync(out) && statSync(out).size > 2000) { entries.push(was); continue; } // sudah diambil untuk permintaan yang sama
    todo.push(r);
  }
  if (todo.length) {
    let got = [];
    try { got = await capture(todo, dir, { log }); } catch (e) { got = todo.map((r) => ({ file: r.file, status: 'missing', reason: 'galat: ' + String(e?.message ?? e).slice(0, 120) })); }
    for (const r of todo) entries.push({ ...r, ...(got.find((x) => x.file === r.file) ?? { status: 'missing', reason: 'tidak ada hasil' }), capturedAt: new Date().toISOString() });
  }
  entries.sort((a, b) => a.scene - b.scene);
  const errors = entries.filter((e) => !FOOTAGE_OK.has(e.status) || !existsSync(path.join(dir, e.file))).map((e) => {
    const why = e.status === 'blocked' ? 'mesin pencari memblokir pengambilan (CAPTCHA tidak dilewati); coba lagi nanti atau taruh gambar asli sebagai ' + `owner-${e.file}` : `gambar tidak ditemukan (${String(e.reason ?? e.status).slice(0, 160)})`;
    return `FOOTAGE adegan ${e.scene + 1}: ${why}. Ubah query/objek (istilah lebih umum atau lebih spesifik); bila tetap gagal, ganti kartu itu menjadi kind 'kartu' dengan title yang SAMA. Jangan memakai gambar pengganti.`;
  });
  const manifest = { createdAt: new Date().toISOString(), note: 'Tangkapan layar hasil pencarian/halaman web atau berkas owner. Hak cipta tetap milik pemilik aslinya; dipakai sebagai ilustrasi bersumber.', complete: errors.length === 0, assets: entries };
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  const files = {};
  for (const e of entries) if (FOOTAGE_OK.has(e.status) && existsSync(path.join(dir, e.file))) files[e.scene] = { file: path.join(dir, e.file), host: hostOf(e.url ?? e.source) || 'hasil pencarian gambar' }; // pencarian gambar: host CDN (gstatic dsb.) tidak bermakna bagi penonton
  return { ok: errors.length === 0, files, errors, manifest };
}

/** Pengambil bawaan: browser SAMA dengan capture-asset (Chrome biasa di luar layar; cadangan Chromium), mesin google -> bing. */
export async function defaultCapture(reqs, dir, { log = () => {} } = {}) {
  const cap = await import('../capture-asset.mjs');
  const { acquireBrowser, releaseBrowser } = await import('../autopost/browser-lock.mjs');
  const { openSearchChrome } = await import('../autopost/social-login.mjs');
  const { chromium } = await import('playwright');
  let session = null; let browser = null; let ctx = null;
  try {
    try {
      for (let i = 0; i < 20 && !acquireBrowser(String(process.pid), Date.now(), 'search'); i++) await new Promise((r) => setTimeout(r, 3000));
      session = await openSearchChrome({ offscreen: true }); ctx = session.ctx; cap.CAPTCHA.enabled = true;
    } catch (e) {
      log('footage: Chrome biasa gagal (' + String(e.message).slice(0, 80) + '); memakai Chromium');
      try { await session?.close(); } catch { /* sudah tertutup */ } session = null;
      browser = await chromium.launch({ headless: true }); ctx = await browser.newContext({ locale: 'id-ID', viewport: { width: 1400, height: 1000 } });
    }
    const page = await ctx.newPage(); const state = { blocked: new Set() }; const results = []; let n = 0;
    const PACE = Number(process.env.AAO_CAPTURE_PACE_MS ?? 9000);
    for (const r of reqs) {
      const out = path.join(dir, r.file);
      if (r.objek === 'halaman') {
        try {
          await page.setViewportSize({ width: 1400, height: 1000 });
          await page.goto(r.url, { waitUntil: 'domcontentloaded', timeout: 30000 }); await cap.dismissConsent(page); await page.waitForTimeout(2500);
          await page.screenshot({ path: out, type: 'png', clip: { x: 0, y: 0, width: 1400, height: 740 } }); // rasio ~1,9 = kotak kartu
          results.push(statSync(out).size > 20000 ? { file: r.file, status: 'captured', source: r.url, engine: 'halaman' } : { file: r.file, status: 'missing', reason: 'halaman kosong/terlalu sedikit isi' });
        } catch (e) { results.push({ file: r.file, status: 'missing', reason: 'halaman tak terbuka: ' + String(e.message).slice(0, 100) }); }
        continue;
      }
      if (n++ > 0) await new Promise((res) => setTimeout(res, PACE)); // jeda antar pencarian (bukan mengakali verifikasi)
      const creq = { kind: r.objek === 'foto' ? 'photo' : r.objek === 'produk' ? 'product' : 'brand', query: r.query, brand: r.merek ?? undefined };
      const x = await cap.captureOne(page, creq, out, ['google', 'bing'], state).catch((e) => ({ status: 'missing', reason: 'galat: ' + e.message }));
      results.push({ file: r.file, ...x });
    }
    return results;
  } finally {
    if (session) { await session.close().catch(() => {}); releaseBrowser(String(process.pid), 'search'); } else { if (ctx) await ctx.close().catch(() => {}); if (browser) await browser.close().catch(() => {}); }
  }
}
