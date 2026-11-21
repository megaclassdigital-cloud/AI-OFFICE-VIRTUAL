#!/usr/bin/env node
// maps-scrape.mjs — pengumpul database perusahaan INTERNAL dari Google Maps + situs perusahaan (KODE, bukan LLM).
//   node scripts/marketing/maps-scrape.mjs search "<kueri>" [--max 10]   -> ambil tempat dari Maps, perkaya dari situsnya, simpan ke database
//   node scripts/marketing/maps-scrape.mjs export                        -> tulis ulang CSV dari database
//   node scripts/marketing/maps-scrape.mjs status                        -> jumlah data dan jatah hari ini
// Keputusan owner 18 Nov 2026: data hanya untuk database internal (tidak disebarkan), tanpa API berbayar.
// Batas sopan: jatah harian tempat, jeda acak, berhenti total bila terdeteksi captcha/blokir (tidak dilewati). Hanya membaca halaman publik.
// Format: nama (PT/CV + personil), maps_url, website, kontak tertaut (telepon, whatsapp, email, sosial).
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openChromeProfile, SOCIAL_PROFILE_ROOT } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';
import { extractContacts } from './browse.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/database'); const DB = path.join(DIR, 'perusahaan.jsonl'); const CSV = path.join(DIR, 'perusahaan.csv'); const USAGE = path.join(DIR, 'usage.json');
const PROFILE = { dir: path.join(SOCIAL_PROFILE_ROOT, 'marketing-browse'), port: 9360 };
export const DAILY_PLACES = 90;
const BLOCK_RE = /unusual traffic|lalu lintas yang tidak biasa|not a robot|bukan robot|recaptcha|\/sorry\/|captcha/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const jitter = (a, b) => sleep(a + Math.random() * (b - a));
const wibDay = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/** Murni: nomor Indonesia → format 62xxxxxxxxxx; selain itu null. */
export function normPhone(raw) {
  const d = String(raw ?? '').replace(/[^\d+]/g, '').replace(/^\+/, ''); if (!d) return null;
  const n = d.startsWith('62') ? d : d.startsWith('0') ? '62' + d.slice(1) : null;
  return n && /^62\d{8,13}$/.test(n) ? n : null;
}
/** Murni: kunci unik tempat (place id dari URL Maps; cadangan: nama+alamat). */
export function placeKey(mapsUrl, nama = '', alamat = '') {
  const m = String(mapsUrl).match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i) ?? String(mapsUrl).match(/ChIJ[\w-]+/); if (m) return m[1] ?? m[0];
  return (nama + '|' + alamat).toLowerCase().replace(/\s+/g, ' ').trim();
}
/** Murni: badan usaha (PT/CV/UD) dari teks situs. */
export function findEntity(text) {
  const m = String(text).match(/\b(?:PT|CV|UD|PD)\.?\s+[A-Z][\w&'-]*(?:\s+[A-Z][\w&'-]*){0,4}/g) ?? [];
  const bad = /^(?:PT|CV|UD|PD)\.?\s+(?:Google|Facebook|Meta|Tokopedia|Shopee)/i;
  return [...new Set(m.map((x) => x.replace(/\s+/g, ' ').replace(/[.,]+$/, '').trim()).filter((x) => !bad.test(x) && x.length <= 60))].slice(0, 3);
}
/** Murni: nama personil dengan jabatan eksplisit (pemilik/founder/direktur/owner/CEO/manajer) dari teks situs. */
export function findPersonnel(text) {
  const ROLE = '(?:pemilik|founder|co-?founder|direktur(?: utama)?|owner|ceo|manajer|manager|pimpinan|dokter|dr\\.?|drg\\.?|chef)';
  const NAME = "[A-Z][a-zA-Z'-]{1,20}(?:\\s+[A-Z][a-zA-Z'-]{1,20}){0,3}"; // tanpa titik: berhenti di akhir kalimat
  const out = []; const t = String(text).replace(/\s+/g, ' ');
  const R = `(?i:${ROLE})`; // jabatan tak peka huruf besar; nama WAJIB berawalan huruf kapital
  for (const m of t.matchAll(new RegExp(`(${NAME})\\s*[,–-]\\s*(${R})\\b`, 'g'))) out.push({ nama: m[1], jabatan: m[2].toLowerCase() });
  for (const m of t.matchAll(new RegExp(`\\b(${R})(?![a-zA-Z])\\s*[:–-]?\\s*(${NAME})`, 'g'))) out.push({ nama: m[2], jabatan: m[1].toLowerCase() });
  const STOP = /\b(online|ahli|ditangani|langsung|oleh|berpengalaman|konsultasi\w*|kami|kita|tim|klinik|terbaik|layanan|profesional|hubungi|senior|spesialis)\b/i;
  const seen = new Set(); return out.filter((p) => p.nama.length >= 4 && p.nama.includes(' ') && !STOP.test(p.nama) && !new RegExp(ROLE, 'i').test(p.nama) && !/^dokter$/.test(p.jabatan)).filter((p) => !seen.has(p.nama.toLowerCase()) && seen.add(p.nama.toLowerCase())).slice(0, 4);
}
/** Murni: hanya tautan PROFIL sosial (bukan reel/post/CDN/gambar), tanpa parameter, tanpa duplikat. */
export function cleanSocial(list) {
  const ok = (u) => { let x; try { x = new URL(String(u).replace(/&amp;/g, '&')); } catch { return null; }
    if (/cdninstagram|fbcdn|scontent/i.test(x.hostname) || /\.(jpe?g|png|webp|gif|mp4)$/i.test(x.pathname)) return null;
    const seg = x.pathname.split('/').filter(Boolean);
    if (/instagram\.com$/i.test(x.hostname) && seg.length === 1 && !/^(p|reel|reels|explore|stories|accounts)$/i.test(seg[0])) return `https://www.instagram.com/${seg[0]}/`;
    if (/(^|\.)facebook\.com$/i.test(x.hostname) && seg.length === 1 && !/^(sharer|share|tr|plugins|dialog|profile\.php|login|policies)/i.test(seg[0])) return `https://www.facebook.com/${seg[0]}`;
    if (/tiktok\.com$/i.test(x.hostname) && /^@/.test(seg[0] ?? '') && seg.length === 1) return `https://www.tiktok.com/${seg[0]}`;
    if (/linkedin\.com$/i.test(x.hostname) && /^(company|in)$/.test(seg[0] ?? '') && seg[1]) return `https://www.linkedin.com/${seg[0]}/${seg[1]}`;
    return null; };
  return [...new Set(list.map(ok).filter(Boolean))].slice(0, 5);
}
export const cleanMapsUrl = (u) => String(u).replace(/&amp;/g, '&').split('?')[0];
export const cleanName = (n) => String(n ?? '').split(/\s[|–—]\s|\s-\s(?=[A-Z])/)[0].trim();
const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
export function toCsv(rows) {
  const head = ['nama', 'badan_usaha', 'personil', 'kategori', 'kota', 'alamat', 'maps_url', 'website', 'telepon', 'whatsapp', 'email', 'sosial', 'diambil'];
  return [head.join(','), ...rows.map((r) => [r.nama, (r.badanUsaha ?? []).join('; '), (r.personil ?? []).map((p) => `${p.nama} (${p.jabatan})`).join('; '), r.kategori, r.kota, r.alamat, r.mapsUrl, r.website, (r.kontak?.telepon ?? []).join('; '), (r.kontak?.whatsapp ?? []).join('; '), (r.kontak?.email ?? []).join('; '), (r.kontak?.sosial ?? []).join('; '), r.diambil].map(q).join(','))].join('\n') + '\n';
}

const readDb = () => { try { return fs.readFileSync(DB, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const readUsage = () => { try { const u = JSON.parse(fs.readFileSync(USAGE, 'utf8')); return u.day === wibDay() ? u : { day: wibDay(), places: 0 }; } catch { return { day: wibDay(), places: 0 }; } };
const out = (o) => process.stdout.write(JSON.stringify(o, null, 1) + '\n');

async function fetchText(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MegaClassBot/1.0)' }, redirect: 'follow' }); if (!r.ok) return { text: '', hrefs: [] };
    const html = (await r.text()).slice(0, 600000); const hrefs = [...html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => m[1]);
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    return { text, hrefs };
  } catch { return { text: '', hrefs: [] }; }
}
/** Perkaya dari situs perusahaan: halaman utama + kontak/tentang. Hanya fetch HTTP biasa. */
export async function enrichSite(website) {
  let origin; try { origin = new URL(website).origin; } catch { return null; }
  let text = ''; let hrefs = [];
  for (const p of ['', '/kontak', '/contact', '/contact-us', '/kontak-kami', '/hubungi-kami', '/hubungi', '/tentang', '/tentang-kami', '/about', '/about-us']) {
    const r = await fetchText(origin + p); text += ' ' + r.text; hrefs.push(...r.hrefs.map((h) => { try { return new URL(h, origin + '/').href; } catch { return ''; } }).filter(Boolean));
    if (p === '' && !r.text) break;
  }
  const c = extractContacts(text, hrefs);
  return { kontak: { email: c.email, telepon: c.telepon.map(normPhone).filter(Boolean), whatsapp: c.whatsapp.map(normPhone).filter(Boolean), sosial: cleanSocial(c.sosial) }, badanUsaha: findEntity(text), personil: findPersonnel(text) };
}

async function scrapeSearch(b, query, max, kota, kategori, pasar = 'id') {
  const { page } = b; const usage = readUsage(); const known = new Set(readDb().map((r) => r.key)); const saved = []; let blocked = false;
  await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}?${pasar === 'id' ? 'hl=id&gl=id' : pasar === 'eu' ? 'hl=en&gl=gb' : 'hl=en&gl=us'}`, { waitUntil: 'domcontentloaded', timeout: 45000 }); await page.waitForTimeout(4000);
  const consent = page.getByRole('button', { name: /Tolak semua|Reject all/i }).first(); if (await consent.count().catch(() => 0)) { await consent.click().catch(() => {}); await page.waitForTimeout(2000); }
  if (BLOCK_RE.test(page.url() + ' ' + (await page.title().catch(() => '')))) return { saved, blocked: true, note: 'diblokir/captcha pada pencarian; berhenti' };
  const links = new Set(); const feed = page.locator('div[role="feed"]').first();
  for (let i = 0; i < 12 && links.size < max + 8; i++) {
    for (const h of await page.$$eval('a[href*="/maps/place/"]', (as) => as.map((a) => a.href))) links.add(h.split('?')[0] === h ? h : h);
    if (!(await feed.count())) break; await feed.evaluate((el) => el.scrollBy(0, 1800)).catch(() => {}); await jitter(900, 1700);
    if (await page.getByText(/Anda telah mencapai akhir daftar|You've reached the end of the list/i).count().catch(() => 0)) break;
  }
  for (const href of links) {
    if (saved.length >= max) break; if (usage.places >= DAILY_PLACES) return { saved, blocked: false, note: `jatah harian ${DAILY_PLACES} tempat habis` };
    await jitter(2500, 5000);
    try { await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 40000 }); await page.waitForTimeout(3500); } catch { continue; }
    if (BLOCK_RE.test(page.url())) { blocked = true; break; }
    const d = await page.evaluate(() => {
      const t = (s) => document.querySelector(s)?.innerText?.trim() ?? null; const attr = (s, a) => document.querySelector(s)?.getAttribute(a) ?? null;
      return { nama: t('h1'), kategori: t('button[jsaction*="category"]'), alamat: (attr('button[data-item-id="address"]', 'aria-label') ?? '').replace(/^Alamat:\s*/i, '') || null, telepon: (attr('button[data-item-id^="phone"]', 'aria-label') ?? '').replace(/^Telepon:\s*/i, '') || null, website: attr('a[data-item-id="authority"]', 'href') };
    }).catch(() => null);
    usage.places++; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(USAGE, JSON.stringify(usage));
    if (!d?.nama) continue; const rawUrl = page.url(); const mapsUrl = cleanMapsUrl(rawUrl); const key = placeKey(rawUrl, d.nama, d.alamat); d.nama = cleanName(d.nama); if (known.has(key)) continue; known.add(key);
    const site = d.website ? await enrichSite(d.website) : null; const tel = normPhone(d.telepon);
    const row = { key, nama: d.nama, badanUsaha: site?.badanUsaha ?? [], personil: site?.personil ?? [], kategori: d.kategori ?? kategori, kota, alamat: d.alamat, mapsUrl, website: d.website ?? null,
      kontak: { telepon: [...new Set([tel, ...(site?.kontak.telepon ?? [])].filter(Boolean))], whatsapp: site?.kontak.whatsapp ?? [], email: site?.kontak.email ?? [], sosial: site?.kontak.sosial ?? [] }, sumber: 'maps', pasar, diambil: new Date().toISOString() };
    fs.appendFileSync(DB, JSON.stringify(row) + '\n'); saved.push(row);
  }
  return { saved, blocked, note: blocked ? 'captcha/blokir saat membuka tempat; berhenti' : null };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2); fs.mkdirSync(DIR, { recursive: true });
  if (cmd === 'status') { const u = readUsage(); return out({ total: readDb().length, hari: u.day, tempatHariIni: u.places, jatah: DAILY_PLACES }); }
  if (cmd === 'export') { fs.writeFileSync(CSV, '﻿' + toCsv(readDb())); return out({ csv: path.relative(ROOT, CSV), baris: readDb().length }); }
  if (cmd === 'enrich') { // isi ulang kontak baris yang punya situs tetapi belum beralamat email (jalur HTTP biasa, tanpa browser)
    const rows = readDb(); let filled = 0; for (const r of rows) { if (!r.website || r.kontak?.email?.length || r.enrichedAt) continue; const site = await enrichSite(r.website).catch(() => null); r.enrichedAt = new Date().toISOString(); if (site?.kontak.email.length) { r.kontak.email = site.kontak.email; filled++; } for (const k of ['telepon', 'whatsapp']) r.kontak[k] = [...new Set([...(r.kontak[k] ?? []), ...(site?.kontak[k] ?? [])])]; }
    fs.writeFileSync(DB, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); fs.writeFileSync(CSV, '﻿' + toCsv(rows)); return out({ baris: rows.length, emailBaru: filled }); }
  if (cmd !== 'search' || !rest[0]) return out({ galat: 'pakai: search "<kueri>" [--max N] | export | status' });
  const mi = rest.indexOf('--max'); const max = mi > -1 ? Number(rest[mi + 1]) || 10 : 10; const query = rest[0];
  const pi = rest.indexOf('--pasar'); const pasar = pi > -1 && ['eu', 'us'].includes(rest[pi + 1]) ? rest[pi + 1] : 'id'; // pasar luar negeri: kueri Inggris "<kategori> in <kota>"
  const sep = pasar === 'id' ? /\bdi\s+(.+)$/i : /\bin\s+(.+)$/i; const sepCut = pasar === 'id' ? /\s+di\s+.+$/i : /\s+in\s+.+$/i;
  const kota = (query.match(sep) ?? [])[1] ?? null; const kategori = kota ? query.replace(sepCut, '') : query;
  const lock = acquireBrowser('maps-scrape', Date.now(), 'maps-scrape'); if (lock === false) return out({ galat: 'browser sedang dipakai proses lain; coba lagi nanti' });
  let b; try {
    b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: true });
    const r = await scrapeSearch(b, query, max, kota, kategori, pasar); fs.writeFileSync(CSV, '﻿' + toCsv(readDb()));
    out({ kueri: query, tersimpan: r.saved.length, diblokir: r.blocked, catatan: r.note, contoh: r.saved.slice(0, 3).map((x) => ({ nama: x.nama, badanUsaha: x.badanUsaha, personil: x.personil, mapsUrl: x.mapsUrl, website: x.website, kontak: x.kontak })) });
  } finally { await b?.close?.().catch(() => {}); releaseBrowser('maps-scrape', 'maps-scrape'); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { out({ galat: String(e.message).split('\n')[0] }); process.exit(1); });
