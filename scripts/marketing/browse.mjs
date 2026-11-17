#!/usr/bin/env node
// browse.mjs — alat BROWSER untuk agen Marketing (prospek): buka Chrome sungguhan (profil sendiri, CDP, cara yang sama dengan publisher), cari, dan baca halaman.
// BACA-SAJA: hanya navigasi dan membaca; tidak mengetik, tidak mengklik tombol, tidak mengirim pesan/permintaan koneksi. CAPTCHA tidak dilewati (dilaporkan sebagai diblokir).
// Dijalankan agen lewat shell:
//   node scripts/marketing/browse.mjs search "<kueri>"        -> JSON {results:[{judul,url,cuplikan}]}
//   node scripts/marketing/browse.mjs open <url>              -> JSON {url,judul,teks,email[],telepon[],whatsapp[],sosial[]} (+ tangkapan layar)
//   node scripts/marketing/browse.mjs login <situs>           -> HANYA owner: buka jendela login (linkedin|google|instagram), login manual, tutup jendela bila selesai
//   node scripts/marketing/browse.mjs status                  -> sisa jatah harian dan status login
// Jatah harian (kode, bukan agen): linkedin 30 halaman, pencarian 60, halaman lain 200; jeda acak antar panggilan.
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openChromeProfile, SOCIAL_PROFILE_ROOT } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/browse'); const USAGE = path.join(DIR, 'usage.json');
const PROFILE = { dir: path.join(SOCIAL_PROFILE_ROOT, 'marketing-browse'), port: 9360 };
const BLOCK_RE = /unusual traffic|lalu lintas yang tidak biasa|not a robot|bukan robot|recaptcha|\/sorry\/|captcha|verifikasi bahwa anda manusia/i;
export const QUOTA = Object.freeze({ linkedin: 30, search: 60, other: 200 });
const LOGIN = { linkedin: { url: 'https://www.linkedin.com/login', cookie: 'li_at', domain: /linkedin\.com$/i }, google: { url: 'https://accounts.google.com/', cookie: 'SID', domain: /google\.com$/i }, instagram: { url: 'https://www.instagram.com/accounts/login/', cookie: 'sessionid', domain: /instagram\.com$/i } };

export const quotaKey = (url, isSearch = false) => (isSearch ? 'search' : /(^|\.)linkedin\.com$/i.test(new URL(url).hostname) ? 'linkedin' : 'other');
export function useQuota(usage, key, day) { const u = usage.day === day ? usage : { day }; u[key] = (u[key] ?? 0) + 1; return { usage: u, ok: u[key] <= QUOTA[key], used: u[key], limit: QUOTA[key] }; }
const rd = () => { try { return JSON.parse(fs.readFileSync(USAGE, 'utf8')); } catch { return {}; } };
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

export function extractContacts(text, hrefs = []) {
  const uniq = (a) => [...new Set(a)];
  const email = uniq(text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).filter((e) => !/\.(png|jpg|jpeg|webp|svg)$/i.test(e)).slice(0, 8);
  const telepon = uniq((text.match(/(?:\+62|62|0)8\d[\d\s.-]{7,12}\d/g) ?? []).map((t) => t.replace(/[\s.-]/g, ''))).slice(0, 8);
  const whatsapp = uniq(hrefs.filter((h) => /wa\.me\/|api\.whatsapp\.com\/send|wa\.link\//i.test(h)).map((h) => (h.match(/phone=(\d{8,15})/i) ?? h.match(/wa\.me\/(\d{8,15})/i) ?? [null, h.split('?')[0]])[1])).slice(0, 8);
  const sosial = uniq(hrefs.filter((h) => /instagram\.com\/|facebook\.com\/|tiktok\.com\/@|linkedin\.com\/(company|in)\//i.test(h))).slice(0, 8);
  return { email, telepon, whatsapp, sosial };
}

const out = (o) => { process.stdout.write(JSON.stringify(o, null, 1) + '\n'); };
const jitter = (a, b) => new Promise((r) => setTimeout(r, a + Math.random() * (b - a)));

async function withBrowser(headless, fn) {
  const lock = acquireBrowser('marketing-browse', Date.now(), 'marketing-browse'); if (lock === false) throw new Error('browser Marketing sedang dipakai proses lain; coba lagi nanti');
  let b; try { b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: !headless === false ? true : false }); return await fn(b); } finally { await b?.close?.().catch(() => {}); releaseBrowser('marketing-browse', 'marketing-browse'); }
}

/** Tutup Chrome profil marketing-browse yang sedang hidup (lewat CDP, hanya port profil ini). */
async function closeExisting() {
  try {
    const v = await fetch(`http://127.0.0.1:${PROFILE.port}/json/version`, { signal: AbortSignal.timeout(2500) }).then((r) => r.json());
    if (!v?.webSocketDebuggerUrl) return;
    const { chromium } = await import('playwright');
    const b = await chromium.connectOverCDP(`http://127.0.0.1:${PROFILE.port}`);
    await (await b.newBrowserCDPSession()).send('Browser.close').catch(() => {});
    await new Promise((r) => setTimeout(r, 2500));
  } catch { /* tidak ada instans lama */ }
}

async function main() {
  const [cmd, arg] = process.argv.slice(2); fs.mkdirSync(DIR, { recursive: true });
  if (cmd === 'status') { const u = rd(); return out({ hari: today(), pemakaian: u.day === today() ? u : {}, jatah: QUOTA, loginTersimpan: fs.existsSync(PROFILE.dir) }); }
  if (cmd === 'login') {
    const L = LOGIN[arg]; if (!L) return out({ galat: 'situs: linkedin|google|instagram' });
    // Jendela login HARUS terlihat di layar: tutup dulu Chrome profil ini yang mungkin masih hidup di luar layar (openChromeProfile akan menempel ke instans lama), lalu paksa tampil.
    await closeExisting(); process.env.AAO_SHOW_BROWSER = '1';
    console.error('Jendela login dibuka di layar. Login MANUAL, lalu tutup jendela Chrome ini.');
    return withBrowser(false, async (b) => { await b.page.bringToFront().catch(() => {}); await b.page.goto(L.url); await new Promise((r) => b.browser.on('disconnected', r)); out({ ok: true, catatan: 'sesi tersimpan di profil marketing-browse' }); });
  }
  if (cmd !== 'search' && cmd !== 'open') return out({ galat: 'pakai: search "<kueri>" | open <url> | status | login <situs>' });
  if (!arg) return out({ galat: 'argumen kosong' });
  const isSearch = cmd === 'search'; const url = isSearch ? `https://www.google.com/search?q=${encodeURIComponent(arg)}&hl=id&num=10` : arg;
  if (!isSearch && !/^https?:\/\//i.test(url)) return out({ galat: 'url wajib http(s)' });
  const q = useQuota(rd(), quotaKey(isSearch ? 'https://google.com' : url, isSearch), today()); fs.writeFileSync(USAGE, JSON.stringify(q.usage));
  if (!q.ok) { out({ galat: `jatah harian habis (${q.used - 1}/${q.limit}) untuk ${quotaKey(isSearch ? 'https://google.com' : url, isSearch)}` }); process.exit(3); }
  await jitter(2500, 6500);
  return withBrowser(true, async ({ page }) => {
    if (isSearch) {
      // Rantai mesin: google -> bing -> duckduckgo (seperti capture-asset). CAPTCHA tidak dilewati; mesin berikutnya dicoba.
      const ENGINES = [
        { n: 'google', u: url, sel: () => [...document.querySelectorAll('a h3')].slice(0, 10).map((h) => ({ judul: h.innerText, url: h.closest('a')?.href ?? '', cuplikan: (h.closest('div[data-hveid], div.g')?.parentElement?.innerText ?? '').replace(h.innerText, '').trim().slice(0, 220) })) },
        { n: 'bing', u: `https://www.bing.com/search?q=${encodeURIComponent(arg)}&setlang=id`, sel: () => [...document.querySelectorAll('li.b_algo')].slice(0, 10).map((li) => ({ judul: li.querySelector('h2')?.innerText ?? '', url: li.querySelector('h2 a')?.href ?? '', cuplikan: (li.querySelector('.b_caption p, p')?.innerText ?? '').slice(0, 220) })) },
        { n: 'duckduckgo', u: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(arg)}`, sel: () => [...document.querySelectorAll('.result')].slice(0, 10).map((r) => ({ judul: r.querySelector('.result__a')?.innerText ?? '', url: r.querySelector('.result__a')?.href ?? '', cuplikan: (r.querySelector('.result__snippet')?.innerText ?? '').slice(0, 220) })) },
      ];
      const gagal = [];
      for (const e of ENGINES) {
        try {
          await page.goto(e.u, { waitUntil: 'domcontentloaded', timeout: 45000 }); await page.waitForTimeout(2000);
          const t = await page.evaluate(() => document.body?.innerText ?? '');
          if (BLOCK_RE.test(page.url() + ' ' + t.slice(0, 600))) { gagal.push(`${e.n}: diblokir`); continue; }
          const results = (await page.evaluate(e.sel)).filter((r) => r.url && r.judul);
          if (results.length) return out({ kueri: arg, mesin: e.n, results });
          gagal.push(`${e.n}: kosong`);
        } catch (err) { gagal.push(`${e.n}: ${String(err.message).slice(0, 60)}`); }
      }
      out({ galat: 'semua mesin pencari gagal/diblokir (CAPTCHA tidak dilewati)', rincian: gagal }); process.exit(2);
    }
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await page.waitForTimeout(2500);
    const body = await page.evaluate(() => document.body?.innerText ?? '');
    if (BLOCK_RE.test(page.url() + ' ' + body.slice(0, 600))) { out({ galat: 'diblokir (CAPTCHA/lalu lintas tidak biasa); tidak dilewati', url: page.url() }); process.exit(2); }
    if (/linkedin\.com/.test(page.url()) && /\/(login|authwall|checkpoint)/.test(page.url())) { out({ galat: 'LinkedIn meminta login; owner harus menjalankan: node scripts/marketing/browse.mjs login linkedin', url: page.url() }); process.exit(4); }
    const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.href).slice(0, 400));
    const shot = path.join(DIR, `${Date.now()}.png`); await page.screenshot({ path: shot }).catch(() => {});
    out({ url: page.url(), judul: await page.title(), teks: body.replace(/\n{3,}/g, '\n\n').slice(0, 5000), ...extractContacts(body, hrefs), tangkapan: path.relative(ROOT, shot) });
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { out({ galat: String(e.message).split('\n')[0] }); process.exit(1); });
