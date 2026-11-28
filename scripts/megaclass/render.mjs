// render.mjs — renderer DETERMINISTIK Mega Class Digital: design.json → PNG per slide + contact-sheet (+ video faceless MP4/WebM).
// Designer hanya memilih template/slot; tata letak ditentukan di sini. Teks yang tidak muat DITOLAK (bukan dipotong, bukan diperkecil diam-diam).
// Hanya aset lokal (font, ikon). Pemakaian: node scripts/megaclass/render.mjs --design <design.json> --brief <brief.json> --out <dir> [--no-video]
import '../playwright-env.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPosterWhiteHtml } from './poster-hero.mjs';
import { BRAND_DIR, loadConfig, loadTemplates, checkDesign } from './checks.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function emphasize(text, words = []) {
  let out = esc(text);
  for (const w of words) { const e = esc(w); if (e) out = out.replace(new RegExp(escRe(e), 'g'), `<mark>${e}</mark>`); }
  return out;
}

let fontCss = null;
export function fonts() {
  if (fontCss) return fontCss;
  fontCss = [400, 600, 800].map((w) => {
    const b64 = readFileSync(path.join(BRAND_DIR, 'fonts', `Manrope-${w}.ttf`)).toString('base64');
    return `@font-face{font-family:'Manrope';font-weight:${w};src:url(data:font/ttf;base64,${b64}) format('truetype');}`;
  }).join('');
  return fontCss;
}
const iconCache = new Map();
export function iconSvg(name) {
  if (!name) return '';
  if (!iconCache.has(name)) {
    const f = path.join(BRAND_DIR, 'icons', `${name}.svg`);
    iconCache.set(name, existsSync(f) ? readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/\s(width|height)="24"/g, '').replace(/class="[^"]*"/, '') : '');
  }
  return iconCache.get(name);
}

const SIZES = { hook: { title: 92, body: 42 }, statement: { title: 76, body: 42 }, list: { title: 68, item: 40 }, steps: { title: 68, item: 40 }, proof: { title: 68, body: 40 }, cta: { title: 84, body: 42 } };

/** HTML satu slide. Pure: tidak membaca jaringan. ctx: { W, H, pal, index, total, config, format } */
/** Poster promosi (single-design): komposisi heboh ala iklan komersial dengan palet merek (biru, cyan, kuning). Murni kode; Designer hanya memilih layout dan mengisi slot. */
export function buildPosterHtml(slide, ctx) {
  const { W, H, config } = ctx; const s = slide.slots; const em = slide.emphasis ?? []; const layout = ['burst', 'diagonal', 'spotlight', 'putih'].includes(s.layout) ? s.layout : 'putih';
  if (layout === 'putih') return buildPosterWhiteHtml(slide, ctx, { esc, emphasize, fonts, iconSvg });
  const L = {
    burst: { bg: 'radial-gradient(circle at 50% 38%,#2f6bff 0,#1d4ed8 38%,#0b1f4d 100%)', ink: '#ffffff', hi: '#ffe94a', rays: true },
    diagonal: { bg: '#ffe94a', ink: '#0b1f4d', hi: '#1d4ed8', rays: false },
    spotlight: { bg: 'radial-gradient(circle at 50% 30%,#164e8f 0,#0b1f4d 46%,#020617 100%)', ink: '#ffffff', hi: '#22d3ee', rays: false },
  }[layout];
  const items = (s.items ?? []).slice(0, 3).map((x) => `<li><i>✓</i>${esc(x)}</li>`).join('');
  const rays = L.rays ? `<div class="rays"></div>` : layout === 'diagonal' ? `<div class="tri"></div>` : '';
  const icon = slide.icon ? `<div class="bigicon">${iconSvg(slide.icon)}</div>` : '';
  const badge = s.badge ? `<div class="badge"><span>${esc(s.badge)}</span></div>` : '';
  const offer = s.offer ? `<div class="offer">${esc(s.offer)}</div>` : '';
  const wa = ctx.cta === 'wa' ? `<div class="wa">WhatsApp ${esc(config.whatsapp?.display ?? '+62 898-7633-469')}</div>` : '';
  const diag = layout === 'diagonal';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><style>${fonts()}
*{box-sizing:border-box;margin:0;padding:0}html,body{width:${W}px;height:${H}px;overflow:hidden}
body{font-family:'Manrope',sans-serif;position:relative;background:${L.bg};color:${L.ink}}
.rays{position:absolute;left:-50%;top:-30%;width:200%;height:200%;background:repeating-conic-gradient(from 0deg at 50% 38%,rgba(255,255,255,.10) 0 7deg,rgba(255,255,255,0) 7deg 14deg);transform:scale(.9)}
.tri{position:absolute;right:0;top:0;width:560px;height:620px;background:#1d4ed8;clip-path:polygon(38% 0,100% 0,100% 100%,0 46%)}
.dots{position:absolute;right:-40px;bottom:120px;width:420px;height:420px;background:radial-gradient(circle,${diag ? 'rgba(11,31,77,.18)' : 'rgba(255,255,255,.14)'} 3px,transparent 4px) 0 0/26px 26px;transform:rotate(-10deg)}
.bigicon{position:absolute;right:-60px;top:120px;width:560px;height:560px;color:${diag ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.10)'}}.bigicon svg{width:100%;height:100%;stroke-width:1.1}
.brand{position:absolute;left:64px;top:52px;display:flex;align-items:center;gap:14px;font-weight:800;font-size:28px;letter-spacing:.02em;color:${diag ? '#0b1f4d' : '#ffffff'}}
.brand .mc{width:52px;height:52px;border-radius:13px;background:#0b1f4d;color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:26px;letter-spacing:-.04em}
.badge{position:absolute;right:56px;top:84px;width:250px;height:250px;display:flex;align-items:center;justify-content:center;transform:rotate(12deg);background:#ffe94a;color:#0b1f4d;clip-path:polygon(50% 0,60% 14%,76% 6%,80% 24%,97% 26%,90% 43%,100% 55%,86% 66%,90% 84%,72% 84%,64% 100%,50% 88%,36% 100%,28% 84%,10% 84%,14% 66%,0 55%,10% 43%,3% 26%,20% 24%,24% 6%,40% 14%);filter:drop-shadow(0 10px 18px rgba(0,0,0,.35))}
.badge span{font-weight:800;font-size:46px;line-height:1.05;text-align:center;text-transform:uppercase;padding:0 40px;letter-spacing:-.02em}
#safe{position:absolute;left:64px;right:64px;top:300px;bottom:330px;display:flex;flex-direction:column;justify-content:center;gap:28px}
h1{font-weight:800;font-size:116px;line-height:.98;letter-spacing:-.035em;text-transform:uppercase;color:${L.ink};text-shadow:${diag ? '0 6px 0 rgba(255,255,255,.55)' : '0 8px 0 rgba(0,0,0,.28)'};transform:rotate(-2.5deg);transform-origin:left center}
mark{background:none;color:${L.hi}}
.body{font-weight:600;font-size:42px;line-height:1.3;color:${diag ? '#0b1f4d' : 'rgba(255,255,255,.92)'};max-width:${diag ? 700 : 880}px}
.items{list-style:none;display:flex;flex-direction:column;gap:14px}
.items li{display:flex;gap:16px;align-items:center;font-weight:800;font-size:38px;color:${diag ? '#0b1f4d' : '#ffffff'}}
.items i{flex:none;width:48px;height:48px;border-radius:50%;background:${diag ? '#1d4ed8' : '#22d3ee'};color:${diag ? '#ffffff' : '#0b1f4d'};font-style:normal;font-weight:800;font-size:30px;display:flex;align-items:center;justify-content:center}
.offer{position:absolute;left:-30px;right:-30px;bottom:200px;padding:30px 90px;background:${diag ? '#0b1f4d' : '#ffe94a'};color:${diag ? '#ffe94a' : '#0b1f4d'};font-weight:800;font-size:60px;letter-spacing:-.02em;text-transform:uppercase;text-align:center;transform:rotate(-3deg);box-shadow:0 14px 30px rgba(0,0,0,.35)}
.foot{position:absolute;left:64px;right:64px;bottom:56px;display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:32px;color:${diag ? '#0b1f4d' : '#ffffff'}}
.foot b{color:${diag ? '#1d4ed8' : '#22d3ee'}}
.wa{background:${diag ? '#0b1f4d' : '#ffffff'};color:${diag ? '#ffffff' : '#0b1f4d'};border-radius:40px;padding:12px 30px;font-size:30px}
</style></head><body>${rays}<div class="dots"></div>${icon}<div class="brand"><span class="mc">MC</span><span>MEGA CLASS DIGITAL</span></div>${badge}<div id="safe"><h1>${emphasize(s.title ?? '', em)}</h1>${s.body ? `<p class="body">${emphasize(s.body, em)}</p>` : ''}${items ? `<ul class="items">${items}</ul>` : ''}</div>${offer}<div class="foot"><span><b>megaclassdigital.com</b></span>${wa}</div></body></html>`;
}

export function buildSlideHtml(slide, ctx) {
  if (slide.template === 'poster') return buildPosterHtml(slide, ctx);
  const { W, H, pal, index, total, config } = ctx; const s = slide.slots; const em = slide.emphasis ?? []; const z = SIZES[slide.template];
  const kicker = s.kicker ? `<div class="kicker">${esc(s.kicker)}</div>` : '';
  const title = `<h1>${emphasize(s.title ?? '', em)}</h1>`;
  const body = s.body ? `<p class="body">${emphasize(s.body, em)}</p>` : '';
  const items = (s.items ?? []).length ? `<ol class="items ${slide.template}">${s.items.map((it, i) => `<li><span class="n">${slide.template === 'steps' ? i + 1 : ''}</span><span class="t">${emphasize(it, em)}</span></li>`).join('')}</ol>` : '';
  const source = slide.template === 'proof' ? `<div class="source">Sumber: ${esc(s.source ?? '')}</div>` : '';
  const cta = slide.template === 'cta' ? `<div class="ctabox"><div>megaclassdigital.com</div><div>WhatsApp ${esc(config.whatsapp?.display ?? '+62 898-7633-469')}</div></div>` : '';
  const icon = slide.icon ? `<div class="icon">${iconSvg(slide.icon)}</div>` : '';
  const light = !!pal.light; const upper = light && ['statement', 'list', 'steps', 'proof'].includes(slide.template);
  const brandMark = `<div class="brand"><span class="mc">MC</span><span class="wm"><i class="a">MEGA</i> <i class="b">CLASS</i> <i class="c">DIGITAL</i></span></div>`;
  const progress = ctx.format === 'carousel' ? `<div class="pg">${index + 1} / ${total}</div>` : '';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><style>${fonts()}
*{box-sizing:border-box;margin:0;padding:0}html,body{width:${W}px;height:${H}px;overflow:hidden}
body{font-family:'Manrope',sans-serif;color:${pal.text};background:${light ? `radial-gradient(circle at 92% 8%,${pal.deco} 0,${pal.deco} 190px,transparent 191px),radial-gradient(circle at 4% 96%,${pal.deco} 0,${pal.deco} 260px,transparent 261px),linear-gradient(160deg,${pal.bg} 0%,${pal.bg2} 100%)` : `linear-gradient(160deg,${pal.bg} 0%,${pal.bg2} 100%)`};position:relative}
.brand{position:absolute;left:84px;top:${ctx.format === 'video-faceless' ? 110 : 62}px;display:flex;align-items:center;gap:14px;font-weight:800;font-size:28px;letter-spacing:.02em}
.brand .mc{width:52px;height:52px;border-radius:13px;background:#0b1f4d;color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:26px;letter-spacing:-.04em}
.brand .a{font-style:normal;color:${light ? '#0b1f4d' : '#ffffff'}}.brand .b{font-style:normal;color:#2563eb}.brand .c{font-style:normal;color:#06b6d4}
.dots{display:inline-flex;align-items:center;gap:0}.dots i{display:block;width:16px;height:16px;border-radius:50%}.dots i:first-child{background:#1d4ed8}.dots i:last-child{background:#06b6d4}.dots u{display:block;width:90px;height:3px;background:${light ? pal.line : pal.muted}}
.safe{position:absolute;left:84px;right:84px;top:${ctx.format === 'video-faceless' ? 200 : 150}px;bottom:${ctx.format === 'video-faceless' ? 320 : 190}px;display:flex;flex-direction:column;justify-content:center;gap:34px}
.kicker{font-weight:800;font-size:30px;letter-spacing:.14em;text-transform:uppercase;color:${pal.accent}}
h1{font-weight:800;font-size:${z.title}px;line-height:1.12;letter-spacing:-.01em;color:${pal.title ?? pal.text};${upper ? 'text-transform:uppercase;' : ''}}
.body{font-weight:400;font-size:${z.body ?? 40}px;line-height:1.4;color:${pal.muted}}
mark{background:none;color:${light ? pal.mark : pal.accent};}
.items{list-style:none;display:flex;flex-direction:column;gap:26px}
.items li{display:flex;gap:26px;align-items:flex-start;font-weight:600;font-size:${z.item ?? 40}px;line-height:1.3}
.items .n{flex:none;width:56px;height:56px;border-radius:50%;background:${pal.accent};color:${pal.onAccent ?? pal.bg};font-weight:800;font-size:32px;display:flex;align-items:center;justify-content:center;margin-top:2px}
.items.list .n::before{content:'';width:18px;height:18px;border-radius:50%;background:${pal.onAccent ?? pal.bg}}
.source{font-weight:600;font-size:30px;color:${pal.accent}}
.ctabox{margin-top:12px;padding:34px 40px;border-radius:28px;border:3px solid ${light ? '#1d4ed8' : pal.accent};${light ? `background:${pal.card};` : ''}font-weight:800;font-size:44px;line-height:1.5;color:${pal.text}}
.icon{position:absolute;right:84px;top:${ctx.format === 'video-faceless' ? 110 : 60}px;width:96px;height:96px;color:${pal.accent}}.icon svg{width:100%;height:100%;stroke-width:1.6}
.foot{position:absolute;left:84px;right:84px;bottom:${ctx.format === 'video-faceless' ? 190 : 70}px;display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:30px;color:${pal.muted};border-top:2px solid ${light ? pal.line : pal.bg2};padding-top:26px}
.foot b{color:${pal.accent}}.pg{font-weight:600}
</style></head><body><div class="safe" id="safe">${kicker}${title}${body}${items}${source}${cta}</div>${light ? brandMark : ''}${icon}<div class="foot"><span><b>megaclassdigital.com</b></span><span class="dots"><i></i><u></u><i></i></span>${progress}</div></body></html>`;
}

const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);

/** Render semua slide ke PNG; cek luapan teks. Mengembalikan { ok, errors, warnings, files, fingerprint }. */
export async function renderDesign({ design, brief, outDir, withVideo = true, plan = null, log = () => {} }) {
  const tpl = loadTemplates(); const config = loadConfig();
  const chk = checkDesign(design, brief, plan, tpl);
  if (!chk.ok) return { ok: false, errors: chk.errors, warnings: chk.warnings, files: [] };
  const { chromium } = await import('playwright');
  mkdirSync(outDir, { recursive: true });
  const { width: W, height: H } = tpl.canvas[design.format]; const pal = tpl.colorVariants[design.colorVariant];
  const errors = []; const files = []; const hashes = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const total = design.slides.length;
    for (let i = 0; i < total; i++) {
      const html = buildSlideHtml(design.slides[i], { W, H, pal, index: i, total, config, format: design.format, cta: plan?.cta });
      await page.setContent(html, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
      const m = await page.evaluate(() => {
        const safe = document.getElementById('safe'); const r = safe.getBoundingClientRect();
        const kids = [...safe.children].map((c) => c.getBoundingClientRect());
        const top = Math.min(...kids.map((k) => k.top)); const bottom = Math.max(...kids.map((k) => k.bottom));
        const fonts = [...document.querySelectorAll('h1,.body,.items li,.kicker')].map((e) => parseFloat(getComputedStyle(e).fontSize));
        return { overflowY: safe.scrollHeight - safe.clientHeight, top, bottom, safeTop: r.top, safeBottom: r.bottom, minFont: Math.min(...fonts), wrapBreak: [...document.querySelectorAll('h1,.body,.items .t')].some((e) => e.scrollWidth > e.clientWidth + 1) };
      });
      if (m.overflowY > 1 || m.top < m.safeTop - 1 || m.bottom > m.safeBottom + 1) errors.push(`slide ${i + 1}: teks tidak muat di area aman (${Math.round(m.bottom - m.top)}px dari ${Math.round(m.safeBottom - m.safeTop)}px); ringkas teks`);
      if (m.wrapBreak) errors.push(`slide ${i + 1}: ada kata yang melebihi lebar kolom`);
      const buf = await page.screenshot({ type: 'png' });
      const file = path.join(outDir, `slide-${String(i + 1).padStart(2, '0')}.png`); writeFileSync(file, buf); files.push(file); hashes.push(sha(buf));
    }
    // contact sheet
    const thumbs = files.map((f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`);
    const cols = Math.min(total, 4);
    const sheet = await browser.newPage({ viewport: { width: cols * 270 + 20, height: Math.ceil(total / cols) * Math.round(270 * H / W) + 20 } });
    await sheet.setContent(`<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},270px);gap:8px;padding:10px">${thumbs.map((t) => `<img src="${t}" width="270" style="display:block">`).join('')}</body>`);
    writeFileSync(path.join(outDir, 'contact-sheet.png'), await sheet.screenshot({ type: 'png', fullPage: true }));
  } finally { await browser.close(); }
  let video = null;
  if (!errors.length && withVideo && design.format === 'video-faceless') {
    try { video = await renderVideo({ files, design, W, H, outDir, log }); } catch (e) { errors.push(`video gagal dirender: ${String(e.message ?? e).slice(0, 200)}`); }
  }
  const result = { ok: errors.length === 0, errors, warnings: chk.warnings, files: files.map((f) => path.basename(f)), contactSheet: 'contact-sheet.png', video, fingerprint: sha(Buffer.from(hashes.join('|'))), canvas: { W, H }, format: design.format, renderedAt: new Date().toISOString() };
  writeFileSync(path.join(outDir, 'render-result.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

/**
 * Video faceless: slide PNG diputar sebagai urutan (fade 0,4 dtk + zoom pelan) dan direkam Playwright recordVideo (WebM VP8, realtime).
 * MediaRecorder tidak dipakai: di Chrome headless ia tidak menghasilkan frame (diuji 8 Nov 2026). ffmpeg H.264 tidak tersedia di mesin ini.
 */
export async function renderVideo({ files, design, W, H, outDir, log = () => {} }) {
  const { chromium } = await import('playwright');
  const tmp = path.join(outDir, '.video-tmp'); mkdirSync(tmp, { recursive: true });
  const secs = design.slides.map((s) => s.seconds); const total = secs.reduce((x, y) => x + y, 0);
  const imgs = files.map((f) => 'data:image/png;base64,' + readFileSync(f).toString('base64'));
  const starts = []; let acc = 0; for (const s of secs) { starts.push(acc); acc += s; }
  const layers = imgs.map((u, i) => '<img class="l" id="l' + i + '" src="' + u + '">').join('');
  const html = '<!doctype html><body style="margin:0;background:#000;overflow:hidden"><style>.l{position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;opacity:0;transform-origin:center}</style>' + layers
    + '<script>const S=' + JSON.stringify(secs) + ',T=' + JSON.stringify(starts) + ';window.__go=()=>{const t0=performance.now();const tick=()=>{const t=(performance.now()-t0)/1000;S.forEach((d,i)=>{const e=document.getElementById("l"+i);const l=t-T[i];if(l<0||l>=d+0.4){e.style.opacity=0;return}const fi=Math.min(1,l/0.4);const z=1+0.03*Math.min(1,l/d);e.style.opacity=fi;e.style.transform="scale("+z+")";e.style.zIndex=i});if(t<' + total + '+0.3)requestAnimationFrame(tick);else window.__done=true};requestAnimationFrame(tick)};</script></body>';
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: tmp, size: { width: W, height: H } } });
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__go());
    await page.waitForFunction(() => window.__done === true, null, { timeout: (total + 30) * 1000, polling: 250 });
    const vid = page.video(); await ctx.close();
    const file = path.join(outDir, 'video.webm'); await vid.saveAs(file);
    const { statSync, rmSync } = await import('node:fs'); rmSync(tmp, { recursive: true, force: true });
    const bytes = statSync(file).size; if (bytes < 20_000) throw new Error('video kosong (' + bytes + ' byte)');
    log('video webm ' + total + 's ' + bytes + ' byte');
    return { file: 'video.webm', mime: 'video/webm', seconds: total, bytes };
  } finally { await browser.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const g = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  const design = JSON.parse(readFileSync(path.resolve(g('--design')), 'utf8'));
  const brief = JSON.parse(readFileSync(path.resolve(g('--brief')), 'utf8'));
  const r = await renderDesign({ design, brief, outDir: path.resolve(g('--out', 'workspace/render-megaclass')), withVideo: !a.includes('--no-video'), log: console.log });
  console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
}
