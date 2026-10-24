// asset-helper.mjs — saat produksi DITAHAN menunggu gambar asli, buka Chrome pencarian (profil sama dengan publisher/capture-asset) di layar:
// satu tab Google Images per gambar yang belum ketemu + folder inbox yang benar di Explorer. Owner cukup menyimpan gambarnya dengan nama berkas persis
// yang tertera; pengambilan aset berikutnya memakai berkas owner lebih dulu (inboxPath), jadi produksi lanjut otomatis. Tidak ada CAPTCHA yang dilewati.
//   node scripts/asset-helper.mjs --issue EDU-138 [--force]
import './playwright-env.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openSearchChrome } from './autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser } from './autopost/browser-lock.mjs';
import { buildQuery } from './capture-asset.mjs';
import { notifyOwner } from './notify.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const COOLDOWN_MS = 3 * 60 * 60_000;
const MAX_TABS = 4;
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** Murni: tab pencarian yang perlu dibuka untuk gambar yang masih hilang. */
export function helperPlan({ issue, hold, requests, rootDir = root }) {
  const byFile = new Map((requests?.requests ?? requests ?? []).map((r) => [r.file, r]));
  const items = (hold?.missing ?? []).slice(0, MAX_TABS).map((m) => {
    const req = byFile.get(m.file) ?? { file: m.file, kind: 'brand', query: m.file.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') };
    return { file: m.file, query: buildQuery(req), url: 'https://www.google.com/search?tbm=isch&hl=id&q=' + encodeURIComponent(buildQuery(req)) };
  });
  return { items, folder: path.join(rootDir, 'workspace', 'inbox', 'assets', issue) };
}

/** Murni: boleh dibuka lagi? (jeda per konten supaya jendela tidak muncul terus). */
export const helperDue = (state, issue, nowMs, cooldownMs = COOLDOWN_MS) => nowMs - (state?.[issue] ?? 0) >= cooldownMs;

async function moveOnscreen(page) {
  const s = await page.context().newCDPSession(page);
  try { const { windowId } = await s.send('Browser.getWindowForTarget'); await s.send('Browser.setWindowBounds', { windowId, bounds: { left: 60, top: 40, width: 1180, height: 820, windowState: 'normal' } }); } finally { await s.detach().catch(() => {}); }
}

export async function main(argv) {
  const issue = argv.includes('--issue') ? argv[argv.indexOf('--issue') + 1] : null;
  if (!issue || !/^EDU-[0-9]+(?:\/revision-[0-9]+)?$/.test(issue)) { console.error('Pakai: --issue EDU-<n>'); return 1; }
  if (process.env.AAO_ASSET_HELPER === '0') return 0;
  const runDir = path.join(root, 'workspace', 'agent', 'runs', ...issue.split('/'));
  const plan = helperPlan({ issue, hold: readJson(path.join(runDir, 'assets-hold.json')), requests: readJson(path.join(runDir, 'asset-requests.json')) });
  if (!plan.items.length) { console.error('tidak ada gambar yang hilang'); return 0; }
  const stateFile = path.join(root, 'workspace', 'asset-helper.json');
  const state = readJson(stateFile) ?? {};
  if (!argv.includes('--force') && !helperDue(state, issue, Date.now())) { console.error('jeda belum lewat; tidak dibuka lagi'); return 0; }
  if (!acquireBrowser('asset-helper', Date.now(), 'search')) { console.error('Chrome pencarian sedang dipakai pengambilan aset; coba lagi nanti'); return 3; }
  try {
    mkdirSync(plan.folder, { recursive: true });
    const chrome = await openSearchChrome({ url: plan.items[0].url });
    const pages = [chrome.page];
    for (const it of plan.items.slice(1)) { const p = await chrome.ctx.newPage(); await p.goto(it.url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {}); pages.push(p); }
    await moveOnscreen(chrome.page).catch(() => {}); await chrome.page.bringToFront().catch(() => {});
    state[issue] = Date.now(); writeFileSync(stateFile, JSON.stringify(state));
    try { spawn('explorer.exe', [plan.folder], { stdio: 'ignore', detached: true }).unref(); } catch { /* Explorer hanya kemudahan */ }
    notifyOwner('AI Agent Office: bantu cari gambar', issue + ' butuh ' + plan.items.map((i) => i.file).join(', ') + '. Simpan gambar dengan nama persis itu ke folder yang terbuka; produksi lanjut otomatis.');
    console.error('jendela pencarian dibuka untuk ' + plan.items.length + ' gambar; folder: ' + plan.folder);
    await chrome.browser.close().catch(() => {}); // hanya memutus sambungan; jendela Chrome tetap terbuka untuk owner
    return 0;
  } finally { releaseBrowser('asset-helper', 'search'); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2)).then((c) => process.exit(c)).catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
