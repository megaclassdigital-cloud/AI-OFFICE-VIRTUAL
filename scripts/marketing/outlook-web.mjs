#!/usr/bin/env node
// outlook-web.mjs — kirim email lewat Outlook.com WEB yang login di profil Chrome khusus (SMTP/basic auth ditutup Microsoft: 535 5.7.139).
//   node scripts/marketing/outlook-web.mjs login   -> HANYA owner: jendela Outlook TERLIHAT; login manual (password diketik owner), tutup jendela bila inbox sudah terbuka
//   node scripts/marketing/outlook-web.mjs status  -> apakah sesi Outlook ada di profil
// Dipakai email-send.mjs (transport "web"). Kode membuka tautan tulis-pesan berisi penerima/subjek/isi, lalu menekan Kirim. Tidak membaca inbox.
// Cara kerja rapuh bila tampilan Outlook berubah: gagal = hasil 'error' (tidak dihitung blokir), tidak mengirim ganda (pesan hanya dianggap terkirim bila jendela tulis menutup).
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openChromeProfile, SOCIAL_PROFILE_ROOT } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';

export const PROFILE = { dir: path.join(SOCIAL_PROFILE_ROOT, 'outlook-mail'), port: 9370 };
const COMPOSE = (to, subject, body) => `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(subject)}`; // isi diketik kode (parameter body diabaikan Outlook)
const LOCK_RE = /akun Anda telah dikunci|account has been locked|unusual activity|aktivitas tidak biasa|temporarily restricted|dibatasi sementara|verify your identity|verifikasi identitas|sending limit|batas pengiriman|too many messages|terlalu banyak pesan/i;
export const hasProfile = () => fs.existsSync(PROFILE.dir);
const hasSession = (cookies) => cookies.some((c) => /(live|outlook|office|microsoftonline)\.com$/.test(String(c.domain).replace(/^\./, '')) && /^(ESTSAUTH|ESTSAUTHPERSISTENT|RPSSecAuth|MSPAuth|MSPProf|X-OWA-CANARY)/i.test(c.name));

async function closeExisting() {
  try {
    const v = await fetch(`http://127.0.0.1:${PROFILE.port}/json/version`, { signal: AbortSignal.timeout(2500) }).then((r) => r.json()); if (!v?.webSocketDebuggerUrl) return;
    const { chromium } = await import('playwright'); const b = await chromium.connectOverCDP(`http://127.0.0.1:${PROFILE.port}`);
    await (await b.newBrowserCDPSession()).send('Browser.close').catch(() => {}); await new Promise((r) => setTimeout(r, 2500));
  } catch { /* tidak ada instans lama */ }
}

/** Kirim satu email. Mengembalikan { outcome: 'ok'|'block'|'error'|'auth', detail }. */
export async function sendViaOutlookWeb({ to, subject, body }) {
  if (!hasProfile()) return { outcome: 'auth', detail: 'belum login Outlook web; owner jalankan: node scripts/marketing/outlook-web.mjs login' };
  if (acquireBrowser('outlook-web', Date.now(), 'outlook-web') === false) return { outcome: 'error', detail: 'browser sedang dipakai proses lain' };
  let b;
  try {
    b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: true });
    const { page } = b;
    await page.goto(COMPOSE(to, subject, body), { waitUntil: 'domcontentloaded', timeout: 60000 });
    if (/login\.(live|microsoftonline)\.com/.test(page.url())) return { outcome: 'auth', detail: 'sesi Outlook habis; owner login ulang' };
    // Halaman tulis-pesan lambat (sering 15-30 dtk, lebih lambat di jendela di luar layar): tunggu tombol Kirim sampai 100 dtk.
    const send = page.locator('button[aria-label="Kirim"], button[aria-label="Send"], button:has-text("Kirim"), button:has-text("Send")').first();
    await send.waitFor({ state: 'visible', timeout: 100000 }).catch(() => {});
    const text = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
    if (LOCK_RE.test(text)) return { outcome: 'block', detail: 'Outlook menampilkan pembatasan/verifikasi akun' };
    if (!(await send.count())) return { outcome: 'error', detail: 'tombol Kirim tidak muncul dalam 100 dtk (halaman lambat atau tampilan berubah)' };
    // Penerima dan subjek terisi dari tautan, tetapi ISI tidak: kode mengetik isi sendiri ke kolom isi, lalu memeriksanya sebelum Kirim.
    // Kolom "Kepada" juga contenteditable (uji 18 Nov: isi masuk ke Kepada). Kolom isi = yang tertinggi di antara semuanya.
    // Editor isi dimuat belakangan dari tombol Kirim: tunggu sampai ada kolom edit tinggi (maks 60 dtk).
    await page.waitForFunction(() => [...document.querySelectorAll('div[contenteditable="true"]')].some((e) => e.getBoundingClientRect().height >= 60), null, { timeout: 60000 }).catch(() => {});
    const idx = await page.evaluate(() => { const els = [...document.querySelectorAll('div[contenteditable="true"]')]; let best = -1, h = 0; els.forEach((e, i) => { const r = e.getBoundingClientRect(); if (r.height > h) { h = r.height; best = i; } }); return h >= 60 ? best : -1; }).catch(() => -1);
    if (idx < 0) return { outcome: 'error', detail: 'kolom isi pesan tidak ditemukan' };
    const bodyBox = page.locator('div[contenteditable="true"]').nth(idx);
    await bodyBox.click({ timeout: 10000 }); await page.keyboard.press('Control+End');
    const lines = String(body).split('\n'); for (let i = 0; i < lines.length; i++) { if (lines[i]) await page.keyboard.insertText(lines[i]); if (i < lines.length - 1) await page.keyboard.press('Enter'); }
    await page.waitForTimeout(800);
    const typed = await bodyBox.evaluate((e) => (e.innerText ?? '').trim()).catch(() => '');
    if (typed.length < Math.min(20, String(body).trim().length)) return { outcome: 'error', detail: 'isi pesan tidak terisi di jendela tulis; tidak dikirim' };
    const toChip = await page.evaluate((addr) => (document.body?.innerText ?? '').toLowerCase().includes(addr.toLowerCase()), to).catch(() => false);
    const toInvalid = await page.evaluate(() => /Tidak ditemukan hasil|didn't find|invalid/i.test(document.querySelector('[role=listbox]')?.innerText ?? '')).catch(() => false);
    if (toInvalid) return { outcome: 'error', detail: 'kolom penerima menampilkan galat; tidak dikirim' };
    if (!toChip) return { outcome: 'error', detail: 'penerima tidak terisi di jendela tulis; tidak dikirim' };
    await send.click({ timeout: 10000 });
    // Berhasil bila jendela tulis menutup (tombol Kirim hilang); kalau muncul dialog pembatasan, itu blokir.
    // Terkirim bila kolom isi lenyap atau halaman pindah dari jendela tulis (tombol "Kirim" bisa ada di tampilan lain, jadi bukan itu penandanya).
    // Jendela tulis hilang BELUM berarti terkirim (uji 18 Nov: pesan berakhir di Draf karena browser ditutup terlalu cepat). Bukti = pesan muncul di Item Terkirim.
    await page.waitForTimeout(8000);
    const after = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
    if (LOCK_RE.test(after)) return { outcome: 'block', detail: 'Outlook menampilkan pembatasan setelah kirim' };
    if (process.env.OUTLOOK_DEBUG) await page.screenshot({ path: process.env.OUTLOOK_DEBUG }).catch(() => {});
    await page.goto('https://outlook.live.com/mail/0/sentitems', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    const subj = String(subject).slice(0, 40);
    const inSent = await page.waitForFunction((s) => (document.body?.innerText ?? '').includes(s), subj, { timeout: 45000 }).then(() => true).catch(() => false);
    if (inSent) return { outcome: 'ok', detail: '' };
    return { outcome: 'error', detail: 'pesan tidak terlihat di Item Terkirim (kemungkinan tersimpan di Draf); tidak dihitung terkirim' };
  } catch (e) { return { outcome: 'error', detail: String(e.message).split('\n')[0].slice(0, 200) }; }
  finally { await b?.close?.().catch(() => {}); releaseBrowser('outlook-web', 'outlook-web'); }
}

async function main() {
  const [cmd] = process.argv.slice(2); const out = (o) => process.stdout.write(JSON.stringify(o, null, 1) + '\n');
  if (cmd === 'status') return out({ profil: hasProfile() });
  if (cmd === 'login') {
    await closeExisting(); process.env.AAO_SHOW_BROWSER = '1';
    console.error('Jendela Outlook dibuka DI LAYAR. Login sendiri dengan akun pengirim (password diketik Anda), tunggu inbox terbuka, lalu tutup jendela Chrome ini.');
    const b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: false });
    await b.page.goto('https://outlook.live.com/mail/', { waitUntil: 'domcontentloaded' }).catch(() => {}); await b.page.bringToFront().catch(() => {});
    await new Promise((r) => b.browser.on('disconnected', r)); return out({ ok: true, catatan: 'sesi tersimpan di profil outlook-mail' });
  }
  out({ galat: 'pakai: login | status' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { console.log(JSON.stringify({ galat: String(e.message).split('\n')[0] })); process.exit(1); });
