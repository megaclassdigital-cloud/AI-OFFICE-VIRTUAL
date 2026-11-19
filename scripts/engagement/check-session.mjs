#!/usr/bin/env node
// Diagnosis: apakah sesi TikTok/Instagram di profil sosial merek tertentu masih login (hanya membaca cookie).
import '../playwright-env.mjs';
import { openSocialChrome, sessionState } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';
const brand = process.argv[2] || 'edukasiai';
if (!acquireBrowser('session-check')) { console.log('browser dipakai'); process.exit(1); }
for (const platform of ['tiktok', 'instagram']) {
  let s;
  try { s = await openSocialChrome(platform, { headless: false, offscreen: true, brand, url: 'about:blank' }); const st = sessionState(platform, await s.ctx.cookies()); console.log(brand, platform, JSON.stringify(st)); }
  catch (e) { console.log(brand, platform, 'galat', e.message.split('\n')[0]); }
  finally { await s?.close?.().catch(() => {}); }
}
releaseBrowser('session-check');
