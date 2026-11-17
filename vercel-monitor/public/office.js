// Office View: renderer Canvas + kontroler. Semua gerakan datang dari applyEvent() (world.js) —
// event LIVE (bridge) dan event SIMULASI (replay) memakai jalur yang sama. Tidak ada aksi tulis, tidak ada LLM.
import { UNIFORMS, uniformSprite } from './uniform.js';
import { createWorld, applyEvent, stepWorld, describeEvent, addOwner, roomAt, thoughtOf, publisherEvent, megaPublisherEvent, obEvent, autonomyThought, talentEvents } from './world.js';

const cv = document.getElementById('cv');
// Kanvas digambar oleh CPU (willReadFrequently => tanpa percepatan GPU): laptop ini punya dua GPU (Intel HD 620 + AMD R5 M435, driver 2020) dan proses GPU peramban
// berulang kali crash/beralih (layar patah-patah + bunyi "GPU restart"). Adegan 2D sederhana ini tidak butuh GPU, dan tidak ada tekstur besar yang diunggah ke GPU.
const ctx = cv.getContext('2d', { alpha: false, willReadFrequently: true });
let W = 1920, H = 1080; // diganti ukuran dunia dari layout.canvas saat init
let FLH = 1080; // tinggi SATU lantai: kanvas dunia menumpuk lantai secara vertikal, tetapi hanya satu lantai yang digambar/ditampilkan sekaligus (hemat RAM)
const SC = 3, FW = 16, FH = 32, UP = 4, ZMIN = 1, ZMAX = 5;
const $ = (id) => document.getElementById(id);

const app = { layout: null, world: null, mode: 'live', paused: false, speed: 1, epoch: 0, seq: 0, connected: true, simClock: 0, simEvents: [], simIdx: 0, simEndAt: 0, bgCache: new Map(), wrapCache: new Map(), sprites: [], metrics: [], boardItems: [], boardImgs: new Map() };

// ───────── gambar statis (digambar sekali per mode, lalu di-cache) ─────────
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function label(c, text, x, y, size = 22, color = '#fff') { c.font = `700 ${size}px "Segoe UI", sans-serif`; c.fillStyle = color; c.textBaseline = 'top'; c.fillText(text, x, y); }

function drawDesk(c, d, desk) {
  c.fillStyle = '#00000040'; c.fillRect(d.x + 6, d.y + d.h, d.w, 10);
  c.fillStyle = '#9a7650'; c.fillRect(d.x, d.y, d.w, d.h);
  c.fillStyle = '#b48d62'; c.fillRect(d.x, d.y, d.w, 8);
  c.fillStyle = '#6e5238'; c.fillRect(d.x, d.y + d.h - 6, d.w, 6);
  c.fillStyle = '#d9d6cf'; c.fillRect(d.x + d.w / 2 - 30, d.y + d.h - 20, 60, 9); // keyboard
  c.fillStyle = '#3a2f24'; c.fillRect(d.x + 6, d.y + d.h, 10, 18); c.fillRect(d.x + d.w - 16, d.y + d.h, 10, 18);
}

// Studio Talent Mega Class: bagian yang tidak bergerak (dinding neon, tanda lantai, tripod, softbox, bangku tunggu). Lampu, kamera, dan lampu ON AIR digambar tiap frame (drawStudioLive).
function drawStudioStatic(c, S) {
  const wl = S.wall;
  const g = c.createLinearGradient(0, wl.y, 0, wl.y + wl.h); g.addColorStop(0, '#16244f'); g.addColorStop(1, '#0a1128');
  c.fillStyle = g; c.fillRect(wl.x, wl.y, wl.w, wl.h);
  c.fillStyle = '#ffffff10'; for (let x = wl.x + 18; x < wl.x + wl.w; x += 36) c.fillRect(x, wl.y, 6, wl.h); // panel akustik
  c.fillStyle = '#22d3ee'; c.fillRect(wl.x, wl.y + wl.h - 4, wl.w, 4); // lis neon bawah
  c.save(); c.shadowColor = '#22d3ee'; c.shadowBlur = 18; c.font = '800 38px "Segoe UI", sans-serif'; c.fillStyle = '#67e8f9'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('MEGA CLASS', S.mark.x, wl.y + 44); c.shadowBlur = 0; c.font = '700 14px "Segoe UI", sans-serif'; c.fillStyle = '#93c5fd'; c.fillText('D I G I T A L', S.mark.x, wl.y + 78); c.restore();
  // tanda lantai tempat talent berdiri
  c.strokeStyle = '#22d3ee'; c.lineWidth = 4; c.setLineDash([10, 8]); c.beginPath(); c.ellipse(S.mark.x, S.mark.y + 4, 34, 11, 0, 0, 7); c.stroke(); c.setLineDash([]);
  // softbox di dua sisi
  for (const l of S.lights) {
    c.strokeStyle = '#6b7280'; c.lineWidth = 4; c.beginPath(); c.moveTo(l.x, l.y - 70); c.lineTo(l.x, l.y); c.moveTo(l.x - 24, l.y + 6); c.lineTo(l.x, l.y - 4); c.lineTo(l.x + 24, l.y + 6); c.stroke();
    c.fillStyle = '#1f2937'; rr(c, l.x - 30, l.y - 128, 60, 62, 6); c.fill(); c.fillStyle = '#e0f2fe'; rr(c, l.x - 25, l.y - 123, 50, 52, 4); c.fill();
  }
  // tripod kamera
  const cm = S.camera; c.strokeStyle = '#9ca3af'; c.lineWidth = 4; c.beginPath(); c.moveTo(cm.x, cm.y - 6); c.lineTo(cm.x - 30, cm.y + 40); c.moveTo(cm.x, cm.y - 6); c.lineTo(cm.x, cm.y + 44); c.moveTo(cm.x, cm.y - 6); c.lineTo(cm.x + 30, cm.y + 40); c.stroke();
  // bangku tunggu talent
  const bx = Math.min(...Object.values(S.wait).map((p) => p.x)) - 40, bw = Math.max(...Object.values(S.wait).map((p) => p.x)) - Math.min(...Object.values(S.wait).map((p) => p.x)) + 80, by = S.wait.cowok.y - 32;
  c.fillStyle = '#00000040'; c.fillRect(bx + 4, by + 26, bw, 8); c.fillStyle = '#7a3f56'; rr(c, bx, by, bw, 26, 8); c.fill(); c.fillStyle = '#93506b'; rr(c, bx + 6, by + 4, bw - 12, 14, 6); c.fill();
  label(c, 'TUNGGU TAKE', bx + 6, by + 34, 11, '#93c5fd');
}

function drawStudioLive(c, L, w) {
  const S = L.studio; const shooting = [...w.chars.values()].some((ch) => ch.talent && ch.phase === 'shoot');
  const pulse = 0.5 + 0.5 * Math.sin(w.t * 3);
  // kerucut cahaya softbox menuju tanda: terang saat syuting, redup saat tidak
  for (const l of S.lights) {
    const g = c.createLinearGradient(l.x, l.y - 98, S.mark.x, S.mark.y); const a = shooting ? 0.26 + 0.08 * pulse : 0.06;
    g.addColorStop(0, `rgba(224,242,254,${a})`); g.addColorStop(1, 'rgba(224,242,254,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(l.x - 22, l.y - 98); c.lineTo(l.x + 22, l.y - 98); c.lineTo(S.mark.x + 40, S.mark.y + 6); c.lineTo(S.mark.x - 40, S.mark.y + 6); c.closePath(); c.fill();
  }
  // kamera: berputar halus mengikuti talent saat syuting; lampu REC berkedip
  const cm = S.camera; c.save(); c.translate(cm.x, cm.y - 22); if (shooting) c.rotate(Math.sin(w.t * 0.9) * 0.05);
  c.fillStyle = '#111827'; rr(c, -26, -16, 52, 32, 6); c.fill(); c.fillStyle = '#1f2937'; rr(c, -22, -12, 36, 24, 4); c.fill();
  c.fillStyle = '#0b1220'; c.beginPath(); c.arc(0, -20, 13, 0, 7); c.fill(); c.fillStyle = shooting ? '#38bdf8' : '#475569'; c.beginPath(); c.arc(0, -20, 8, 0, 7); c.fill();
  if (shooting && Math.floor(w.t * 2) % 2 === 0) { c.fillStyle = '#ef4444'; c.beginPath(); c.arc(20, -8, 5, 0, 7); c.fill(); }
  c.restore();
  // lampu ON AIR di atas dinding
  const ox = S.mark.x - 54, oy = S.wall.y - 36;
  c.fillStyle = '#0d1017'; rr(c, ox, oy, 108, 26, 8); c.fill(); c.fillStyle = shooting ? '#ef4444' : '#3b1d24'; rr(c, ox + 3, oy + 3, 102, 20, 6); c.fill();
  c.font = '800 14px "Segoe UI", sans-serif'; c.fillStyle = shooting ? '#fff' : '#7f5560'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(shooting ? '● ON AIR' : 'ON AIR', ox + 54, oy + 14); c.textAlign = 'left';
  // monitor sutradara (TV "MONITOR"): REC + penghitung waktu saat syuting
  const tv = (L.tvs ?? []).find((t) => t.text === 'MONITOR');
  if (tv) {
    c.fillStyle = shooting ? '#0b1b3a' : '#080b12'; c.fillRect(tv.x, tv.y, tv.w, tv.h);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (shooting) {
      const t0 = [...w.chars.values()].find((ch) => ch.talent && ch.phase === 'shoot')?.since ?? w.t; const s = Math.max(0, Math.floor(w.t - t0));
      c.font = '800 16px "Segoe UI", sans-serif'; c.fillStyle = '#ef4444'; if (Math.floor(w.t * 2) % 2 === 0) c.fillText('● REC', tv.x + tv.w / 2, tv.y + 22);
      c.font = '700 15px "Segoe UI", sans-serif'; c.fillStyle = '#e2e8f0'; c.fillText(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, tv.x + tv.w / 2, tv.y + 48);
    } else { c.font = '800 16px "Segoe UI", sans-serif'; c.fillStyle = '#6b7a93'; c.fillText('STANDBY', tv.x + tv.w / 2, tv.y + tv.h / 2); }
    c.textAlign = 'left';
  }
}

/** Perabot lantai 2 (Pantry, Pojok Bug, meja rapat): digambar dari layout.floor2; lantai 1 punya perabot sendiri di drawStatic. */
function drawFloor2Furniture(c, f) {
  if (!f) return;
  const s = f.sofa; c.fillStyle = '#7a3f56'; rr(c, s.x, s.y, s.w, s.h, 14); c.fill(); c.fillStyle = '#93506b'; for (let i = 0; i < 3; i++) { rr(c, s.x + 10 + i * 96, s.y + 10, 88, s.h - 20, 10); c.fill(); }
  const cf = f.coffee; c.fillStyle = '#2b2f3a'; rr(c, cf.x, cf.y, cf.w, cf.h, 8); c.fill(); c.fillStyle = '#e45858'; c.fillRect(cf.x + 12, cf.y + 12, 36, 14); c.fillStyle = '#fff'; c.fillRect(cf.x + 18, cf.y + 44, 24, 24); label(c, '☕', cf.x + 14, cf.y - 28, 24);
  const bd = f.bugDesk; drawDesk(c, bd, null); c.fillStyle = '#facc15'; c.save(); c.translate(bd.x + 20, bd.y - 54); c.beginPath(); c.moveTo(0, 46); c.lineTo(26, 0); c.lineTo(52, 46); c.closePath(); c.fill(); c.restore(); label(c, '!', bd.x + 40, bd.y - 36, 26, '#111');
  const z = f.bugZone; c.strokeStyle = '#ef444488'; c.setLineDash([14, 10]); c.lineWidth = 4; c.strokeRect(z.x, z.y, z.w, z.h); c.setLineDash([]); label(c, 'POJOK BUG', z.x + 10, z.y + 8, 14, '#fca5a5');
  for (const g of f.legend ?? []) { c.font = '700 13px "Segoe UI", sans-serif'; const w = c.measureText(g.text).width + 34; c.fillStyle = '#0d1017cc'; rr(c, g.x - 8, g.y - 12, w, 26, 8); c.fill(); c.fillStyle = g.color; c.beginPath(); c.arc(g.x + 6, g.y + 1, 5, 0, 7); c.fill(); label(c, g.text, g.x + 18, g.y - 6, 13, '#e2e8f0'); }
  for (const t of f.tables ?? []) { c.fillStyle = '#00000040'; c.beginPath(); c.ellipse(t.x + 6, t.y + 10, t.r, t.r * 0.9, 0, 0, 7); c.fill(); c.fillStyle = '#8a6a48'; c.beginPath(); c.arc(t.x, t.y, t.r, 0, 7); c.fill(); c.fillStyle = '#a07e57'; c.beginPath(); c.arc(t.x, t.y, t.r - 12, 0, 7); c.fill(); }
}

function drawStatic(layout, mode, S = 1, floor = 0) {
  const fy = floor * FLH; // pergeseran lantai: koordinat dunia tetap, kanvas cache hanya setinggi satu lantai
  const off = document.createElement('canvas'); off.width = W * S; off.height = FLH * S;
  const c = off.getContext('2d', { willReadFrequently: true }); // CPU, bukan tekstur GPU (S sampai 2: maks 3840x2160)
  c.scale(S, S); c.translate(0, -fy);
  c.fillStyle = '#10141d'; c.fillRect(0, fy, W, FLH);
  // koridor
  const cyF = layout.corridorY + fy;
  c.fillStyle = '#2b3140'; c.fillRect(0, cyF - 36, W, 72);
  c.fillStyle = '#353c4f'; for (let x = 0; x < W; x += 80) c.fillRect(x, cyF - 3, 40, 6);
  for (const r of layout.rooms) {
    c.fillStyle = r.floor; c.fillRect(r.x, r.y, r.w, r.h);
    c.fillStyle = '#ffffff0d'; for (let yy = r.y; yy < r.y + r.h; yy += 40) for (let xx = r.x + (((yy - r.y) / 40) % 2) * 40; xx < r.x + r.w; xx += 80) c.fillRect(xx, yy, 40, 40);
    c.lineWidth = 10; c.strokeStyle = r.glass ? '#9fd8ff99' : '#0d1017'; c.strokeRect(r.x, r.y, r.w, r.h);
    // celah pintu
    c.fillStyle = r.floor; const topRow = r.door.y <= layout.corridorY + Math.floor(r.y / FLH) * FLH;
    c.fillRect(r.door.x - 48, (topRow ? r.y + r.h : r.y) - 8, 96, 16);
    // papan nama ruang
    c.font = '700 20px "Segoe UI", sans-serif';
    c.fillStyle = '#0d1017cc'; rr(c, r.x + 12, r.y + 12, c.measureText(r.name).width + 28, 34, 8); c.fill();
    label(c, r.name, r.x + 24, r.y + 18, 20);
  }
  for (const p of [...layout.plants, ...(layout.floor2?.plants ?? [])]) { c.fillStyle = '#6b4a2f'; c.fillRect(p.x - 12, p.y + 14, 24, 22); c.fillStyle = '#2f8f4e'; c.beginPath(); c.arc(p.x, p.y, 22, 0, 7); c.fill(); c.fillStyle = '#3fb868'; c.beginPath(); c.arc(p.x - 8, p.y - 8, 12, 0, 7); c.fill(); }
  if (layout.studio) drawStudioStatic(c, layout.studio);
  // meja: satu ruang terbuka, label "divisi · peran" + garis warna divisi
  for (const d of layout.desks) {
    drawDesk(c, d.desk, d);
    if (d.tint) { c.fillStyle = d.tint; c.fillRect(d.desk.x, d.desk.y - 4, d.desk.w, 4); }
    label(c, d.label ?? d.key.toUpperCase(), d.desk.x + 8, d.desk.y + 14, 11, '#2c1d10');
    if (d.leader) { c.fillStyle = '#facc15'; c.fillRect(d.desk.x, d.desk.y - 4, d.desk.w, 4); c.fillStyle = '#0d1017e6'; rr(c, d.desk.x + d.desk.w / 2 - 62, d.desk.y - 30, 124, 22, 8); c.fill(); label(c, '👑 KEPALA DIVISI', d.desk.x + d.desk.w / 2 - 54, d.desk.y - 27, 12, '#facc15'); }
  }
  // meja owner + kotak approval
  drawDesk(c, layout.ownerDesk, null); label(c, 'OWNER', layout.ownerDesk.x + 8, layout.ownerDesk.y + 14, 11, '#2c1d10');
  const b = layout.ownerBox; c.fillStyle = '#d6c7a1'; rr(c, b.x, b.y, b.w, b.h, 6); c.fill(); c.fillStyle = '#b8a673'; c.fillRect(b.x + 8, b.y + 8, b.w - 16, 12); label(c, 'approval · Manager', b.x - 30, b.y + b.h + 4, 13, '#ffe9b0');
  // lounge
  const s = layout.sofa; c.fillStyle = '#7a3f56'; rr(c, s.x, s.y, s.w, s.h, 14); c.fill(); c.fillStyle = '#93506b'; for (let i = 0; i < 3; i++) { rr(c, s.x + 10 + i * 96, s.y + 10, 88, s.h - 20, 10); c.fill(); }
  const cf = layout.coffee; c.fillStyle = '#2b2f3a'; rr(c, cf.x, cf.y, cf.w, cf.h, 8); c.fill(); c.fillStyle = '#e45858'; c.fillRect(cf.x + 12, cf.y + 12, 36, 14); c.fillStyle = '#fff'; c.fillRect(cf.x + 18, cf.y + 44, 24, 24); label(c, '☕', cf.x + 14, cf.y - 28, 24);
  drawFloor2Furniture(c, layout.floor2);
  // pojok bug
  const bd = layout.bugDesk; drawDesk(c, bd, null); c.fillStyle = '#facc15'; c.save(); c.translate(bd.x + 20, bd.y - 54); c.beginPath(); c.moveTo(0, 46); c.lineTo(26, 0); c.lineTo(52, 46); c.closePath(); c.fill(); c.restore(); label(c, '!', bd.x + 40, bd.y - 36, 26, '#111');
  if (layout.bugZone) { const z = layout.bugZone; c.strokeStyle = '#ef444488'; c.setLineDash([14, 10]); c.lineWidth = 4; c.strokeRect(z.x, z.y, z.w, z.h); c.setLineDash([]); label(c, 'POJOK BUG', z.x + 10, z.y + 8, 14, '#fca5a5'); }
  // meja bundar rapat
  if (layout.table) { const t = layout.table; c.fillStyle = '#00000040'; c.beginPath(); c.ellipse(t.x + 6, t.y + 10, t.r, t.r * 0.9, 0, 0, 7); c.fill(); c.fillStyle = '#8a6a48'; c.beginPath(); c.arc(t.x, t.y, t.r, 0, 7); c.fill(); c.fillStyle = '#a07e57'; c.beginPath(); c.arc(t.x, t.y, t.r - 12, 0, 7); c.fill(); }
  // papan tayang
  const bo = layout.board;
  c.fillStyle = '#1b1f2b'; rr(c, bo.x - 14, bo.y - 14, bo.w + 28, bo.h + 28, 14); c.fill();
  c.strokeStyle = '#4b5568'; c.lineWidth = 3; rr(c, bo.x - 14, bo.y - 14, bo.w + 28, bo.h + 28, 14); c.stroke();
  c.fillStyle = '#080b12'; c.fillRect(bo.x, bo.y, bo.w, bo.h);
  c.fillStyle = '#2b3140'; c.fillRect(bo.x + bo.w / 2 - 50, bo.y + bo.h + 14, 100, 10); c.fillRect(bo.x + bo.w / 2 - 80, bo.y + bo.h + 24, 160, 8); // kaki TV
  for (const b2 of layout.boards2 ?? []) {
    c.fillStyle = '#1b1f2b'; rr(c, b2.x - 14, b2.y - 14, b2.w + 28, b2.h + 28, 14); c.fill();
    c.strokeStyle = '#4b5568'; c.lineWidth = 3; rr(c, b2.x - 14, b2.y - 14, b2.w + 28, b2.h + 28, 14); c.stroke();
    c.fillStyle = '#080b12'; c.fillRect(b2.x, b2.y, b2.w, b2.h);
    c.fillStyle = '#2b3140'; c.fillRect(b2.x + b2.w / 2 - 50, b2.y + b2.h + 14, 100, 10); c.fillRect(b2.x + b2.w / 2 - 80, b2.y + b2.h + 24, 160, 8);
  }
  // redupkan ruang tanpa sumber data nyata
  for (const r of layout.rooms) {
    const lit = r.live || (r.liveInSim && mode === 'sim');
    if (lit) continue;
    c.fillStyle = '#0a0d14b8'; c.fillRect(r.x, r.y, r.w, r.h);
    c.font = '700 26px "Segoe UI", sans-serif'; c.fillStyle = '#e6eaf2'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText((r.dimLabel ?? 'segera aktif').toUpperCase(), r.x + r.w / 2, r.y + r.h / 2); c.textAlign = 'left';
  }
  // TV statis di ruang lain (TV hidup EdukasiAI = papan tayang di atas)
  for (const tv of [...(layout.tvs ?? []), ...(layout.floor2?.tvs ?? [])]) {
    c.fillStyle = '#1b1f2b'; rr(c, tv.x - 8, tv.y - 8, tv.w + 16, tv.h + 16, 10); c.fill();
    c.fillStyle = '#080b12'; c.fillRect(tv.x, tv.y, tv.w, tv.h);
    c.fillStyle = '#2b3140'; c.fillRect(tv.x + tv.w / 2 - 30, tv.y + tv.h + 8, 60, 8);
    c.font = '800 18px "Segoe UI", sans-serif'; c.fillStyle = '#6b7a93'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(tv.text ?? '', tv.x + tv.w / 2, tv.y + tv.h / 2); c.textAlign = 'left';
  }
  return off;
}

// ───────── gambar dinamis ─────────
function pill(c, text, x, y, size, bg, fg) {
  c.font = `600 ${size}px "Segoe UI", sans-serif`; const w = c.measureText(text).width + 16;
  c.fillStyle = bg; rr(c, x - w / 2, y, w, size + 8, 8); c.fill(); c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, y + (size + 8) / 2 + 1); c.textAlign = 'left';
}
const trunc = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function drawChar(c, ch, w) {
  const set = ch.isOwner ? app.sprites : (app.uniforms?.[ch.talent ? 'talent' : ch.division === 'mega' || ch.division === 'marketing' ? 'mega' : 'edu'] ?? app.sprites);
  const img = set[ch.sprite % set.length];
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium';
  const row = ch.facing === 'down' ? 0 : ch.facing === 'up' ? 1 : 2;
  let frame = 1;
  const atDesk = !ch.moving && (ch.state === 'working') && ch.deskKey;
  if (ch.moving) frame = [0, 1, 2, 1][Math.floor(ch.clock * 8) % 4];
  else if (atDesk || (ch.isOwner && w.ownerCount > 0 && false)) frame = 3 + (Math.floor(ch.clock * 4) % 2);
  const shootPose = ch.talent && ch.phase === 'shoot' && !ch.moving; // bicara ke kamera: bergoyang pelan
  const bob = shootPose ? Math.sin(ch.clock * 3.2) * -2.2 : ch.state === 'paused' && !ch.moving ? Math.sin(ch.clock * 2) * 2 : ch.moving ? Math.abs(Math.sin(ch.clock * 8)) * -3 : 0;
  c.fillStyle = '#00000055'; c.beginPath(); c.ellipse(ch.x, ch.y + 2, 20, 7, 0, 0, 7); c.fill();
  if (img) {
    c.save();
    if (ch.facing === 'left') { c.translate(ch.x, 0); c.scale(-1, 1); c.drawImage(img, frame * FW * UP, row * FH * UP, FW * UP, FH * UP, -FW * SC / 2, ch.y - FH * SC + bob, FW * SC, FH * SC); }
    else c.drawImage(img, frame * FW * UP, row * FH * UP, FW * UP, FH * UP, ch.x - FW * SC / 2, ch.y - FH * SC + bob, FW * SC, FH * SC);
    c.restore();
  }
  if (shootPose) { c.font = '22px "Segoe UI Emoji", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('🎙️', ch.x + 26, ch.y - 34 + bob + Math.sin(ch.clock * 5) * 2); c.textAlign = 'left'; }
  if (ch.carry) { c.font = '28px "Segoe UI Emoji", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('📄', ch.x + (ch.facing === 'left' ? -26 : 26), ch.y - 30 + bob); c.textAlign = 'left'; }
}
function drawTag(c, ch) {
  const text = ch.issue?.identifier ? `${ch.name} · ${ch.issue.identifier}` : ch.name;
  const sub = ch.isOwner ? '' : (/manager/i.test(String(ch.deskKey ?? '')) ? '👑 ' : '') + ch.role;
  pill(c, text, ch.x, ch.y - FH * SC - 30, 15, '#0d1017e6', '#fff');
  if (sub) { c.font = '600 11px "Segoe UI", sans-serif'; c.fillStyle = '#aab3c5'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(sub, ch.x, ch.y - FH * SC - 34); c.textAlign = 'left'; }
}
function wrap(c, text, maxW, maxLines) {
  const words = String(text).split(' '); const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (c.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = trunc(lines[maxLines - 1], Math.max(8, lines[maxLines - 1].length - 1)) + '…'; }
  return lines;
}
// Bubble "berbicara dalam hati": selalu tampil saat tidak ada bubble bicara; teks dari log, tanpa LLM.
function drawThought(c, ch, placed = []) {
  if (ch.bubble) return;
  const txt = thoughtOf(ch, app.world.t);
  if (!txt) return;
  const baseY = ch.y - FH * SC - 62;
  c.font = 'italic 600 13px "Segoe UI", sans-serif';
  const wkey = txt; let lines = app.wrapCache.get(wkey); if (!lines) { lines = wrap(c, txt, 250, 2); app.wrapCache.set(wkey, lines); if (app.wrapCache.size > 200) app.wrapCache.delete(app.wrapCache.keys().next().value); } const lh = 16;
  const w = Math.max(...lines.map((l) => c.measureText(l).width)) + 22, h = lines.length * lh + 12, x = Math.max(8, Math.min(W - w - 8, ch.x - w / 2));
  const rectAt = (yy) => ({ x, y: yy - h, w, h });
  const hit = (r1, r2) => r1.x < r2.x + r2.w && r1.x + r1.w > r2.x && r1.y < r2.y + r2.h && r1.y + r1.h > r2.y;
  let y = baseY;
  for (let k = 0; k < 4 && placed.some((r) => hit(r, rectAt(y))); k++) y -= h + 8;
  placed.push(rectAt(y));
  c.save(); c.globalAlpha = 0.92;
  c.fillStyle = '#e8eefc'; c.strokeStyle = '#7b8bb2'; c.lineWidth = 1.5; c.setLineDash([5, 3]);
  rr(c, x, y - h, w, h, 14); c.fill(); c.stroke(); c.setLineDash([]);
  c.fillStyle = '#e8eefc'; for (const [dx, dy, r] of [[-6, 4, 4], [-2, 11, 2.5]]) { c.beginPath(); c.arc(ch.x + dx, y + dy, r, 0, Math.PI * 2); c.fill(); c.stroke(); }
  c.fillStyle = '#2b3550'; c.textBaseline = 'middle'; c.textAlign = 'left';
  lines.forEach((l, i) => c.fillText(l, x + 11, y - h + 6 + lh * i + lh / 2));
  c.restore();
}
const BOARD_LABEL = { menunggu_approval: ['MENUNGGU', '#f59e0b'], disetujui: ['DISETUJUI', '#22c55e'], perlu_revisi: ['REVISI', '#ef4444'], live: ['● LIVE', '#16a34a'], berjalan: ['PRODUKSI', '#3b82f6'], terblokir: ['PERLU KEPUTUSAN', '#ef4444'], draf: ['DRAF', '#64748b'] };
function boardImg(path) {
  let e = app.boardImgs.get(path);
  if (!e) { const im = new Image(); e = { im, ok: false }; im.onload = () => { e.ok = true; }; im.src = '/api/inspect/image?path=' + encodeURIComponent(path); app.boardImgs.set(path, e); }
  return e.ok ? e.im : null;
}
// TV: sampul tayangan terbaru + status. Hanya menggambar data yang dikembalikan server; klik membuka dashboard (tv.js).
function drawBoardLive(c, bo, items = app.boardItems ?? [], title = 'PAPAN TAYANG') {
  c.save();
  c.textBaseline = 'middle';
  c.font = '800 14px "Segoe UI", sans-serif'; c.fillStyle = '#9fb0cc'; c.textAlign = 'left';
  c.fillText('📺 ' + title, bo.x + 12, bo.y + 15);
  if (!items.length) { c.font = '600 16px "Segoe UI", sans-serif'; c.fillStyle = '#6b7a93'; c.textAlign = 'center'; c.fillText('Belum ada tayangan', bo.x + bo.w / 2, bo.y + bo.h / 2); c.restore(); return; }
  const lab = (it) => BOARD_LABEL[it.status?.key] ?? ['—', '#64748b'];
  // Tayangan utama (terbaru): sampul besar di kiri, judul + status di kanan
  const m = items[0], cw = 150, chh = 188, x0 = bo.x + 14, y0 = bo.y + 32;
  c.fillStyle = '#111827'; c.fillRect(x0, y0, cw, chh);
  const im = m.cover ? boardImg(m.cover) : null;
  if (im) c.drawImage(im, x0, y0, cw, chh); else { c.fillStyle = '#6b7a93'; c.font = '600 12px "Segoe UI"'; c.textAlign = 'center'; c.fillText('tanpa sampul', x0 + cw / 2, y0 + chh / 2); }
  c.strokeStyle = lab(m)[1]; c.lineWidth = 3; c.strokeRect(x0 - 1, y0 - 1, cw + 2, chh + 2);
  const tx = x0 + cw + 14, tw = bo.x + bo.w - 12 - tx;
  c.textAlign = 'left'; c.font = '700 14px "Segoe UI", sans-serif'; c.fillStyle = '#e6edf7';
  const words = String(m.title ?? m.prod).split(' '); const rows = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (c.measureText(t).width <= tw || !cur) cur = t; else { rows.push(cur); cur = w; } }
  if (cur) rows.push(cur);
  rows.slice(0, 4).forEach((r, i) => c.fillText(i === 3 && rows.length > 4 ? r.slice(0, Math.max(4, r.length - 3)) + '…' : r, tx, y0 + 12 + i * 18));
  const [label, col] = lab(m);
  c.fillStyle = col; rr(c, tx, y0 + 92, Math.min(tw, 130), 24, 7); c.fill();
  c.fillStyle = m.status?.key === 'live' ? '#fff' : '#0b0e14'; c.font = '800 12px "Segoe UI", sans-serif'; c.fillText(label, tx + 8, y0 + 104);
  if (m.status?.key === 'live') { const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 300); c.strokeStyle = `rgba(34,197,94,${0.25 + 0.5 * pulse})`; c.lineWidth = 3 + 5 * pulse; c.strokeRect(x0 - 5, y0 - 5, cw + 10, chh + 10); }
  c.fillStyle = '#9fb0cc'; c.font = '600 12px "Segoe UI", sans-serif'; c.fillText(m.prod + (m.slides ? ' · ' + m.slides + ' slide' : '') + (m.status?.key === 'live' ? ' · ' + (m.status.platforms ?? []).join('+') : ''), tx, y0 + 130);
  // tayangan sebelumnya: kartu kecil
  items.slice(1, 3).forEach((it, i) => {
    const sx = tx + i * 56, sy = y0 + 146, sw = 48, sh = 60; const sm = it.cover ? boardImg(it.cover) : null;
    c.fillStyle = '#111827'; c.fillRect(sx, sy, sw, sh); if (sm) c.drawImage(sm, sx, sy, sw, sh);
    c.strokeStyle = lab(it)[1]; c.lineWidth = 2; c.strokeRect(sx, sy, sw, sh);
  });
  c.font = '600 11px "Segoe UI", sans-serif'; c.fillStyle = '#5b6b86'; c.textAlign = 'right'; c.fillText('klik TV untuk dashboard', bo.x + bo.w - 10, bo.y + bo.h - 12);
  c.restore();
}
function drawRing(c, ch) {
  c.save(); c.strokeStyle = '#60a5fa'; c.lineWidth = 4; c.shadowColor = '#60a5fa'; c.shadowBlur = 14;
  c.beginPath(); c.ellipse(ch.x, ch.y + 4, 36, 13, 0, 0, Math.PI * 2); c.stroke(); c.restore();
}
function drawBubble(c, ch) {
  if (!ch.bubble) return;
  drawSpeech(c, ch);
}
function drawSpeech(c, ch) {
  const y = ch.y - FH * SC - 66;
  c.font = '600 14px "Segoe UI", sans-serif';
  const lines = ch.bubble.text ? wrap(c, ch.bubble.text, 280, 3) : []; const lh = 18;
  const tw = lines.length ? Math.max(...lines.map((l) => c.measureText(l).width)) : 0;
  const w = 56 + tw + (lines.length ? 12 : 0), h = Math.max(44, lines.length * lh + 14), x = Math.max(8, Math.min(W - w - 8, ch.x - w / 2));
  c.fillStyle = '#ffffff'; c.strokeStyle = '#1b2336'; c.lineWidth = 2; c.setLineDash([]);
  rr(c, x, y - h, w, h, 12); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(ch.x - 8, y - 1); c.lineTo(ch.x + 8, y - 1); c.lineTo(ch.x, y + 10); c.closePath(); c.fill();
  c.font = '26px "Segoe UI Emoji", sans-serif'; c.textBaseline = 'middle'; c.fillStyle = '#111'; c.fillText(ch.bubble.emoji, x + 10, y - h / 2 + 2);
  c.font = '600 14px "Segoe UI", sans-serif';
  lines.forEach((l, i) => c.fillText(l, x + 46, y - h + 14 + lh * i + lh / 2 - 3));
}

// ───────── kamera: zoom (roda/tombol/pinch) dan geser (seret). Latar statis dirender ulang per tingkat skala agar tetap tajam. ─────────
const cam = { zoom: 1, cx: W / 2, cy: H / 2, k0: 1, k: 1, tx: 0, ty: 0 };
const floorY = () => (app.floor ?? 0) * FLH;
function applyCam(zoom = cam.zoom, cx = cam.cx, cy = cam.cy) {
  cam.zoom = Math.min(ZMAX, Math.max(ZMIN, zoom));
  const hw = W / (2 * cam.zoom), hh = FLH / (2 * cam.zoom), fy = floorY();
  cam.cx = Math.min(W - hw, Math.max(hw, cx)); cam.cy = Math.min(fy + FLH - hh, Math.max(fy + hh, cy)); // kamera terkunci di lantai aktif
  cam.k = cam.k0 * cam.zoom; cam.tx = cv.width / 2 - cam.cx * cam.k; cam.ty = cv.height / 2 - cam.cy * cam.k;
  const pct = $('zPct'); if (pct) pct.textContent = Math.round(cam.zoom * 100) + '%';
}
// Kualitas adaptif (15 Nov 2026): kanvas 2D digambar CPU (i3-7020U, RAM bersama). Biaya gambar diukur terus; bila terlalu mahal, resolusi dan fps turun sendiri,
// dan naik lagi hanya bila perkiraan biayanya aman. Tingkat disimpan; ?q=0|1|2 memaksa (0 penuh, 2 paling ringan).
const QUAL = [{ w: 1440, gap: 33 }, { w: 1000, gap: 50 }, { w: 720, gap: 90 }];
let qLevel = 0; let drawEma = 0; let qChangedAt = 0; let qCheckAt = 0;
try { const u = new URLSearchParams(location.search).get('q'); const v = u !== null ? u : localStorage.getItem('ov-q'); if (v !== null && v !== '') qLevel = Math.min(2, Math.max(0, Number(v) || 0)); if (u !== null) localStorage.setItem('ov-q', String(qLevel)); } catch { /* penyimpanan tidak tersedia */ }
function adaptQuality(now) {
  if (new URLSearchParams(location.search).has('q') || now - qCheckAt < 3000 || drawEma === 0) return; qCheckAt = now;
  let next = qLevel;
  if (drawEma > 18 && qLevel < 2) next = qLevel + 1; // gambar >18 ms = tak sanggup 30 fps sambil melayani UI
  else if (qLevel > 0 && now - qChangedAt > 90_000 && drawEma * (QUAL[qLevel - 1].w / QUAL[qLevel].w) ** 2 < 10) next = qLevel - 1; // naik hanya bila biaya di tingkat atas diperkirakan <10 ms
  if (next !== qLevel) { qLevel = next; qChangedAt = now; drawEma = 0; try { localStorage.setItem('ov-q', String(qLevel)); } catch { /* abaikan */ } fitCanvas(); }
}
function fitCanvas() {
  const r = cv.getBoundingClientRect(); const dpr = Math.min(1.5, window.devicePixelRatio || 1); // GPU laptop ini terintegrasi dan berbagi RAM: resolusi kanvas dibatasi
  const cap = Math.min(1, QUAL[qLevel].w / Math.max(1, r.width * dpr)); // lebar kanvas maks 1440 px (dulu 1920): lebih sedikit piksel untuk digambar CPU
  const w = Math.max(320, Math.round(r.width * dpr * cap)), h = Math.max(180, Math.round(r.height * dpr * cap));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  cam.k0 = cv.width / W; applyCam();
}
/** Titik layar (clientX/Y) -> koordinat dunia 1920x1080. */
function toWorld(clientX, clientY) {
  const r = cv.getBoundingClientRect();
  return { x: ((clientX - r.left) * (cv.width / r.width) - cam.tx) / cam.k, y: ((clientY - r.top) * (cv.height / r.height) - cam.ty) / cam.k };
}
function zoomAt(clientX, clientY, factor) {
  const before = toWorld(clientX, clientY); const z = Math.min(ZMAX, Math.max(ZMIN, cam.zoom * factor));
  // pertahankan titik di bawah kursor: cx = titik dunia - (offset layar dari tengah) / skala baru
  const r = cv.getBoundingClientRect(); const nx = ((clientX - r.left) / r.width - 0.5) * W / z, ny = ((clientY - r.top) / r.height - 0.5) * FLH / z;
  applyCam(z, before.x - nx, before.y - ny);
}
// Terbang kamera (zoom-in ke ruang / zoom-out ke gedung). Murni kamera: dunia dan agent tidak tersentuh.
let fly = null;
function flyTo(z, cx, cy, ms = 650) { fly = { z0: cam.zoom, x0: cam.cx, y0: cam.cy, z1: z, x1: cx, y1: cy, t0: performance.now(), ms }; }
function stepFly(now) {
  if (!fly) return;
  const p = Math.min(1, (now - fly.t0) / fly.ms), e = p < 0.5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2;
  applyCam(fly.z0 + (fly.z1 - fly.z0) * e, fly.x0 + (fly.x1 - fly.x0) * e, fly.y0 + (fly.y1 - fly.y0) * e);
  if (p >= 1) fly = null;
}
/** Ganti lantai aktif: kamera loncat ke lantai itu (cache latar lantai lama dibuang); animasi terbang berlanjut dari titik tengah lantai baru. */
function setFloor(n) {
  const fl = Math.max(0, Math.min(((app.layout?.canvas?.floors) ?? 1) - 1, n | 0));
  if (fl === (app.floor ?? 0)) return;
  app.floor = fl; fly = null;
  applyCam(1, W / 2, fl * FLH + FLH / 2);
  dispatchEvent(new CustomEvent('office:floor', { detail: { floor: fl + 1 } }));
}
function flyToRoom(id) {
  const r = app.layout?.rooms.find((x) => x.id === id);
  if (!r) { const fl = id === 'floor2' ? 1 : id === 'floor1' ? 0 : app.floor ?? 0; setFloor(fl); flyTo(1, W / 2, floorY() + FLH / 2); app.focus = 'all'; }
  else { setFloor(Math.floor(r.y / FLH)); const f = r.focus ?? { zoom: 1.6, cx: r.x + r.w / 2, cy: r.y + r.h / 2 }; flyTo(f.zoom, f.cx, f.cy); app.focus = id; }
  dispatchEvent(new CustomEvent('office:focus', { detail: { room: app.focus } }));
}
const zoomCenter = (factor) => { const r = cv.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor); };

function render() {
  const w = app.world; const L = app.layout;
  if (!w || !L) return;
  const S = Math.min(2, 3840 / W, Math.max(1, Math.ceil(cam.k - 0.01))); // dulu maks 3 (5760x3240 = 75 MB per mode); 2 cukup tajam dan 4x lebih kecil
  const fl = app.floor ?? 0, fy = fl * FLH;
  const key = `${app.mode}|${fl}@${S}`;
  if (!app.bgCache.has(key)) { for (const k of [...app.bgCache.keys()]) if (k !== key) app.bgCache.delete(k); app.bgCache.set(key, drawStatic(L, app.mode, S, fl)); } // hanya satu latar (lantai aktif) di memori
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#141824'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(cam.k, 0, 0, cam.k, cam.tx, cam.ty);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
  const vx = Math.max(0, -cam.tx / cam.k), vy = Math.max(0, -cam.ty / cam.k), vw = Math.min(W - vx, cv.width / cam.k), vh0 = Math.min(H - vy, cv.height / cam.k);
  const vy0 = Math.max(vy, fy), vy1 = Math.min(vy + vh0, fy + FLH), vh = vy1 - vy0;
  if (vh > 0) ctx.drawImage(app.bgCache.get(key), vx * S, (vy0 - fy) * S, vw * S, vh * S, vx, vy0, vw, vh);
  ctx.save(); ctx.beginPath(); ctx.rect(0, fy, W, FLH); ctx.clip(); // semua gambar dinamis dibatasi pada lantai aktif
  // monitor menyala bila agent bekerja di mejanya
  for (const d of L.desks) {
    const working = [...w.chars.values()].some((ch) => ch.deskKey === d.key && ch.state === 'working');
    const mx = d.desk.x + d.desk.w / 2 - 34, my = d.desk.y - 34;
    ctx.fillStyle = '#1b1f2a'; ctx.fillRect(mx - 4, my - 4, 76, 50);
    ctx.fillStyle = working ? '#5ad1ff' : '#2a3140'; ctx.fillRect(mx, my, 68, 40);
    if (working) { ctx.fillStyle = '#ffffff55'; for (let i = 0; i < 4; i++) ctx.fillRect(mx + 6, my + 6 + i * 8, 20 + ((Math.floor(w.t * 3) + i * 7) % 30), 3); }
  }
  // kartu di papan tayang
  const bo = L.board;
  if (app.mode === 'live') drawBoardLive(ctx, bo);
  for (const b2 of L.boards2 ?? []) drawBoardLive(ctx, b2, app.mega?.board ?? [], 'PAPAN TAYANG · MEGA');
  if (L.studio) drawStudioLive(ctx, L, w);
  if (app.mode !== 'live') w.board.forEach((card, i) => { const bx = bo.x + 12 + (i % 2) * 142, by = bo.y + 12 + Math.floor(i / 2) * 76; ctx.fillStyle = '#fff'; ctx.fillRect(bx, by, 130, 64); ctx.fillStyle = '#16a34a'; ctx.fillRect(bx, by, 130, 12); ctx.fillStyle = '#111'; ctx.font = '600 12px "Segoe UI"'; ctx.textBaseline = 'top'; ctx.fillText(trunc(card.title, 20), bx + 6, by + 18); ctx.fillText('siap posting ✓', bx + 6, by + 40); });
  // badge owner
  const b = L.ownerBox;
  for (let i = 0; i < Math.min(w.ownerCount, 4); i++) { ctx.fillStyle = '#fff'; ctx.fillRect(b.x + 12 + i * 3, b.y - 6 - i * 6, 66, 12); }
  if (w.ownerCount > 0) { ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(b.x + b.w - 4, b.y + 2, 20, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '800 22px "Segoe UI"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(w.ownerCount), b.x + b.w - 4, b.y + 3); ctx.textAlign = 'left'; }
  // karakter urut kedalaman
  const list = [...w.chars.values()].sort((p, q) => p.y - q.y);
  for (const ch of list) drawChar(ctx, ch, w);
  const placed = [];
  for (const ch of list) if (ch.id === app.selectedId) drawRing(ctx, ch);
  for (const ch of list) { drawTag(ctx, ch); drawThought(ctx, ch, placed); drawBubble(ctx, ch); }
  ctx.restore();
}

// ───────── log, banner, kontrol ─────────
function stamp() {
  if (app.mode === 'sim') { const s = Math.floor(app.simClock); return `sim ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
  return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).replaceAll('.', ':');
}
function addLog(text) {
  if (!text) return;
  const row = document.createElement('div'); const t = document.createElement('time');
  const sp = text.indexOf(' ', text.indexOf(' ') + 1); // "<stamp> pesan": stamp bisa berisi satu spasi (sim 00:18)
  const stampLen = app.mode === 'sim' ? sp : text.indexOf(' ');
  t.textContent = text.slice(0, stampLen); row.append(t, document.createTextNode(text.slice(stampLen + 1)));
  const log = $('log'); log.append(row); while (log.children.length > 14) log.firstChild.remove();
}
function setBanner() { $('banner').hidden = app.mode !== 'live' || app.connected; }
function setModeUi() {
  $('mode').textContent = app.mode === 'live' ? 'MODE: LIVE' : 'MODE: SIMULASI';
  $('mode').className = `mode ${app.mode}`;
  $('bLive').classList.toggle('on', app.mode === 'live'); $('bSim').classList.toggle('on', app.mode === 'sim');
  $('simnote').hidden = app.mode !== 'sim';
  for (const b of [$('bPlay'), ...document.querySelectorAll('#speed button')]) b.disabled = app.mode !== 'sim';
  setBanner();
}

async function jget(url) { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); }

function freshWorld(mode) { app.world = createWorld(app.layout); app.world.mode = mode; addOwner(app.world); app.pubKey = ''; app.talentKeys = {}; }

async function startLive() {
  app.mode = 'live'; app.speed = 1; app.paused = false; $('log').replaceChildren(); setModeUi();
  freshWorld('live');
  try {
    const snap = await jget('/api/snapshot');
    app.epoch = snap.epoch; app.seq = snap.seq; app.connected = snap.connected;
    for (const ev of snap.events) applyEvent(app.world, ev, { instant: true });
    addLog(`${stamp()} keadaan terkini dibaca: ${[...app.world.chars.values()].filter((c) => !c.isOwner).length} agent`);
  } catch { app.connected = false; }
  setBanner();
  pollPublisher(); pollMegaPublisher(); pollOb(); pollTalent();
}

async function pollLive() {
  if (app.mode !== 'live') return;
  try {
    const r = await jget(`/api/events?since=${app.seq}`);
    const wasDown = !app.connected;
    app.connected = r.connected;
    if (r.epoch !== app.epoch || (wasDown && r.connected)) { await startLive(); return; }
    app.seq = r.seq;
    for (const ev of r.events) {
      const t0 = performance.now();
      applyEvent(app.world, ev);
      addLog(describeEvent(app.world, ev, stamp()));
      app.metrics.push({ seq: ev.seq, type: ev.type, observedAt: ev.observedAt, appliedAt: Date.now(), agentId: ev.agentId ?? ev.from ?? null, state: ev.state ?? null, ms: performance.now() - t0 });
    }
  } catch { app.connected = false; }
  setBanner();
}

// Admin Publikasi: keadaannya dari status pekerja kode (bukan Paperclip), lewat jalur applyEvent yang sama. Hanya mode live.
async function pollPublisher() {
  if (app.mode !== 'live' || !app.world) return;
  try {
    const ev = publisherEvent(await jget('/api/inspect/autopost'), Date.now());
    const key = JSON.stringify([ev.state, ev.reason, ev.thought, ev.issue?.identifier]);
    if (key === app.pubKey) return;
    const first = !app.pubKey; app.pubKey = key;
    applyEvent(app.world, ev, { instant: first });
    if (!first) addLog(describeEvent(app.world, ev, stamp()));
  } catch { /* status tidak terbaca: keadaan terakhir dipertahankan */ }
}

// Admin Publikasi Mega Class dan OB: sama, dari status kode lewat applyEvent.
async function pollDuty(url, build, keyName) {
  if (app.mode !== 'live' || !app.world) return;
  try {
    const ev = build(await jget(url), Date.now());
    const key = JSON.stringify([ev.state, ev.reason, ev.thought, ev.issue?.identifier]);
    if (key === app[keyName]) return;
    const first = !app[keyName]; app[keyName] = key;
    applyEvent(app.world, ev, { instant: first });
    if (!first) { const l = describeEvent(app.world, ev, stamp()); if (l) addLog(l); }
  } catch { /* status tidak terbaca: keadaan terakhir dipertahankan */ }
}
const pollMegaPublisher = () => pollDuty('/api/inspect/mega-publisher', megaPublisherEvent, 'megaPubKey');
const pollOb = () => pollDuty('/api/inspect/ob', obEvent, 'obKey');

// Manager aktif: teks pikirannya dari status kantor otonom (read-only). Dipasang ulang tiap poll karena karakter dibuat ulang saat resync.
async function pollAutonomy() {
  if (app.mode !== 'live' || !app.world) return;
  try {
    const d = await jget('/api/inspect/autonomy');
    const text = autonomyThought(d.status, Date.now());
    for (const c of app.world.chars.values()) if (c.deskKey === 'manager') c.autoThought = text;
  } catch { /* status tidak terbaca: teks bawaan */ }
}

async function startSim() {
  app.mode = 'sim'; app.paused = false; $('log').replaceChildren(); setModeUi();
  freshWorld('sim');
  const { events } = await jget('/api/replay');
  app.simEvents = events; app.simIdx = 0; app.simClock = 0; app.simEndAt = Infinity;
  $('bPlay').textContent = '⏸';
}

function stepSim(dt) {
  if (app.mode !== 'sim' || app.paused) return;
  app.simClock += dt;
  while (app.simIdx < app.simEvents.length && app.simEvents[app.simIdx].t <= app.simClock) {
    const ev = app.simEvents[app.simIdx++];
    if (ev.type === 'end') { app.simEndAt = app.simClock + 6; continue; }
    applyEvent(app.world, ev, { instant: ev.silent === true });
    if (!ev.silent) addLog(describeEvent(app.world, ev, stamp()));
  }
  if (app.simClock >= app.simEndAt) { $('log').replaceChildren(); freshWorld('sim'); app.simIdx = 0; app.simClock = 0; app.simEndAt = Infinity; }
}

let last = performance.now(); let lastDraw = 0; let lastCamKey = ''; let lastMoveAt = 0;
const covered = () => { const t = document.getElementById('tv'); return !!t && !t.hidden; }; // TV menutupi seluruh kanvas
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || covered()) { last = now; return; } // tidak ada yang melihat kanvas: jangan menggambar dan jangan menggerakkan dunia
  stepFly(now);
  const camKey = cam.zoom + ',' + cam.cx + ',' + cam.cy;
  if (camKey !== lastCamKey) { lastCamKey = camKey; lastMoveAt = now; }
  // ±60 fps saat digeser/zoom, ±30 fps selebihnya (gerak karakter tetap halus), ±10 fps bila jendela tidak sedang aktif (tidak diperhatikan; GPU laptop berbagi RAM)
  const gap = now - lastMoveAt < 600 ? (qLevel === 0 ? 14 : 33) : (document.hasFocus() ? QUAL[qLevel].gap : 100);
  if (now - lastDraw < gap) return;
  lastDraw = now;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const k = app.mode === 'sim' ? (app.paused ? 0 : app.speed) : 1;
  if (app.world) { stepSim(dt * k); stepWorld(app.world, dt * k); }
  const t0 = performance.now(); render(); const cost = performance.now() - t0; drawEma = drawEma === 0 ? cost : drawEma * 0.9 + cost * 0.1; adaptQuality(now);
}

// ───────── init ─────────
// Monitor kedua (Vercel): data adalah salinan yang didorong laptop dengan jeda. Bilah ini menyatakan usia data dan memberi tahu bila laptop/publisher berhenti.
function startMirrorBar() {
  const bar = document.createElement('div'); bar.id = 'mirrorbar'; bar.setAttribute('role', 'status'); document.getElementById('stage')?.append(bar);
  const fmt = (s) => (s < 90 ? `${s} dtk` : s < 5400 ? `${Math.round(s / 60)} menit` : `${Math.round(s / 3600)} jam`);
  const tick = async () => {
    if (mirrorIdle) { bar.className = 'stale'; bar.textContent = 'Monitor dijeda karena tidak ada aktivitas (hemat kuota). Gerakkan mouse atau ketuk layar untuk melanjutkan.'; return; }
    try {
      const m = await jget('/api/mirror/meta'); const age = Math.max(0, Math.round((Date.now() - m.publishedAt) / 1000));
      const limit = Math.max(120, Math.round((m.nextInMs ?? 0) / 1000 * 1.5) + 60); // laptop mengirim "hidup" tiap nextInMs bila tak ada perubahan
      bar.className = age > limit ? 'stale' : ''; bar.textContent = age > limit ? `⚠ Menunggu laptop (data terakhir ${fmt(age)} lalu). Monitor hemat kuota: laptop baru mengirim setelah monitor dibuka, ±1 menit. Bila lebih lama, laptop mati/offline.` : `Monitor kedua · salinan dari laptop, diperbarui ${fmt(age)} lalu · hanya-baca`;
    } catch { bar.className = 'stale'; bar.textContent = 'Monitor kedua · belum ada data dari laptop'; }
  };
  tick(); setInterval(tick, 20_000);
}

// Hemat kuota Vercel: tab monitor yang dibiarkan terbuka tanpa disentuh 5 menit berhenti memanggil server (semua polling sudah menghormati document.hidden).
// Setiap gerakan/ketukan melanjutkan. Hanya aktif pada monitor kedua (mirror).
let mirrorIdle = false;
function startMirrorSaver() {
  const real = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => real.get.call(document) || mirrorIdle });
  let lastAct = Date.now();
  const wake = () => { lastAct = Date.now(); if (mirrorIdle) { mirrorIdle = false; document.dispatchEvent(new Event('visibilitychange')); } };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, wake, { passive: true });
  setInterval(() => { if (!mirrorIdle && Date.now() - lastAct > 5 * 60_000) mirrorIdle = true; }, 15_000);
}

async function pollMega() { try { app.mega = await jget('/api/inspect/megaclass'); } catch { /* papan menampilkan keadaan kosong */ }
  try { pollTalent(); } catch (e) { console.warn('talent:', e.message); } }
// Talent (Rafi/Nadia): syuting bila video bertalent sedang dirender, bersiap saat naskah/storyboardnya disusun. Dari data /api/inspect/megaclass yang sudah dibaca; hanya mode live.
function pollTalent() {
  if (app.mode !== 'live' || !app.world) return;
  for (const ev of talentEvents(app.mega, Date.now())) {
    const key = JSON.stringify([ev.phase, ev.issue?.identifier]); const prev = app.talentKeys[ev.talent];
    if (prev === key) continue;
    app.talentKeys[ev.talent] = key;
    applyEvent(app.world, ev, { instant: prev === undefined });
    if (prev !== undefined) { const l = describeEvent(app.world, ev, stamp()); if (l) addLog(l); }
  }
}
async function init() {
  // Peran dari server (gerbang akses): review = hanya-baca untuk klien; UI menyembunyikan panel yang tak berlaku, server tetap yang menegakkan.
  try {
    const who = await jget('/api/access/whoami');
    document.documentElement.dataset.role = who.role === 'review' ? 'review' : 'owner';
    if (who.role === 'review') { const sub = document.querySelector('.brandline span'); if (sub) sub.textContent += who.mirror ? ' · Monitor kedua (hanya-baca)' : ' · Mode review (hanya-baca)'; }
    if (who.mirror) { document.documentElement.dataset.mirror = '1'; startMirrorSaver(); startMirrorBar(); }
  } catch { document.documentElement.dataset.role = 'owner'; }
  app.layout = await jget('/api/layout');
  W = app.layout.canvas?.width ?? W; H = app.layout.canvas?.height ?? H; FLH = app.layout.canvas?.floorHeight ?? H; app.floor = 0; cam.cx = W / 2; cam.cy = FLH / 2; app.bgCache.clear();
  document.documentElement.style.setProperty('--aspect', String(W / FLH));
  const rawImgs = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `/assets/characters/char_${i}.png`; })));
  // perbesar UPx tanpa smoothing (piksel tetap tegas); diperkecil saat digambar dengan smoothing tinggi
  const upscale = (src) => { try { const c = document.createElement('canvas'); const w = src.naturalWidth ?? src.width, h = src.naturalHeight ?? src.height; c.width = w * UP; c.height = h * UP; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = false; x.drawImage(src, 0, 0, c.width, c.height); return c; } catch { return null; } };
  app.sprites = rawImgs.map((im) => (im ? upscale(im) : null));
  app.uniforms = Object.fromEntries(Object.entries(UNIFORMS).map(([k, pal]) => [k, rawImgs.map((im) => (im ? upscale(uniformSprite(im, pal)) : null))]));
  fitCanvas(); new ResizeObserver(fitCanvas).observe(cv);
  await startLive();
  // Polling hemat: tab tersembunyi tidak memanggil server sama sekali; data yang tidak butuh hitungan detik dibaca lebih jarang.
  const visible = (fn) => () => { if (!document.hidden) fn(); };
  const slowMirror = document.documentElement.dataset.mirror === '1'; // monitor kedua: data berubah paling cepat tiap ~30 dtk, tak perlu 1 dtk
  setInterval(visible(pollLive), slowMirror ? 5000 : 1000);
  pollPublisher(); pollMegaPublisher(); pollOb(); setInterval(visible(pollPublisher), slowMirror ? 45000 : 15000); setInterval(visible(pollMegaPublisher), slowMirror ? 45000 : 15000); setInterval(visible(pollOb), 30000);
  pollMega(); setInterval(visible(pollMega), slowMirror ? 60000 : 30000);
  pollAutonomy(); setInterval(visible(pollAutonomy), slowMirror ? 60000 : 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { pollLive(); pollPublisher(); pollMegaPublisher(); pollOb(); pollAutonomy(); } });
  const pollBoard = async () => { try { app.boardItems = (await jget('/api/inspect/board?limit=3')).items ?? []; } catch { /* TV tetap menampilkan data terakhir */ } };
  pollBoard(); setInterval(visible(pollBoard), slowMirror ? 90000 : 20000);
  requestAnimationFrame(frame);
}

$('bLive').onclick = () => startLive();
$('bSim').onclick = () => startSim();
$('bPlay').onclick = () => { app.paused = !app.paused; $('bPlay').textContent = app.paused ? '▶' : '⏸'; };
$('speed').onclick = (e) => { const b = e.target.closest('button[data-s]'); if (!b || b.disabled) return; app.speed = Number(b.dataset.s); document.querySelectorAll('#speed button').forEach((x) => x.classList.toggle('on', x === b)); };
$('bLegend').onclick = () => { $('legend').hidden = !$('legend').hidden; $('bLegend').classList.toggle('on', !$('legend').hidden); };
$('bLog').onclick = () => { $('log').hidden = !$('log').hidden; $('bLog').classList.toggle('on', !$('log').hidden); };
const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
$('bFull').onclick = toggleFull;
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'BUTTON' && e.key === ' ') return;
  if (e.key === 'f' || e.key === 'F') toggleFull();
  else if (e.key === ' ' && app.mode === 'sim') { e.preventDefault(); $('bPlay').click(); }
  else if (['1', '2', '4'].includes(e.key) && app.mode === 'sim') document.querySelector(`#speed button[data-s="${e.key}"]`)?.click();
});

// ───────── interaksi: klik karakter / kotak approval ─────────
const worldPoint = (e) => toWorld(e.clientX, e.clientY);
function hitTest(p) {
  if (!app.world || !app.layout) return null;
  let best = null;
  const f0 = floorY();
  for (const ch of app.world.chars.values()) {
    if (ch.y < f0 || ch.y >= f0 + FLH) continue;
    if (Math.abs(p.x - ch.x) <= FW * SC / 2 + 6 && p.y <= ch.y + 8 && p.y >= ch.y - FH * SC - 8 && (!best || ch.y > best.y)) best = ch;
  }
  if (best) return { type: 'agent', name: best.name, id: best.id, isOwner: !!best.isOwner, division: best.division ?? null };
  const tv = app.layout.board;
  if (tv && p.x >= tv.x - 16 && p.x <= tv.x + tv.w + 16 && p.y >= tv.y - 16 && p.y <= tv.y + tv.h + 34) return { type: 'board' };
  for (const b2 of app.layout.boards2 ?? []) if (p.x >= b2.x - 16 && p.x <= b2.x + b2.w + 16 && p.y >= b2.y - 16 && p.y <= b2.y + b2.h + 34) return { type: 'board', room: b2.room };
  const b = app.layout.ownerBox;
  if (b && p.x >= b.x - 40 && p.x <= b.x + b.w + 30 && p.y >= b.y - 50 && p.y <= b.y + b.h + 24) return { type: 'approvals' };
  return null;
}
cv.addEventListener('mousemove', (e) => { cv.style.cursor = hitTest(worldPoint(e)) ? 'pointer' : 'default'; });
// zoom: roda mouse (di bawah kursor), tombol, papan ketik; geser: seret; pinch: dua jari; dobel klik ruang kosong: zoom 2x / kembali
cv.addEventListener('wheel', (e) => { e.preventDefault(); fly = null; zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
const ptrs = new Map(); let drag = null; let pinch0 = 0; let moved = false;
cv.addEventListener('pointerdown', (e) => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture?.(e.pointerId); moved = false; fly = null;
  if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, cx: cam.cx, cy: cam.cy };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); drag = null; }
});
cv.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0 > 0) { zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch0); moved = true; } pinch0 = d; return; }
  if (drag && cam.zoom > 1) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true; const r = cv.getBoundingClientRect();
    applyCam(cam.zoom, drag.cx - (dx / r.width) * W / cam.zoom, drag.cy - (dy / r.height) * FLH / cam.zoom); cv.style.cursor = 'grabbing';
  }
});
const endPtr = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0; if (!ptrs.size) drag = null; };
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('dblclick', (e) => { if (hitTest(worldPoint(e))) return; if (cam.zoom > 1.05) flyToRoom('all'); else zoomAt(e.clientX, e.clientY, 2); });
$('zIn').onclick = () => { fly = null; zoomCenter(1.4); }; $('zOut').onclick = () => { fly = null; zoomCenter(1 / 1.4); }; $('zFit').onclick = () => flyToRoom('all');
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey) return;
  if (e.key === '+' || e.key === '=') { fly = null; zoomCenter(1.4); } else if (e.key === '-' || e.key === '_') { fly = null; zoomCenter(1 / 1.4); } else if (e.key === '0' || e.key === 'Escape') flyToRoom('all');
});
cv.addEventListener('click', (e) => {
  if (moved) { moved = false; return; } // seretan bukan klik
  const h = hitTest(worldPoint(e));
  // Overview (zoom-out): klik ruang mana pun (selain karakter) = kamera masuk ke ruang itu; panel TV/approval baru terbuka saat sudah masuk.
  if (cam.zoom < 1.25 && !fly && h?.type !== 'agent') {
    const room = roomAt(app.layout, toWorld(e.clientX, e.clientY));
    if (room) { flyToRoom(room.id); return; }
  }
  app.selectedId = h?.type === 'agent' ? h.id : null;
  dispatchEvent(new CustomEvent('office:select', { detail: h ?? { type: 'none' } }));
});

// Untuk bukti/otomasi (read-only): keadaan karakter dan metrik jeda event→render
window.__office = {
  cam: () => ({ zoom: cam.zoom, cx: cam.cx, cy: cam.cy, k: cam.k, canvas: [cv.width, cv.height] }),
  zoomTo: (z, cx = W / 2, cy = floorY() + FLH / 2) => { fly = null; applyCam(z, cx, cy); },
  flyToRoom,
  focus: () => app.focus ?? 'all',
  select: (name) => { const c = [...app.world.chars.values()].find((x) => x.name.toLowerCase() === String(name).toLowerCase()); app.selectedId = c ? c.id : null; return !!c; },
  clickAt: (x, y) => { const h = hitTest({ x, y }); app.selectedId = h?.type === 'agent' ? h.id : null; dispatchEvent(new CustomEvent('office:select', { detail: h ?? { type: 'none' } })); return h; },
  mode: () => app.mode,
  chars: () => [...app.world.chars.values()].map((c) => ({ id: c.id, name: c.name, state: c.state, x: Math.round(c.x), y: Math.round(c.y), room: roomAt(app.layout, c)?.id ?? 'koridor', moving: c.moving, carry: c.carry, issue: c.issue?.identifier ?? null, bubble: c.bubble?.emoji ?? null })),
  metrics: () => app.metrics.slice(),
  talentDemo: (mega) => { app.mega = mega; pollTalent(); }, // bukti visual: pasang data pipeline palsu lalu terapkan (ditimpa pollMega berikutnya)
  ownerCount: () => app.world.ownerCount,
  board: () => app.world.board.length,
  simClock: () => app.simClock,
  connected: () => app.connected,
};
init().catch((e) => { document.body.append(Object.assign(document.createElement('pre'), { textContent: `Gagal memulai Office View: ${e.message}` })); });
