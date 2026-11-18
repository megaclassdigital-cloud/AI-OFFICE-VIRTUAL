#!/usr/bin/env node
// collect-comments.mjs — kolektor komentar audiens (ADR-0006 E5.2/E5.3, versi teks). BACA-SAJA: hanya membuka halaman dan membaca innerText;
// tidak ada klik aksi, tidak ada tangkapan layar. Memakai Chrome sosial + kunci browser yang sama dengan Admin Publikasi (tidak jalan saat posting).
// Hasil: baris komentar (nickname, isi, video yang dikomentari, kode EDU bila cocok, jenis) ke workspace/agent/engagement/comments.jsonl
// dan ringkasan per video ke comments-by-video.json. Tanpa LLM.
// Pemakaian: node scripts/engagement/collect-comments.mjs [--platform tiktok|instagram|all] [--dry] [--max-posts 6]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJsonAtomic } from '../safe-json.mjs';
import { openSocialChrome, sessionState } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser, browserHolder } from '../autopost/browser-lock.mjs';
import { ENGAGEMENT_DIR } from './store.mjs';
import { appendComments, readComments } from './comments-store.mjs';
import { buildContentIndex } from './content-index.mjs';
import { MEGACLASS_DIR } from '../megaclass/leads.mjs';
import { contentIndex as megaIndex } from '../megaclass/metrics.mjs';
import { groupByVideo, parseInstagramPost, parseTikTokComments, toCommentRows } from './comments-core.mjs';

export const SUMMARY_FILE = path.join(ENGAGEMENT_DIR, 'comments-by-video.json');
const TT_URL = 'https://www.tiktok.com/tiktokstudio/comment';
const IG_PROFILE = 'https://www.instagram.com/edukasiai.co.id/';
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const countReply = (t) => (String(t).match(/^Reply$/gm) ?? []).length;

async function readTikTok(page) {
  if (!/tiktokstudio\/comment/.test(page.url())) await page.goto(TT_URL, { waitUntil: 'domcontentloaded' });
  let text = ''; const t0 = Date.now();
  while (Date.now() - t0 < 45000) { text = await page.evaluate(() => document.body.innerText).catch(() => ''); if (/All comments/.test(text)) break; await page.waitForTimeout(1500); }
  if (!/All comments/.test(text)) return { ok: false, reason: 'halaman komentar TikTok Studio tidak termuat' };
  // muat komentar yang lebih lama: gulir sampai panjang teks tidak bertambah (maks. 6 kali)
  for (let i = 0, last = text.length; i < 6; i++) {
    await page.mouse.wheel(0, 4000); await page.waitForTimeout(1500);
    text = await page.evaluate(() => document.body.innerText).catch(() => text);
    if (text.length === last) break; last = text.length;
  }
  const { comments, unparsed } = parseTikTokComments(text);
  const replies = countReply(text);
  const mismatch = replies > comments.length + unparsed || unparsed > 0;
  return { ok: true, raw: comments.map((c) => ({ ...c, post: { key: `tt:${c.videoCaption.slice(0, 60).toLowerCase()}`, title: c.videoCaption, url: null } })), mismatch: mismatch ? `terbaca ${comments.length}, tombol Reply ${replies}, tak terurai ${unparsed}` : null };
}

async function readInstagram(page, maxPosts, profileUrl = IG_PROFILE) {
  await page.goto(profileUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const links = (await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/p/"],a[href*="/reel/"]')].map((a) => a.getAttribute('href')))])).slice(0, maxPosts);
  if (!links.length) return { ok: false, reason: 'tidak ada posting terbaca di profil Instagram (belum masuk atau antarmuka berubah)' };
  const raw = []; const notes = []; let visited = 0;
  for (const l of links) {
    await page.goto(`https://www.instagram.com${l}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3500);
    const text = await page.evaluate(() => document.body.innerText.split('More posts from')[0]).catch(() => '');
    const p = parseInstagramPost(text); visited++;
    const hints = Number(/View all (\d+) comments/i.exec(text)?.[1] ?? 0);
    if ((hints > 0 || countReply(text) > 0) && p.comments.length === 0) notes.push(`${l}: halaman tampak berkomentar tetapi tidak terurai`);
    const post = { key: l.replace(/^\/[^/]+\//, '').replace(/\/$/, '') || l, title: p.caption, url: `https://www.instagram.com${l}` };
    for (const c of p.comments) raw.push({ ...c, post });
  }
  return { ok: true, raw, visited, mismatch: notes.length ? notes.join('; ') : null };
}

/** Jalankan kolektor. platforms: ['tiktok','instagram']. dry=true: tidak menulis berkas. */
export async function collectComments({ platforms = ['tiktok', 'instagram'], dry = false, maxPosts = 6, brand = 'edukasiai' } = {}) {
  const mega = brand === 'megaclass'; const store = mega ? { file: path.join(MEGACLASS_DIR, 'comments.jsonl') } : {}; const summaryFile = mega ? path.join(MEGACLASS_DIR, 'comments-by-video.json') : SUMMARY_FILE;
  // Browser KHUSUS pembaca (profil <merek>-engage, kunci 'engage'): tidak bersaing dengan browser posting.
  if (!acquireBrowser(`comments-${brand}`, Date.now(), 'engage')) { log(`browser pembaca dipakai ${browserHolder(Date.now(), 'engage')}; pengumpulan komentar ditunda`); return { ok: false, reason: 'browser-dipakai' }; }
  const result = { ok: true, platforms: {} }; const index = mega ? megaIndex() : buildContentIndex(); const nowMs = Date.now();
  try {
    for (const platform of platforms) {
      let s = null;
      try {
        s = await openSocialChrome(platform, { headless: false, offscreen: true, brand: mega ? 'megaclass-engage' : brand, url: platform === 'tiktok' ? TT_URL : (mega ? 'https://www.instagram.com/' : IG_PROFILE) });
        const st = sessionState(platform, await s.ctx.cookies());
        if (!st.loggedIn) { result.platforms[platform] = { status: 'perlu_manual', reason: `sesi tidak masuk (${st.reason})` }; continue; }
        let igProfile = IG_PROFILE;
        if (mega && platform === 'instagram') { await s.page.waitForTimeout(4000); const href = await s.page.evaluate(() => (document.querySelector('a[href^="/"] img[alt*="profile picture" i]')?.closest('a') ?? [...document.querySelectorAll('a[role="link"]')].find((a) => /^Profile$/i.test(a.innerText.trim())))?.getAttribute('href') ?? null).catch(() => null); if (!href || href === '/') { result.platforms[platform] = { status: 'perlu_manual', reason: 'profil Instagram Mega tidak terbaca dari beranda' }; continue; } igProfile = `https://www.instagram.com${href}`; }
        const r = platform === 'tiktok' ? await readTikTok(s.page) : await readInstagram(s.page, maxPosts, igProfile);
        if (!r.ok) { result.platforms[platform] = { status: 'perlu_manual', reason: r.reason }; continue; }
        const rows = toCommentRows({ platform, raw: r.raw, index, nowMs, ...(mega ? { ownNicks: [], ownRe: /mega.?class/i } : {}) });
        const w = dry ? { written: rows, skipped: 0 } : appendComments(rows, store);
        result.platforms[platform] = { status: r.mismatch ? 'perlu_manual' : 'ok', note: r.mismatch ?? undefined, read: rows.length, new: w.written.length, skipped: w.skipped, newRows: w.written };
      } catch (e) { result.platforms[platform] = { status: 'perlu_manual', reason: String(e.message).split('\n')[0].slice(0, 200) }; }
      finally { try { await s?.close(); } catch { /* sudah tertutup */ } }
    }
  } finally { releaseBrowser(`comments-${brand}`, 'engage'); }
  if (!dry) writeJsonAtomic(summaryFile, { at: nowMs, videos: groupByVideo(readComments(store.file)) });
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const p = val('--platform') ?? 'all';
  const r = await collectComments({ platforms: p === 'all' ? ['tiktok', 'instagram'] : [p], dry: a.includes('--dry'), maxPosts: Number(val('--max-posts') ?? 6), brand: val('--brand') ?? 'edukasiai' });
  for (const [k, v] of Object.entries(r.platforms ?? {})) {
    log(`${k}: ${v.status}${v.reason ? ' — ' + v.reason : ''}${v.note ? ' — ' + v.note : ''}${v.read != null ? ` · terbaca ${v.read}, baru ${v.new}, sudah ada ${v.skipped}` : ''}`);
    for (const c of v.newRows ?? []) log(`   [${c.kind}${c.needsOwner ? '*' : ''}] ${c.nickname}: ${c.text.slice(0, 80)}  ⇒ ${c.content ?? 'video di luar sistem'} · "${c.post.title.slice(0, 40)}"`);
  }
  if (!r.ok) process.exitCode = 2;
}
