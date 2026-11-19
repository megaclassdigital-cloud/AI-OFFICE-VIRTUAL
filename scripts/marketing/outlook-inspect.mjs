#!/usr/bin/env node
// Diagnosis: buka profil Outlook, baca akun yang login dan daftar Item Terkirim/Draf (hanya membaca).
import '../playwright-env.mjs';
import { openChromeProfile } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';
import { PROFILE } from './outlook-web.mjs';

if (acquireBrowser('outlook-inspect', Date.now(), 'outlook-web') === false) { console.log('browser sibuk'); process.exit(1); }
let b;
try {
  b = await openChromeProfile({ dir: PROFILE.dir, port: PROFILE.port, url: 'about:blank', headless: false, offscreen: true });
  const { page } = b;
  for (const f of ['sentitems', 'drafts']) {
    await page.goto(`https://outlook.live.com/mail/0/${f}`, { waitUntil: 'commit', timeout: 120000 });
    await page.locator('[role="listbox"] [role="option"], div[role="listbox"] > div, [data-convid]').first().waitFor({ state: 'visible', timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const rows = await page.evaluate(() => [...document.querySelectorAll('[role="option"], [data-convid]')].map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 15));
    console.log(`=== ${f} === url=${page.url()} baris=${rows.length}`);
    rows.forEach((r) => console.log('-', r.slice(0, 200)));
    if (f === 'sentitems') await page.screenshot({ path: 'workspace/outlook-sent.png' }).catch(() => {});
  }
} catch (e) { console.log('galat:', e.message.split('\n')[0]); }
finally { await b?.close?.().catch(() => {}); releaseBrowser('outlook-inspect', 'outlook-web'); }
