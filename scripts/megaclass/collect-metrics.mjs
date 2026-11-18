#!/usr/bin/env node
// collect-metrics.mjs — kolektor metrik Mega Class (BACA-SAJA): TikTok Studio > Content (views/like/komentar per posting) dan halaman post Instagram.
// Memakai Chrome otomatis profil megaclass + kunci browser bersama (tidak jalan saat posting). Angka tak terbaca = null; tidak pernah ditebak.
// Pemetaan ke MC-n lewat caption konten yang SUDAH diposting (posted.jsonl). Pemakaian: node scripts/megaclass/collect-metrics.mjs [--platform tiktok|instagram|all]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSocialChrome, sessionState } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser, browserHolder } from '../autopost/browser-lock.mjs';
import { parseTikTokContent } from '../autonomy-core.mjs';
import { parseInstagramPost, normCaption, matchContent } from '../engagement/comments-core.mjs';
import { contentIndex, readPosted, recordMetrics, tiktokToRows, parseIgMetrics } from './metrics.mjs';

const log = (m) => { if (!process.env.VITEST) console.log(`${new Date().toISOString()} ${m}`); };
const TT_URL = 'https://www.tiktok.com/tiktokstudio/content';

export async function collectTikTok(page) {
  if (!/tiktokstudio\/content/.test(page.url())) await page.goto(TT_URL, { waitUntil: 'domcontentloaded' });
  let text = ''; const t0 = Date.now();
  while (Date.now() - t0 < 60000) { text = await page.evaluate(() => document.body.innerText).catch(() => ''); if (/Views/.test(text) && /Posts\s+\d+/.test(text)) break; await page.waitForTimeout(2000); }
  const posts = parseTikTokContent(text);
  if (!posts.length) return { ok: false, reason: 'tidak ada posting TikTok terbaca (belum ada posting atau antarmuka berubah)' };
  const { rows, unmatched } = tiktokToRows(posts, contentIndex());
  for (const r of rows) recordMetrics(r);
  return { ok: true, recorded: rows.length, unmatched: unmatched.length };
}

export async function collectInstagram(page, maxPosts = 8) {
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
  const profile = await page.evaluate(() => { const a = [...document.querySelectorAll('a[role=link]')].find((x) => /^\s*Profile\s*$/i.test(x.innerText)); return a ? a.getAttribute('href') : null; });
  if (!profile) return { ok: false, reason: 'tautan Profile tidak ditemukan di Instagram (belum masuk atau antarmuka berubah)' };
  await page.goto(`https://www.instagram.com${profile}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
  const links = (await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/p/"],a[href*="/reel/"]')].map((a) => a.getAttribute('href')))])).slice(0, maxPosts);
  if (!links.length) return { ok: false, reason: 'belum ada posting di profil Instagram' };
  const idx = contentIndex(); let recorded = 0; let unmatched = 0;
  for (const l of links) {
    await page.goto(`https://www.instagram.com${l}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3500);
    const text = await page.evaluate(() => document.body.innerText.split('More posts from')[0]).catch(() => '');
    const p = parseInstagramPost(text); const content = matchContent(p.caption, idx);
    if (!content) { unmatched++; continue; }
    const m = parseIgMetrics(text, p.unparsed ? null : p.comments.length);
    recordMetrics({ content, platform: 'instagram', source: 'collector', metrics: { views: m.views, likes: m.likes, comments: m.comments, shares: null, saves: null } }); recorded++;
  }
  return { ok: true, recorded, unmatched };
}

export async function collectMetrics({ platforms = ['tiktok', 'instagram'] } = {}) {
  if (!readPosted().length) return { ok: true, skipped: 'belum ada konten yang diposting' };
  if (!acquireBrowser('megaclass-metrics', Date.now(), 'engage')) return { ok: false, reason: `browser pembaca dipakai ${browserHolder(Date.now(), 'engage')}` };
  const out = {};
  try {
    for (const platform of platforms) {
      let s = null;
      try {
        s = await openSocialChrome(platform, { headless: false, offscreen: true, brand: 'megaclass-engage' });
        const st = sessionState(platform, await s.ctx.cookies()); if (!st.loggedIn) { out[platform] = { ok: false, reason: `sesi tidak masuk (${st.reason})` }; continue; }
        out[platform] = platform === 'tiktok' ? await collectTikTok(s.page) : await collectInstagram(s.page);
      } catch (e) { out[platform] = { ok: false, reason: String(e.message ?? e).split('\n')[0].slice(0, 200) }; }
      finally { try { await s?.close(); } catch { /* sudah tertutup */ } }
    }
  } finally { releaseBrowser('megaclass-metrics', 'engage'); }
  return { ok: Object.values(out).every((x) => x.ok), platforms: out };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const p = a.includes('--platform') ? a[a.indexOf('--platform') + 1] : 'all';
  const r = await collectMetrics({ platforms: p === 'all' ? ['tiktok', 'instagram'] : [p] }); console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
}
