#!/usr/bin/env node
// reply-publish.mjs — mengirim balasan komentar yang SUDAH diputuskan owner di TV (reply-decisions.jsonl). Tanpa LLM.
// Hanya item berstatus siap-kirim/gagal-kirim di antrean yang dikirim; tidak ada jalur lain. Teks yang dikirim = finalText keputusan owner.
// Memakai Chrome sosial + kunci browser yang sama dengan Admin Publikasi. Bila browser dipakai, item tetap siap-kirim dan dicoba lagi pada pemicu berikutnya.
// TikTok: textarea #comment-input (maxlength 150) + tombol ikon button.icon-button di sebelahnya. Instagram belum didukung (format komentar belum terverifikasi).
// Pemakaian: node scripts/engagement/reply-publish.mjs            kirim semua yang siap
//            node scripts/engagement/reply-publish.mjs --rehearse "<nickname>" "<isi komentar>" "<balasan>"   latihan: buka kotak balas dan ketik, TIDAK mengirim
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSocialChrome, sessionState } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser, browserHolder } from '../autopost/browser-lock.mjs';
import { ENGAGEMENT_DIR } from './store.mjs';
import { appendSent, loadQueue, pendingToSend } from './reply-queue.mjs';

const TT_URL = 'https://www.tiktok.com/tiktokstudio/comment';
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Tunggu daftar komentar termuat (nickname target terlihat). */
async function waitForNick(page, nick, ms = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const t = await page.evaluate(() => document.body.innerText).catch(() => '');
    if (t.includes(nick)) return true;
    await page.waitForTimeout(1500);
  }
  return false;
}

/** Tandai baris komentar target (data-aao-target) dan kembalikan teks barisnya; null bila tidak ditemukan/ambigu. */
async function markRow(page, nick, commentText) {
  return page.evaluate(({ nick, key }) => {
    document.querySelectorAll('[data-aao-target]').forEach((e) => e.removeAttribute('data-aao-target'));
    const hits = [];
    for (const nk of document.querySelectorAll('*')) {
      if (nk.children.length || (nk.textContent ?? '').trim() !== nick) continue;
      let row = nk;
      for (let i = 0; i < 8 && row; i++, row = row.parentElement) if (/\bReply\b/.test(row.innerText ?? '') && row.querySelectorAll('*').length > 5) break;
      if (row && (row.innerText ?? '').replace(/\s+/g, ' ').includes(key)) hits.push(row);
    }
    if (hits.length !== 1) return { found: hits.length };
    hits[0].setAttribute('data-aao-target', '1');
    return { found: 1, text: hits[0].innerText };
  }, { nick, key: norm(commentText).slice(0, 40) });
}

const rowSel = '[data-aao-target="1"]';

/** Klik tombol Reply pada baris target, lalu ketik teks. Mengembalikan { ok, reason }. Tidak mengirim. */
async function openAndType(page, text) {
  const pos = await page.evaluate((sel) => {
    const row = document.querySelector(sel); if (!row) return null;
    const b = [...row.querySelectorAll('span')].find((e) => (e.textContent ?? '').trim() === 'Reply'); if (!b) return null;
    b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, rowSel);
  if (!pos) return { ok: false, reason: 'tombol Reply tidak ditemukan' };
  await page.mouse.click(pos.x, pos.y);
  try { await page.waitForSelector('#comment-input', { timeout: 8000 }); } catch { return { ok: false, reason: 'kotak balas tidak muncul' }; }
  await page.click('#comment-input');
  await page.keyboard.type(text, { delay: 25 });
  await page.waitForTimeout(600);
  const typed = await page.$eval('#comment-input', (e) => e.value).catch(() => null);
  if (norm(typed) !== norm(text)) return { ok: false, reason: `teks di kotak tidak sama (${norm(typed).length}/${norm(text).length} karakter)` };
  return { ok: true };
}

async function clickSend(page) {
  const pos = await page.evaluate(() => {
    let n = document.querySelector('#comment-input');
    for (let i = 0; i < 8 && n; i++, n = n.parentElement) { const b = n.querySelector('button.icon-button'); if (b) { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, disabled: b.disabled }; } }
    return null;
  });
  if (!pos) return { ok: false, reason: 'tombol kirim tidak ditemukan' };
  if (pos.disabled) return { ok: false, reason: 'tombol kirim nonaktif' };
  await page.mouse.click(pos.x, pos.y);
  return { ok: true };
}

/** Terverifikasi bila kotak balas tertutup/kosong DAN teks balasan muncul di halaman (di luar kotak ketik). */
async function verifySent(page, text) {
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(1000);
    const st = await page.evaluate((t) => {
      const ta = document.querySelector('#comment-input');
      const body = (document.body.innerText ?? '').replace(/\s+/g, ' ');
      return { boxEmpty: !ta || !ta.value, shown: body.includes(t) };
    }, norm(text));
    if (st.boxEmpty && st.shown) return true;
  }
  return false;
}

export async function publishReplies({ dir = ENGAGEMENT_DIR, sentFile } = {}) {
  const { queue, sent } = loadQueue(dir);
  const todo = pendingToSend({ queue, sent }).filter((q) => q.platform === 'tiktok' && q.finalText);
  if (!todo.length) { log('tidak ada balasan siap kirim'); return { ok: true, sent: 0 }; }
  if (!acquireBrowser('reply')) { log(`Chrome sosial dipakai ${browserHolder()}; pengiriman ditunda (tetap siap-kirim)`); return { ok: false, reason: 'browser-dipakai' }; }
  const out = { ok: true, sent: 0, failed: 0 }; let s = null;
  const rec = (item, status, error) => { appendSent({ commentId: item.commentId, status, ...(error ? { error } : {}), text: item.finalText, at: new Date().toISOString() }, sentFile); };
  try {
    s = await openSocialChrome('tiktok', { headless: false, offscreen: true, url: TT_URL });
    if (!sessionState('tiktok', await s.ctx.cookies()).loggedIn) { for (const it of todo) rec(it, 'gagal', 'sesi TikTok tidak masuk'); out.failed = todo.length; return { ...out, ok: false }; }
    for (const it of todo) {
      try {
        if (!/tiktokstudio\/comment/.test(s.page.url())) await s.page.goto(TT_URL, { waitUntil: 'domcontentloaded' });
        if (!(await waitForNick(s.page, it.nickname))) { rec(it, 'gagal', 'komentar tidak terlihat di halaman'); out.failed++; continue; }
        const row = await markRow(s.page, it.nickname, it.comment);
        if (row.found !== 1) { rec(it, 'gagal', row.found ? 'komentar ambigu (lebih dari satu cocok)' : 'komentar tidak ditemukan'); out.failed++; continue; }
        if (norm(row.text).includes(norm(it.finalText))) { rec(it, 'ok'); out.sent++; log(`${it.commentId}: balasan sudah ada di halaman; ditandai terkirim tanpa mengirim ulang`); continue; }
        const t = await openAndType(s.page, it.finalText);
        if (!t.ok) { rec(it, 'gagal', t.reason); out.failed++; await s.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); continue; }
        const c = await clickSend(s.page);
        if (!c.ok) { rec(it, 'gagal', c.reason); out.failed++; continue; }
        if (await verifySent(s.page, it.finalText)) { rec(it, 'ok'); out.sent++; log(`${it.commentId}: terkirim`); }
        else { rec(it, 'gagal', 'tombol kirim sudah diklik tetapi balasan tidak terverifikasi; periksa TikTok Studio sebelum mencoba lagi'); out.failed++; }
      } catch (e) { rec(it, 'gagal', String(e.message).split('\n')[0].slice(0, 200)); out.failed++; }
    }
  } finally { try { await s?.close(); } catch { /* sudah tertutup */ } releaseBrowser('reply'); }
  return out;
}

/** Latihan: buka kotak balas pada komentar dan ketik teks, tanpa mengirim. Tidak menulis berkas apa pun. */
export async function rehearse({ nickname, comment, reply }) {
  if (!acquireBrowser('reply')) return { ok: false, reason: 'browser-dipakai' };
  let s = null;
  try {
    s = await openSocialChrome('tiktok', { headless: false, offscreen: true, url: TT_URL });
    if (!(await waitForNick(s.page, nickname))) return { ok: false, reason: 'komentar tidak terlihat' };
    const row = await markRow(s.page, nickname, comment);
    if (row.found !== 1) return { ok: false, reason: `baris cocok: ${row.found}` };
    const t = await openAndType(s.page, reply);
    const send = await s.page.evaluate(() => { let n = document.querySelector('#comment-input'); for (let i = 0; i < 8 && n; i++, n = n.parentElement) { const b = n.querySelector('button.icon-button'); if (b) return { found: true, disabled: b.disabled }; } return { found: false }; });
    return { ...t, send, note: 'TIDAK dikirim (latihan)' };
  } finally { try { await s?.close(); } catch { /* sudah tertutup */ } releaseBrowser('reply'); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const i = a.indexOf('--rehearse');
  const r = i >= 0 ? await rehearse({ nickname: a[i + 1], comment: a[i + 2], reply: a[i + 3] }) : await publishReplies();
  console.log(JSON.stringify(r)); process.exit(r.ok === false ? 1 : 0);
}
