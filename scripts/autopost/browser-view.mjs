#!/usr/bin/env node
// browser-view.mjs — owner menonton browser otomatis yang SEDANG berjalan, lalu menyembunyikannya lagi. Tidak mengklik atau mengetik apa pun.
// Chrome otomatis berjalan di luar layar supaya tidak mengganggu; skrip ini memindahkan jendelanya ke layar lewat CDP lokal (port per merek dan platform).
// Pemakaian:
//   node scripts/autopost/browser-view.mjs --brand megaclass --platform tiktok            tampilkan jendela
//   node scripts/autopost/browser-view.mjs --brand megaclass --platform tiktok --hide     kembalikan ke luar layar
//   node scripts/autopost/browser-view.mjs --brand megaclass --platform tiktok --open     bila tidak ada yang berjalan, buka profil merek di layar
//   node scripts/autopost/browser-view.mjs --all                                            tampilkan semua yang sedang berjalan
// Bila tidak ada Chrome otomatis yang berjalan di port itu, skrip memberi tahu (bukan galat). Untuk menonton SEJAK AWAL, jalankan job dengan AAO_SHOW_BROWSER=1.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { BRANDS, PLATFORMS, portFor, profileDirFor, chromeArgs, findChrome, revealWindow, DEFAULT_BRAND } from './social-login.mjs';
import { browserHolder } from './browser-lock.mjs';

export async function main(argv) {
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const show = !argv.includes('--hide');
  const targets = argv.includes('--all')
    ? Object.keys(BRANDS).flatMap((b) => Object.keys(PLATFORMS).map((p) => [b, p]))
    : [[get('--brand', DEFAULT_BRAND), get('--platform', null)]];
  let any = false;
  for (const [brand, platform] of targets) {
    if (!Object.hasOwn(BRANDS, brand) || !PLATFORMS[platform]) { console.error('Pakai: --brand edukasiai|megaclass --platform instagram|tiktok [--hide] | --all'); return 1; }
    let ok = await revealWindow(portFor(platform, brand), { show });
    if (!ok && show && argv.includes('--open') && !browserHolder()) { // tidak ada yang berjalan: buka profil merek di layar (owner menutup sendiri)
      const chrome = findChrome(); const dir = profileDirFor(platform, brand); mkdirSync(dir, { recursive: true });
      spawn(chrome, chromeArgs({ dir, port: portFor(platform, brand), url: PLATFORMS[platform].homeUrl, headless: false }), { stdio: 'ignore', detached: true }).unref();
      console.log(`${brand}/${platform}: jendela dibuka di layar (tutup sendiri setelah selesai; jangan dibiarkan terbuka saat job otomatis berjalan)`); any = true; continue;
    }
    if (ok) any = true;
    console.log(`${brand}/${platform}: ${ok ? (show ? 'jendela ditampilkan di layar' : 'jendela disembunyikan') : 'tidak ada Chrome otomatis yang sedang berjalan'}`);
  }
  return any || argv.includes('--all') ? 0 : 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e.message ?? e); process.exit(1); });
}
