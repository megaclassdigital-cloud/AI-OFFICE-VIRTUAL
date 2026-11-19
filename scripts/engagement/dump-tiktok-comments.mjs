#!/usr/bin/env node
// Diagnosis: simpan teks mentah halaman komentar TikTok Studio (hanya membaca) ke workspace/diag/tiktok-comments.txt.
import '../playwright-env.mjs';
import fs from 'node:fs';
import { openSocialChrome } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';
if (!acquireBrowser('comments-dump')) { console.log('browser dipakai'); process.exit(1); }
let s;
try {
  s = await openSocialChrome('tiktok', { headless: false, offscreen: true, brand: 'edukasiai', url: 'https://www.tiktok.com/tiktokstudio/comment' });
  const page = s.page ?? s.ctx.pages()[0];
  const t0 = Date.now(); let text = '';
  while (Date.now() - t0 < 60000) { text = await page.evaluate(() => document.body.innerText).catch(() => ''); if (/All comments/.test(text) && (/^Reply$/m.test(text) || Date.now() - t0 > 50000)) break; await page.waitForTimeout(1500); }
  fs.mkdirSync('workspace/diag', { recursive: true }); fs.writeFileSync('workspace/diag/tiktok-comments.txt', text);
  console.log('panjang', text.length);
} catch (e) { console.log('galat', e.message.split('\n')[0]); } finally { await s?.close?.().catch(() => {}); releaseBrowser('comments-dump'); }
