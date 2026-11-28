#!/usr/bin/env node
// social-login.mjs — login MANUAL oleh owner ke Instagram/TikTok di PROFIL BROWSER KHUSUS autoposter (ADR-0005).
// - Chrome dibuka sebagai proses BIASA (bukan diluncurkan Playwright): tanpa spanduk "automated test software" dan tanpa penanda otomatisasi, karena
//   yang mengetik adalah manusia (owner). Platform yang melihat browser otomatis di halaman login dapat membatasi percobaan (terbukti TikTok, 16 Okt 2026).
// - Profil terpisah dari Chrome harian owner: workspace/browser-profile-social/<platform> (di D:, tidak diredirect penyimpanan virtual aplikasi Claude).
// - Skrip ini TIDAK mengetik apa pun dan TIDAK membaca kata sandi. Skrip hanya menyambung (CDP lokal) untuk memeriksa APAKAH cookie sesi ada
//   (nama cookie dan kedaluwarsa saja; nilainya tidak pernah dibaca, dicetak, atau disimpan di tempat lain).
// Pemakaian:
//   node scripts/autopost/social-login.mjs --platform instagram            (buka jendela login, tunggu sampai sesi terdeteksi)
//   node scripts/autopost/social-login.mjs --platform tiktok --timeout 900
//   node scripts/autopost/social-login.mjs --platform instagram --check    (tanpa jendela terlihat: apakah sesi masih ada?)
import '../playwright-env.mjs'; // harus pertama: arahkan Playwright ke tools/ms-playwright bila ada
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SOCIAL_PROFILE_ROOT = path.join(root, 'workspace', 'browser-profile-social');

/** Konfigurasi per platform: halaman login, domain cookie, nama cookie penanda sesi masuk, dan port debug lokal. */
export const PLATFORMS = Object.freeze({
  instagram: { name: 'Instagram', loginUrl: 'https://www.instagram.com/accounts/login/', homeUrl: 'https://www.instagram.com/', domain: /(^|\.)instagram\.com$/i, sessionCookies: ['sessionid'], port: 9341 },
  tiktok: { name: 'TikTok', loginUrl: 'https://www.tiktok.com/login', homeUrl: 'https://www.tiktok.com/', domain: /(^|\.)tiktok\.com$/i, sessionCookies: ['sessionid', 'sid_tt', 'sessionid_ss'], port: 9342 },
  // Threads memakai akun Instagram yang sama, tetapi sesinya (cookie) hidup di domain threads.com: profil Chrome sendiri, login sekali oleh owner.
  threads: { name: 'Threads', loginUrl: 'https://www.threads.com/login', homeUrl: 'https://www.threads.com/', domain: /(^|\.)threads\.(com|net)$/i, sessionCookies: ['sessionid'], port: 9343 },
});

/** Merek (akun) yang punya profil Chrome sendiri. edukasiai memakai jalur lama; merek lain di workspace/browser-profile-social/<merek>/<platform> dengan port debug digeser. */
export const DEFAULT_BRAND = 'edukasiai';
export const BRANDS = Object.freeze({ edukasiai: { portOffset: 0 }, megaclass: { portOffset: 10 }, 'megaclass-engage': { portOffset: 20 }, 'edukasiai-engage': { portOffset: 30 } }); // *-engage: browser TERPISAH untuk membaca komentar/metrik (bukan browser posting)
const assertBrand = (brand) => { if (!Object.hasOwn(BRANDS, brand)) throw new Error(`merek tidak dikenal: ${brand}`); return brand; };
export const profileDirFor = (platform, brand = DEFAULT_BRAND) => (assertBrand(brand) === DEFAULT_BRAND ? path.join(SOCIAL_PROFILE_ROOT, platform) : path.join(SOCIAL_PROFILE_ROOT, brand, platform));
export const portFor = (platform, brand = DEFAULT_BRAND) => { const p = PLATFORMS[platform]; if (!p) throw new Error(`platform tidak dikenal: ${platform}`); return p.port + BRANDS[assertBrand(brand)].portOffset; };
/** Profil Chrome untuk PENCARIAN GAMBAR Designer (capture-asset): dibuka dengan cara yang SAMA dengan publisher (Chrome biasa + CDP, tanpa penanda otomatisasi). */
export const SEARCH_PROFILE = Object.freeze({ dir: path.join(SOCIAL_PROFILE_ROOT, 'search'), port: 9340 }); // 9340: tidak boleh sama dengan port platform mana pun (Threads memakai 9343; tabrakan ditemukan 25 Nov 2026)

/** Murni: dari daftar cookie, apakah sesi masuk ada dan belum kedaluwarsa? Hanya nama dan kedaluwarsa yang dibaca. */
export function sessionState(platform, cookies, nowSec = Date.now() / 1000) {
  const p = PLATFORMS[platform]; if (!p) return { loggedIn: false, reason: 'platform tidak dikenal' };
  const hit = (cookies ?? []).filter((c) => p.domain.test(String(c.domain ?? '').replace(/^\./, '')) && p.sessionCookies.includes(c.name));
  if (!hit.length) return { loggedIn: false, reason: 'cookie sesi tidak ada' };
  const live = hit.filter((c) => c.expires === -1 || c.expires === undefined || c.expires > nowSec);
  if (!live.length) return { loggedIn: false, reason: 'sesi kedaluwarsa' };
  const exp = Math.max(...live.map((c) => (c.expires > 0 ? c.expires : 0)));
  return { loggedIn: true, expiresAt: exp > 0 ? new Date(exp * 1000).toISOString() : null };
}

/** Lokasi chrome.exe (CHROME_PATH bila diatur, lalu lokasi pemasangan biasa). */
export function findChrome(env = process.env, exists = existsSync) {
  const c = [env.CHROME_PATH, path.join(env.PROGRAMFILES ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')];
  return c.filter(Boolean).find((p) => exists(p)) ?? null;
}

/** Argumen Chrome biasa: profil khusus + port debug lokal; TANPA --enable-automation. headless hanya untuk --check. */
export function chromeArgs({ dir, port, url, headless, offscreen = false }) {
  // offscreen: jendela di luar layar (tidak mengganggu owner) tetapi tetap dirender penuh (Chrome tidak diminta menghentikan render jendela yang tertutup).
  // AAO_SHOW_BROWSER=1: owner ingin menonton; jendela otomatis dibuka di layar, bukan di luar layar.
  const off = offscreen && !headless && process.env.AAO_SHOW_BROWSER !== '1' ? ['--window-position=-32000,0', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] : [];
  // --disable-gpu: Chrome otomatis (publikasi, pencarian gambar, analitik) berjalan tanpa percepatan GPU. Laptop ini memakai dua GPU (Intel HD 620 + AMD R5 M435, driver 2020):
  // proses GPU Chrome yang crash/berpindah GPU membuat layar patah-patah dan terdengar seperti GPU restart. Render perangkat lunak cukup untuk mengisi formulir dan memotret halaman.
  return [`--user-data-dir=${dir}`, `--remote-debugging-port=${port}`, '--disable-gpu', '--disable-gpu-compositing', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--renderer-process-limit=1', '--js-flags=--max-old-space-size=384', '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', ...off, ...(headless ? ['--headless=new'] : []), url];
}

async function connect(port, timeoutMs = 30000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < timeoutMs) {
    try { return await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 800)); }
  }
  throw new Error(`tidak bisa tersambung ke Chrome (port ${port}): ${String(last?.message ?? last).slice(0, 80)}`);
}

async function closeChrome(browser, child) {
  try { const s = await browser.newBrowserCDPSession(); await s.send('Browser.close'); } catch { /* sudah tertutup */ }
  await new Promise((r) => setTimeout(r, 1500));
  try { if (child && child.exitCode === null) child.kill(); } catch { /* sudah mati */ }
}

export async function main(argv) {
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const platform = get('--platform', null);
  const SEARCH = platform === 'search'; // profil Chrome pencarian gambar Designer: owner menyelesaikan verifikasi mesin pencari sendiri di jendela ini
  if (!PLATFORMS[platform] && !SEARCH) { console.error(`Pakai: --platform ${[...Object.keys(PLATFORMS), 'search'].join('|')} [--check] [--timeout 600]`); return 1; }
  const P = SEARCH ? { name: 'Pencarian gambar', loginUrl: 'https://www.google.com/search?q=logo&tbm=isch', homeUrl: 'https://www.google.com/', port: SEARCH_PROFILE.port } : PLATFORMS[platform];
  const check = argv.includes('--check');
  const timeoutS = Number(get('--timeout', '600'));
  const chrome = findChrome();
  if (!chrome) { console.error('chrome.exe tidak ditemukan. Pasang Google Chrome atau atur CHROME_PATH.'); return 1; }
  const brand = get('--brand', DEFAULT_BRAND);
  if (!Object.hasOwn(BRANDS, brand)) { console.error(`Merek tidak dikenal: ${brand} (pilihan: ${Object.keys(BRANDS).join(', ')})`); return 1; }
  const dir = SEARCH ? SEARCH_PROFILE.dir : profileDirFor(platform, brand);
  const port = SEARCH ? P.port : portFor(platform, brand);
  mkdirSync(dir, { recursive: true });
  const startUrl = get('--url', null) ?? (check ? P.homeUrl : P.loginUrl); // --url: mis. halaman kode QR TikTok (https://www.tiktok.com/login/qrcode)
  const child = spawn(chrome, chromeArgs({ dir, port, url: startUrl, headless: check }), { stdio: 'ignore', windowsHide: check });
  child.on('error', (e) => console.error(`gagal membuka Chrome: ${e.message}`));
  let browser;
  try {
    browser = await connect(port);
    const ctx = browser.contexts()[0];
    if (SEARCH) {
      console.log(`Jendela Chrome pencarian terbuka. Selesaikan verifikasi/CAPTCHA Google di jendela itu, cari gambar sekali agar hasil muncul, lalu TUTUP jendelanya (maks ${timeoutS} dtk). Sesi tersimpan di profil ini dan dipakai pengambilan gambar Designer.`);
      const t0 = Date.now(); while (Date.now() - t0 < timeoutS * 1000 && child.exitCode === null) await new Promise((r) => setTimeout(r, 2000));
      console.log('Selesai.'); return 0;
    }
    if (check) {
      await new Promise((r) => setTimeout(r, 3000));
      const s = sessionState(platform, await ctx.cookies());
      console.log(`${P.name}: ${s.loggedIn ? `sesi MASUK${s.expiresAt ? ` (cookie berlaku sampai ${s.expiresAt.slice(0, 10)})` : ''}` : `BELUM masuk (${s.reason})`}`);
      return s.loggedIn ? 0 : 2;
    }
    console.log(`Jendela Chrome khusus terbuka. Login ${P.name} DI JENDELA ITU (ketik sendiri, termasuk kode 2FA bila diminta). Saya hanya menunggu sampai sesi terdeteksi (maks ${timeoutS} dtk) dan tidak membaca kata sandi.`);
    const t0 = Date.now(); let ok = false;
    while (Date.now() - t0 < timeoutS * 1000) {
      await new Promise((r) => setTimeout(r, 2000));
      if (child.exitCode !== null) break; // owner menutup jendela
      if (sessionState(platform, await ctx.cookies().catch(() => [])).loggedIn) { ok = true; break; }
    }
    if (ok) await new Promise((r) => setTimeout(r, 4000)); // beri waktu halaman menulis cookie lain (mis. dialog "simpan info login")
    console.log(ok ? `Sesi ${P.name} tersimpan di ${path.relative(root, dir)}. Jendela ditutup.` : 'Waktu habis atau jendela ditutup tanpa sesi masuk; tidak ada yang dicatat sebagai berhasil.');
    return ok ? 0 : 2;
  } finally {
    if (browser) await closeChrome(browser, child); else { try { child.kill(); } catch { /* abaikan */ } }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e.message ?? e); process.exit(1); });
}

/**
 * Buka Chrome biasa dengan profil khusus platform dan sambungkan Playwright lewat CDP lokal (tanpa penanda otomatisasi).
 * Mengembalikan { browser, ctx, page, close() }. headless=false menampilkan jendela (dry-run pertama sebaiknya terlihat).
 */
export async function openChromeProfile({ dir, port, url = 'about:blank', headless = false, offscreen = false }) {
  const chrome = findChrome(); if (!chrome) throw new Error('chrome.exe tidak ditemukan');
  mkdirSync(dir, { recursive: true });
  const child = spawn(chrome, chromeArgs({ dir, port, url, headless, offscreen }), { stdio: 'ignore', windowsHide: headless });
  const browser = await connect(port);
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((p) => /^https?:/.test(p.url())) ?? ctx.pages()[0] ?? (await ctx.newPage());
  return { browser, ctx, page, child, close: () => closeChrome(browser, child) };
}

export async function openSocialChrome(platform, { headless = false, url = null, offscreen = false, brand = DEFAULT_BRAND } = {}) {
  const P = PLATFORMS[platform]; if (!P) throw new Error(`platform tidak dikenal: ${platform}`);
  return openChromeProfile({ dir: profileDirFor(platform, brand), port: portFor(platform, brand), url: url ?? P.homeUrl, headless, offscreen });
}

/**
 * Pindahkan jendela Chrome otomatis yang SEDANG berjalan ke layar (show=true) atau kembali ke luar layar (show=false), lewat CDP lokal.
 * Dipakai owner untuk menonton browser otomatis tanpa mengganggu jalannya. Mengembalikan false bila tidak ada Chrome di port itu.
 */
export async function revealWindow(port, { show = true } = {}) {
  let browser;
  try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 4000 }); } catch { return false; }
  try {
    const s = await browser.newBrowserCDPSession();
    const { targetInfos } = await s.send('Target.getTargets');
    const page = targetInfos.find((t) => t.type === 'page');
    if (!page) return false;
    const { windowId } = await s.send('Browser.getWindowForTarget', { targetId: page.targetId });
    await s.send('Browser.setWindowBounds', { windowId, bounds: show ? { left: 60, top: 40, width: 1280, height: 900, windowState: 'normal' } : { left: -32000, top: 0 } });
    if (show) await s.send('Target.activateTarget', { targetId: page.targetId });
    return true;
  } catch { return false; } finally { try { await browser.close(); } catch { /* abaikan: hanya memutus sambungan */ } }
}

/** Profil Chrome untuk PENCARIAN GAMBAR Designer (capture-asset): cara membuka SAMA dengan publisher (Chrome biasa + CDP, tanpa penanda otomatisasi). */
export const openSearchChrome = (opts = {}) => openChromeProfile({ ...SEARCH_PROFILE, ...opts });
