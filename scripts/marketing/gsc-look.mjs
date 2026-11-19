#!/usr/bin/env node
// gsc-look.mjs — alat diagnosis BACA-SAJA: buka satu halaman Search Console di browser Mega, simpan teks dan tangkapan layar.
//   node scripts/marketing/gsc-look.mjs <url> [nama]   -> workspace/marketing/seo/look/<nama>.txt dan .png
import '../playwright-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { openChromeProfile, profileDirFor, portFor } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from '../autopost/browser-lock.mjs';
const OUT = path.resolve(import.meta.dirname, '../../workspace/marketing/seo/look'); fs.mkdirSync(OUT, { recursive: true });
const [url, name = 'look'] = process.argv.slice(2);
if (!/^https:\/\/search\.google\.com\/search-console\//.test(url ?? '')) { console.log('hanya halaman Search Console'); process.exit(1); }
if (!acquireBrowser('gsc-look')) { console.log('browser dipakai proses lain'); process.exit(1); }
let b; try {
  b = await openChromeProfile({ dir: profileDirFor('tiktok', 'megaclass'), port: portFor('tiktok', 'megaclass'), url: 'about:blank', headless: false, offscreen: false });
  await b.page.setViewportSize({ width: 1400, height: 1000 }).catch(() => {});
  await b.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await b.page.waitForTimeout(9000);
  const text = await b.page.evaluate(() => document.body?.innerText ?? '');
  fs.writeFileSync(path.join(OUT, name + '.txt'), `URL: ${b.page.url()}\n\n${text}`); await b.page.screenshot({ path: path.join(OUT, name + '.png') });
  console.log('URL:', b.page.url().slice(0, 140)); console.log(text.replace(/\n+/g, ' | ').slice(0, 1800));
} finally { await b?.close?.().catch(() => {}); releaseBrowser('gsc-look'); }
