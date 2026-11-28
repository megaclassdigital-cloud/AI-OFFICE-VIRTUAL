// Dipakai: node scripts/engagement/social-stats.mjs [filter, mis. edukasiai | tiktok]
// Baca-saja: angka performa nyata semua akun (TikTok Studio, Instagram, Threads). Tidak memposting/mengklik aksi apa pun.
// CAPTCHA diselesaikan OWNER: skrip menunggu lalu lanjut. Hasil: workspace/agent/engagement/social-stats.json (terbaru) + social-stats.jsonl (riwayat)
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openSocialChrome } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';
import { parseTikTokContent } from '../autonomy-core.mjs';

process.chdir(path.resolve(import.meta.dirname, '../..'));
const OUT = 'workspace/agent/engagement/social-stats.json';
fs.mkdirSync('workspace/agent/engagement', { recursive: true });
const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const save = () => fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
const only = process.argv[2];

const hasCaptcha = (p) => p.evaluate(() => /drag the slider|geser .{0,30}(puzzle|teka)|verify to continue|verifikasi untuk melanjutkan|select 2 objects/i.test(document.body?.innerText ?? '') || [...document.querySelectorAll('#captcha-verify-container-main-page, .captcha-verify-container, [class*="captcha_verify"]')].some((e) => e.getBoundingClientRect().width > 40)).catch(() => false);
async function open(page, url, label, wait = 8000) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => console.log(`galat ${label}: ${e.message.split('\n')[0]}`));
  await page.waitForTimeout(wait);
  if (await hasCaptcha(page)) {
    await page.bringToFront().catch(() => {}); console.log(`CAPTCHA di ${label}: selesaikan di jendela Chrome (maks 10 menit).`);
    const until = Date.now() + 10 * 60000;
    while (Date.now() < until && (await hasCaptcha(page))) await page.waitForTimeout(3000);
    console.log(`${label}: ${(await hasCaptcha(page)) ? 'CAPTCHA belum selesai' : 'lanjut'}`); await page.waitForTimeout(5000);
  }
  if (/login|\/challenge/.test(page.url())) throw new Error(`${label} meminta login`);
}
const body = (p) => p.evaluate(() => document.body.innerText);

async function tiktok(page) {
  await open(page, 'https://www.tiktok.com/tiktokstudio/content', 'TikTok Studio', 12000);
  // Gulir daftar agar posting lama ikut termuat.
  const seen = new Map(); // daftar tervirtualisasi: kumpulkan di tiap langkah gulir
  for (let i = 0; i < 14; i++) { for (const p of parseTikTokContent(await body(page))) seen.set(`${p.dateText}|${p.title.slice(-60)}`, p); await page.mouse.move(700, 500); await page.mouse.wheel(0, 700); await page.waitForTimeout(1300); }
  const posts = [...seen.values()];
  await open(page, 'https://www.tiktok.com/tiktokstudio', 'TikTok beranda Studio', 9000);
  const home = (await body(page)).replace(/\n+/g, ' / ').slice(0, 700);
  return { posts, home };
}

// Alamat akun ditulis tetap: menebak tautan "Profil" di beranda pernah membuka akun orang lain (28 Nov 2026).
const IG_HANDLE = { edukasiai: 'edukasiai.co.id', megaclass: 'megaclassdigital' };
async function instagram(page, brand, maxPosts = 12) {
  const profile = `/${IG_HANDLE[brand]}/`;
  await open(page, `https://www.instagram.com${profile}`, 'IG profil');
  await page.waitForSelector('a[href*="/p/"],a[href*="/reel/"]', { timeout: 20000 }).catch(() => {});
  const header = (await page.evaluate(() => document.querySelector('header')?.innerText ?? '')).replace(/\n+/g, ' / ').slice(0, 300);
  const links = (await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/p/"],a[href*="/reel/"]')].map((a) => a.getAttribute('href')))])).slice(0, maxPosts);
  if (!links.length) throw new Error('IG: daftar posting tidak termuat; data lama dipertahankan');
  await open(page, `https://www.instagram.com${profile}reels/`, 'IG reels');
  const reels = await page.evaluate(() => [...document.querySelectorAll('a[href*="/reel/"]')].map((a) => ({ href: a.getAttribute('href'), views: a.innerText.replace(/\s+/g, ' ').trim() })));
  const posts = [];
  for (const l of links) {
    await open(page, `https://www.instagram.com${l}`, 'IG posting', 3500);
    const text = (await body(page)).split('More posts from')[0];
    const og = await page.evaluate(() => document.querySelector('meta[property="og:description"], meta[name="description"]')?.content ?? '');
    posts.push({ href: l, og: og.slice(0, 220), tail: text.replace(/\n+/g, ' / ').slice(-260) });
  }
  return { profile, header, reels, posts };
}

async function threads(page) {
  await open(page, 'https://www.threads.com/', 'Threads');
  const profile = await page.evaluate(() => [...document.querySelectorAll('a[href^="/@"]')].find((a) => a.querySelector('svg[aria-label="Profile" i], svg[aria-label="Profil" i]'))?.getAttribute('href') ?? '/@megaclassdigital');
  await open(page, `https://www.threads.com${profile}`, 'Threads profil');
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 2500); await page.waitForTimeout(1500); }
  return { profile, text: (await body(page)).replace(/\n+/g, ' / ').slice(0, 3500) };
}

const JOBS = [['edukasiai', 'tiktok', tiktok], ['edukasiai', 'instagram', instagram], ['megaclass', 'tiktok', tiktok], ['megaclass', 'instagram', instagram], ['megaclass', 'threads', threads]];
for (const [brand, platform, fn] of JOBS) {
  const key = `${brand}:${platform}`; if (only && !key.includes(only)) continue;
  const until = Date.now() + 8 * 60000; let locked = false;
  while (!(locked = acquireBrowser('social-stats')) && Date.now() < until) await new Promise((r) => setTimeout(r, 15000));
  if (!locked) { console.log(`${key}: browser dipakai proses lain, dilewati`); continue; }
  let b;
  try {
    b = await openSocialChrome(platform, { brand, headless: false });
    const data = await fn(b.page, brand);
    if (data.posts && !data.posts.length) throw new Error('hasil kosong; data lama dipertahankan');
    out[key] = { at: new Date().toISOString(), ...data }; save();
    fs.appendFileSync(OUT.replace(/json$/, 'jsonl'), `${JSON.stringify({ key, ...out[key] })}
`);
    const r = out[key];
    console.log(`${key}: ok ${r.error ?? ''} posts=${r.posts?.length ?? '-'} reels=${r.reels?.length ?? '-'}`);
  } catch (e) { console.log(`${key}: ${e.message.split('\n')[0]}`); }
  finally { await b?.close?.().catch(() => {}); releaseBrowser('social-stats'); }
}
console.log('SELESAI');
