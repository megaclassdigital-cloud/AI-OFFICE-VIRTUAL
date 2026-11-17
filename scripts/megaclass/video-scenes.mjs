// video-scenes.mjs — renderer DETERMINISTIK video faceless motion graphic: storyboard.json → frame kunci PNG per adegan + contact-sheet + video WebM.
// Video Editor (LLM) hanya memilih adegan/data/subtitle/palet/transisi; animasi ditentukan scene-page.js. Teks yang tidak muat DITOLAK.
// Pemeriksaan mutu otomatis: tiap adegan harus bergerak (bukan beku) dan tidak hitam. Pakai: node scripts/megaclass/video-scenes.mjs --storyboard f.json --brief b.json --out dir [--no-video]
import '../playwright-env.mjs';
import { existsSync, mkdirSync, readFileSync, statSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadTemplates } from './checks.mjs';
import { checkStoryboard } from './storyboard-checks.mjs';
import { fonts, iconSvg } from './render.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const W = 1080; const H = 1920;

export function buildScenePage(sb, tpl = loadTemplates(), config = loadConfig(), { three = 'inline' } = {}) {
  const icons = {}; for (const s of sb.scenes) if (s.data?.icon) icons[s.data.icon] = iconSvg(s.data.icon);
  const cfg = { site: 'megaclassdigital.com', whatsapp: config.whatsapp?.display ?? '+62 898-7633-469' };
  const css = readFileSync(path.join(HERE, 'scene-page.css'), 'utf8'); const js = readFileSync(path.join(HERE, 'scene-page.js'), 'utf8');
  const hasWorld = sb.scenes.some((s) => s.type === 'dunia');
  const w3 = hasWorld ? readFileSync(path.join(HERE, 'world3d.js'), 'utf8') : '';
  const threeTag = !hasWorld || three === 'none' ? '' : three === 'src' ? '<script src="three.min.js"></script>' : '<script>' + readFileSync(path.join(process.env.VIDEO_HOME || 'D:/Video-Agent', 'vendor', 'three-0.150.1.min.js'), 'utf8').replace(/<\/script>/gi, '<\\/script>') + '</script>';
  const data = `window.__SB=${JSON.stringify(sb)};window.__PAL=${JSON.stringify(tpl.scenePalettes)};window.__ICONS=${JSON.stringify(icons)};window.__CFG=${JSON.stringify(cfg)};`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><style>${fonts()}${css}</style></head><body><div id="root"></div><script>${data.replace(/<\/script>/gi, '<\\/script>')}</script>${threeTag}${hasWorld ? `<script>${w3}</script>` : ''}<script>${js}</script></body></html>`;
}

export async function renderStoryboard({ storyboard, brief, outDir, withVideo = true, plan = null, log = () => {} }) {
  const tpl = loadTemplates(); const config = loadConfig();
  const chk = checkStoryboard(storyboard, brief, plan, tpl);
  if (!chk.ok) return { ok: false, errors: chk.errors, warnings: chk.warnings, files: [] };
  const { chromium } = await import('playwright');
  mkdirSync(outDir, { recursive: true });
  const html = buildScenePage(storyboard, tpl, config);
  const errors = []; const files = []; const hashes = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load', timeout: 120000 }); await page.evaluate(() => document.fonts.ready);
    errors.push(...(await page.evaluate(() => window.__measure())));
    const sc = await page.evaluate(() => window.__SCENES);
    for (let i = 0; i < sc.length; i++) {
      const s = sc[i]; const dur = s.end - s.start;
      // Tiga cuplikan: awal (setelah transisi), tengah, akhir. Semua harus berbeda (bergerak) dan tidak hitam.
      const times = [s.start + Math.min(0.6, dur * 0.2), s.start + dur * 0.55, s.start + dur * 0.92];
      const bufs = [];
      for (const t of times) { await page.evaluate((x) => window.__update(x), t); bufs.push(await page.screenshot({ type: 'png' })); }
      const hs = new Set(bufs.map(sha));
      if (hs.size < 2) errors.push(`adegan ${i + 1}: gambar beku (tidak ada gerak antar cuplikan)`);
      if (bufs.some((b) => b.length < 20_000)) errors.push(`adegan ${i + 1}: frame hampir kosong/hitam`);
      const file = path.join(outDir, `slide-${String(i + 1).padStart(2, '0')}.png`); writeFileSync(file, bufs[2]); files.push(file); hashes.push(sha(bufs[2]));
    }
    const thumbs = files.map((f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`); const cols = Math.min(files.length, 6);
    const sheet = await browser.newPage({ viewport: { width: cols * 190 + 20, height: Math.ceil(files.length / cols) * 340 + 20 } });
    await sheet.setContent(`<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},182px);gap:8px;padding:10px">${thumbs.map((t) => `<img src="${t}" width="182" style="display:block">`).join('')}</body>`);
    writeFileSync(path.join(outDir, 'contact-sheet.png'), await sheet.screenshot({ type: 'png', fullPage: true }));
  } finally { await browser.close(); }
  let video = null;
  if (!errors.length && withVideo) { try { video = await recordSceneVideo({ html, outDir, log }); } catch (e) { errors.push(`video gagal dirender: ${String(e.message ?? e).slice(0, 200)}`); } }
  const result = { ok: errors.length === 0, errors, warnings: chk.warnings, files: files.map((f) => path.basename(f)), contactSheet: 'contact-sheet.png', video, fingerprint: sha(Buffer.from(hashes.join('|'))), canvas: { W, H }, format: 'video-faceless', engine: 'scenes', renderedAt: new Date().toISOString() };
  writeFileSync(path.join(outDir, 'render-result.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

/** Rekam pemutaran realtime (Playwright recordVideo, WebM VP8). ffmpeg/MP4 belum tersedia di mesin ini. */
async function recordSceneVideo({ html, outDir, log }) {
  const { chromium } = await import('playwright');
  const tmp = path.join(outDir, '.video-tmp'); mkdirSync(tmp, { recursive: true });
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: tmp, size: { width: W, height: H } } });
    const page = await ctx.newPage(); await page.setContent(html, { waitUntil: 'load', timeout: 120000 }); await page.evaluate(() => document.fonts.ready);
    const total = await page.evaluate(() => window.__TOTAL);
    await page.waitForTimeout(300); await page.evaluate(() => window.__play());
    await page.waitForFunction(() => window.__done === true, null, { timeout: (total + 40) * 1000, polling: 250 });
    const vid = page.video(); await ctx.close();
    const file = path.join(outDir, 'video.webm'); await vid.saveAs(file); rmSync(tmp, { recursive: true, force: true });
    const bytes = statSync(file).size; if (bytes < 20_000) throw new Error(`video kosong (${bytes} byte)`);
    log(`video webm ${total}s ${bytes} byte`);
    return { file: 'video.webm', mime: 'video/webm', seconds: total, bytes };
  } finally { await browser.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const g = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  const storyboard = JSON.parse(readFileSync(path.resolve(g('--storyboard')), 'utf8')); const brief = JSON.parse(readFileSync(path.resolve(g('--brief')), 'utf8'));
  const r = await renderStoryboard({ storyboard, brief, outDir: path.resolve(g('--out', 'workspace/render-megaclass-video')), withVideo: !a.includes('--no-video'), log: console.log });
  console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
}
