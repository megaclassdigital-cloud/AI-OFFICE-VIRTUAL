// building.js — peta gedung ala game top-down (referensi owner: dungeon Soul Knight): ruangan berdinding + pintu + lorong.
// Tampilan awal = Gedung dilihat dari atas, semua agen terlihat beraktivitas. Klik kamar = masuk ke tampilan detail.
// Ringan: satu canvas 960x540, digambar ~2,5 fps hanya saat peta terlihat dan tab aktif. Data agen NYATA dari /api/snapshot; Kamar 2 tidak punya agen.
const VIEWS = [
  { id: 'gedung', label: '🏢 Gedung' },
  { id: 'edukasiai', label: 'Kamar 1 · EdukasiAI' },
  { id: 'megaclass', label: 'Kamar 2 · Mega Class Digital 🚧' },
];
const LS = 'aao.room';
const get = () => { try { return localStorage.getItem(LS); } catch { return null; } };
const set = (v) => { try { localStorage.setItem(LS, v); } catch { /* penyimpanan tidak tersedia */ } };

const bar = document.getElementById('bar');
const stage = document.getElementById('stage');

const nav = document.createElement('nav');
nav.id = 'rooms';
nav.setAttribute('aria-label', 'Pilih tampilan gedung');
nav.innerHTML = VIEWS.map((v) => `<button type="button" data-room="${v.id}">${v.label}</button>`).join('');
bar.insertBefore(nav, bar.querySelector('.mode'));

const bld = document.createElement('section');
bld.id = 'gedung';
bld.hidden = true;
bld.setAttribute('aria-label', 'Peta gedung AI Agent Office dari atas');
bld.innerHTML = '<canvas id="gmap" width="960" height="540" aria-label="Peta gedung: Kamar 1 EdukasiAI, Kamar 2 Mega Class Digital, ruang meeting"></canvas>';
stage.appendChild(bld);
const cv = bld.querySelector('canvas');
const ctx = cv.getContext('2d');

const site = document.createElement('section');
site.id = 'megaclass';
site.hidden = true;
site.setAttribute('aria-label', 'Kamar 2: Mega Class Digital, sedang dibangun');
site.innerHTML = `
  <div class="plate">
    <div class="door">KAMAR 2</div>
    <h2>Mega Class Digital</h2>
    <p class="state"><span class="tape"></span>SEDANG DIBANGUN<span class="tape"></span></p>
    <p class="lead">Kantor kedua di gedung ini: pasar luar negeri (bahasa Inggris), terpisah dari EdukasiAI. Belum ada agen yang bekerja di sini, jadi belum ada data hidup yang ditampilkan.</p>
    <ul class="plan2">
      <li data-s="todo"><b>Ruang kerja terisolasi</b><span>Folder, memori, dan aturan sendiri; tidak membaca atau menulis data EdukasiAI.</span></li>
      <li data-s="todo"><b>Brand kit &amp; aturan konten</b><span>Bahasa Inggris, angle dan CTA sendiri. Dimulai setelah EdukasiAI terbukti memberi engagement.</span></li>
      <li data-s="todo"><b>Pipeline konten</b><span>Memakai mesin yang sama (Researcher, Verifier, Copywriter, Designer, QA) dengan konfigurasi terpisah.</span></li>
      <li data-s="lock"><b>Posting</b><span>Tidak ada posting otomatis. Setiap konten tetap menunggu persetujuan owner.</span></li>
    </ul>
    <p class="foot">Keputusan arsitektur: ADR-0006 (brand kedua ditunda sampai engagement EdukasiAI terukur).</p>
  </div>`;
stage.appendChild(site);

// ───── Geometri peta (px pada canvas 960x540, ubin 16) ─────
const T = 16;
const R1 = { id: 'edukasiai', x: 40, y: 56, w: 340, h: 192, name: 'KAMAR 1 · EDUKASIAI' };
const R2 = { id: 'megaclass', x: 580, y: 56, w: 340, h: 192, name: 'KAMAR 2 · MEGA CLASS DIGITAL' };
const HALL = { x: 380, y: 120, w: 200, h: 48 };
const STEM = { x: 456, y: 168, w: 48, h: 136 };
const LOUNGE = { x: 160, y: 304, w: 640, h: 216, name: 'RUANG MEETING / ISTIRAHAT' };
const TABLE = { x: 480, y: 420, r: 46 };
// meja kerja Kamar 1 per peran (Manager = pm)
const DESKS = [
  { role: 'pm', x: 72, y: 100 }, { role: 'researcher', x: 152, y: 100 }, { role: 'verifier', x: 232, y: 100 },
  { role: 'general', x: 72, y: 178 }, { role: 'designer', x: 152, y: 178 }, { role: 'qa', x: 232, y: 178 },
];
const ROLE_COLOR = { pm: '#c084fc', researcher: '#38bdf8', verifier: '#4ade80', general: '#fbbf24', designer: '#f472b6', qa: '#fb923c' };
const ROLE_TAG = { pm: 'MGR', researcher: 'RSC', verifier: 'VRF', general: 'CPY', designer: 'DSN', qa: 'QA' };

let agents = [];
let owner = 0;
let connected = true;
let ph = 0;
let hover = null;

const rng = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
const rect = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
const inside = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const px = (s, max) => (s.length > max ? s.slice(0, max - 1) + '…' : s);
function text(str, x, y, { size = 11, color = '#e2e8f0', align = 'left', bold = true } = {}) {
  ctx.font = `${bold ? '700 ' : ''}${size}px Consolas, "Courier New", monospace`;
  ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#05070b'; ctx.fillText(str, x + 1, y + 1);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

// lantai kotak-kotak + bintik; dinding batu dengan titik biru-hijau (gaya dungeon)
function floor(r, a, b) {
  for (let ty = 0; ty < r.h / T; ty++) for (let tx = 0; tx < r.w / T; tx++) {
    rect((tx + ty) % 2 ? a : b, r.x + tx * T, r.y + ty * T, T, T);
    if (rng(r.x + tx * 31 + ty * 17) > 0.86) rect('#ffffff10', r.x + tx * T + 5, r.y + ty * T + 6, 3, 2);
  }
}
function walls(r, hot) {
  const edge = hot ? '#7fe7ea' : '#3f8f93';
  rect('#1b2a30', r.x - 8, r.y - 8, r.w + 16, 8); rect('#1b2a30', r.x - 8, r.y + r.h, r.w + 16, 8);
  rect('#1b2a30', r.x - 8, r.y, 8, r.h); rect('#1b2a30', r.x + r.w, r.y, 8, r.h);
  for (let x = r.x - 8; x < r.x + r.w + 8; x += T) { rect(edge, x + 6, r.y - 5, 4, 3); rect(edge, x + 6, r.y + r.h + 2, 4, 3); }
  for (let y = r.y; y < r.y + r.h; y += T) { rect(edge, r.x - 5, y + 6, 3, 4); rect(edge, r.x + r.w + 2, y + 6, 3, 4); }
}
function door(x, y, h) { // pintu kayu emas seperti referensi
  for (let i = 0; i < h; i += 12) { rect('#a8731f', x, y + i, 14, 10); rect('#e0a43a', x, y + i, 14, 3); }
}
function sprite(x, y, color, { bob = 0, alert = false } = {}) { // karakter blok pixel, kaki di (x,y)
  rect('#0000004d', x - 7, y - 2, 14, 4);
  rect('#2b2f3a', x - 4, y - 8, 3, 7); rect('#2b2f3a', x + 1, y - 8, 3, 7);
  rect(color, x - 6, y - 19 + bob, 12, 12);
  rect('#f2c6a0', x - 5, y - 29 + bob, 10, 10);
  rect('#2a1d14', x - 5, y - 30 + bob, 10, 3);
  rect('#111', x - 3, y - 25 + bob, 2, 2); rect('#111', x + 1, y - 25 + bob, 2, 2);
  if (alert) text('!', x, y - 36 + bob, { size: 14, color: '#fbbf24', align: 'center' });
}

function drawStatic() {
  rect('#07090d', 0, 0, 960, 540);
  // lorong + batang
  floor(HALL, '#1f252d', '#1c222a'); floor(STEM, '#1f252d', '#1c222a');
  rect('#1b2a30', HALL.x, HALL.y - 8, HALL.w, 8); rect('#1b2a30', HALL.x, HALL.y + HALL.h, STEM.x - HALL.x, 8); rect('#1b2a30', STEM.x + STEM.w, HALL.y + HALL.h, HALL.x + HALL.w - STEM.x - STEM.w, 8);
  rect('#1b2a30', STEM.x - 8, STEM.y, 8, STEM.h); rect('#1b2a30', STEM.x + STEM.w, STEM.y, 8, STEM.h);
  // Kamar 1
  floor(R1, '#242c36', '#212832'); walls(R1, hover === 'edukasiai');
  // Kamar 2 (gelap, dalam pembangunan)
  floor(R2, '#222730', '#1f242c'); walls(R2, hover === 'megaclass');
  // ruang meeting
  floor(LOUNGE, '#2a2630', '#26222c'); walls(LOUNGE, false);
  rect('#1b2a30', STEM.x - 8, LOUNGE.y - 8, 8, 8); rect('#1b2a30', STEM.x + STEM.w, LOUNGE.y - 8, 8, 8);
  rect('#2a2630', STEM.x, LOUNGE.y - 8, STEM.w, 8);
  door(R1.x + R1.w - 14, HALL.y, HALL.h); door(R2.x, HALL.y, HALL.h);
  rect('#ffffff12', STEM.x, HALL.y, STEM.w, HALL.h); rect('#fbbf2455', STEM.x + 20, HALL.y + 20, 8, 8); // pertigaan
  // meja kerja
  for (const d of DESKS) { rect('#4b3a2a', d.x, d.y, 56, 26); rect('#6b5238', d.x, d.y, 56, 5); rect('#1b2a3a', d.x + 18, d.y + 7, 20, 11); rect('#38bdf855', d.x + 20, d.y + 9, 16, 7); }
  // meja rapat bulat + kursi + 4 meja kecil
  ctx.fillStyle = '#4b3a2a'; ctx.beginPath(); ctx.arc(TABLE.x, TABLE.y, TABLE.r, 0, 7); ctx.fill();
  ctx.fillStyle = '#6b5238'; ctx.beginPath(); ctx.arc(TABLE.x, TABLE.y, TABLE.r - 6, 0, 7); ctx.fill();
  text('MEJA RAPAT', TABLE.x, TABLE.y + 4, { size: 9, color: '#cbd5e1', align: 'center' });
  for (const [dx, dy] of [[-250, -60], [-250, 10], [230, -60], [230, 10]]) { rect('#4b3a2a', TABLE.x + dx, TABLE.y + dy, 44, 22); rect('#6b5238', TABLE.x + dx, TABLE.y + dy, 44, 4); }
  // Kamar 2: peti, pita kuning-hitam, papan, lalu gelapkan
  for (const [cx, cy] of [[620, 100], [650, 112], [840, 190], [610, 200]]) { rect('#8a5a2b', cx, cy, 26, 26); rect('#b9803f', cx, cy, 26, 5); rect('#5e3b19', cx + 12, cy, 2, 26); }
  ctx.save(); ctx.beginPath(); ctx.rect(R2.x, 140, R2.w, 22); ctx.clip();
  for (let x = R2.x - 30; x < R2.x + R2.w + 30; x += 22) { ctx.fillStyle = '#f5c542'; ctx.beginPath(); ctx.moveTo(x, 162); ctx.lineTo(x + 11, 162); ctx.lineTo(x + 33, 140); ctx.lineTo(x + 22, 140); ctx.fill(); }
  ctx.restore();
  rect('#00000066', R2.x, R2.y, R2.w, R2.h);
  rect('#1b1300', R2.x + 70, R2.y + 70, 200, 40); rect('#f5c542', R2.x + 72, R2.y + 72, 196, 36);
  text('SEDANG DIBANGUN', R2.x + 170, R2.y + 96, { size: 17, color: '#1b1300', align: 'center' });
  // label ruangan + hint
  text(R1.name, R1.x + 8, R1.y + 16, { size: 12, color: '#7fe7ea' });
  text('Pasar Indonesia · aktif', R1.x + 8, R1.y + 30, { size: 10, color: '#94a3b8', bold: false });
  text(R2.name, R2.x + 8, R2.y + 16, { size: 12, color: '#f5c542' });
  text('Pasar luar negeri', R2.x + 8, R2.y + 30, { size: 10, color: '#94a3b8', bold: false });
  text(LOUNGE.name, LOUNGE.x + 10, LOUNGE.y + 16, { size: 12, color: '#cbd5e1' });
  text('lorong', HALL.x + HALL.w / 2, HALL.y + 28, { size: 10, color: '#475569', align: 'center', bold: false });
}

// ───── Aktor: agen berjalan di lorong dan pertigaan antara meja kerja (Kamar 1) dan ruang meeting ─────
const actors = new Map(); // key -> { x, y, path: [{x,y}], where: 'desk'|'lounge', a }
const HALL_Y = HALL.y + HALL.h / 2;       // garis lorong
const JUNC = { x: STEM.x + STEM.w / 2, y: HALL_Y }; // pertigaan
const deskPos = (role) => { const d = DESKS.find((x) => x.role === role) ?? DESKS[0]; return { x: d.x + 28, y: d.y + 52 }; };
const seatPos = (i, n) => { const ang = (-90 + (360 / Math.max(n, 1)) * i) * Math.PI / 180; return { x: TABLE.x + Math.cos(ang) * (TABLE.r + 40), y: TABLE.y + 14 + Math.sin(ang) * (TABLE.r + 30) }; };
const routeToLounge = (from, seat) => [{ x: from.x, y: HALL_Y }, { x: JUNC.x, y: HALL_Y }, { x: JUNC.x, y: LOUNGE.y + 24 }, seat];
const routeToDesk = (seat, to) => [{ x: JUNC.x, y: LOUNGE.y + 24 }, { x: JUNC.x, y: HALL_Y }, { x: to.x, y: HALL_Y }, to];

function syncActors() {
  const idle = agents.filter((a) => a.state === 'idle').sort((x, y) => String(x.name).localeCompare(String(y.name)));
  const keep = new Set();
  for (const a of agents) {
    const key = a.agentId ?? a.name; keep.add(key);
    const desk = deskPos(a.role);
    const want = a.state === 'idle' ? 'lounge' : 'desk';
    let ac = actors.get(key);
    if (!ac) { // pertama kali terlihat: langsung di tempatnya (tidak berjalan dari ketiadaan)
      const pos = want === 'lounge' ? seatPos(idle.indexOf(a), idle.length) : desk;
      ac = { x: pos.x, y: pos.y, path: [], where: want, a };
      actors.set(key, ac);
    }
    ac.a = a;
    const target = want === 'lounge' ? seatPos(idle.indexOf(a), idle.length) : desk;
    if (ac.where !== want) { ac.path = want === 'lounge' ? routeToLounge(ac, target) : routeToDesk(ac, target); ac.where = want; }
    else if (!ac.path.length && (Math.abs(ac.x - target.x) > 1 || Math.abs(ac.y - target.y) > 1)) { ac.x = target.x; ac.y = target.y; } // kursi bergeser karena jumlah berubah
  }
  for (const k of [...actors.keys()]) if (!keep.has(k)) actors.delete(k);
}
const walking = () => [...actors.values()].some((ac) => ac.path.length);
function step() {
  for (const ac of actors.values()) {
    let left = 16; // px per langkah
    while (left > 0 && ac.path.length) {
      const t = ac.path[0]; const dx = t.x - ac.x; const dy = t.y - ac.y; const d = Math.hypot(dx, dy);
      if (d <= left) { ac.x = t.x; ac.y = t.y; left -= d; ac.path.shift(); } else { ac.x += (dx / d) * left; ac.y += (dy / d) * left; left = 0; }
    }
  }
}

function drawAgents() {
  const busy = agents.filter((a) => a.state !== 'idle');
  // urutkan menurut y agar yang di bawah menimpa yang di atas
  for (const ac of [...actors.values()].sort((m, n) => m.y - n.y)) {
    const a = ac.a; const moving = ac.path.length > 0;
    const idle = a.state === 'idle';
    const bob = moving ? (ph ? -2 : 0) : a.state === 'working' ? (ph ? -1 : 0) : (idle && ph && String(a.name).length % 2 ? -1 : 0);
    sprite(ac.x, ac.y, ROLE_COLOR[a.role] ?? '#94a3b8', { bob, alert: a.state === 'alert' && !moving });
    text(a.name, ac.x, ac.y + 13, { size: 10, align: 'center' });
    if (!moving) {
      const act = idle ? 'istirahat' : (a.issue?.identifier ?? (a.state === 'alert' ? 'butuh manusia' : a.state));
      text(px(act, 14), ac.x, ac.y + 24, { size: 9, color: idle ? '#60a5fa' : a.state === 'working' ? '#4ade80' : '#fbbf24', align: 'center', bold: false });
    }
  }
  // HUD gaya game
  rect('#2b1d10', 12, 10, 270, 40); rect('#6b4a26', 14, 12, 266, 36);
  const nBusy = busy.length;
  text(`AGEN BEKERJA ${nBusy}/${agents.length || '–'}`, 22, 28, { size: 12, color: '#fde68a' });
  text(`ANTREAN OWNER ${owner}`, 22, 43, { size: 11, color: '#fbbf24' });
  rect(connected ? '#22c55e' : '#ef4444', 262, 22, 10, 10);
  text('klik kamar untuk masuk', 948, 24, { size: 11, color: '#94a3b8', align: 'right', bold: false });
}

function draw() {
  drawStatic();
  drawAgents();
}

const STATE_OK = new Set(['working', 'idle', 'alert', 'paused', 'error']);
async function refresh(force = false) {
  if (bld.hidden || (document.hidden && !force)) return;
  try {
    const s = await (await fetch('/api/snapshot', { cache: 'no-store' })).json();
    const m = new Map();
    for (const e of s.events ?? []) {
      if (e.type === 'agent.state' && STATE_OK.has(e.state)) m.set(e.agentId ?? e.name, e);
      if (e.type === 'owner.queue') owner = e.count ?? 0;
    }
    agents = [...m.values()]; connected = !!s.connected; syncActors();
  } catch { connected = false; }
  draw();
}
setInterval(refresh, 5000);
let tickN = 0;
setInterval(() => { if (bld.hidden || document.hidden) return; if (walking()) { step(); ph ^= 1; draw(); } else if (++tickN % 3 === 0) { ph ^= 1; draw(); } }, 150); // jalan 6-7 fps, diam ~2 fps

const at = (e) => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * 960 / b.width, (e.clientY - b.top) * 540 / b.height]; };
cv.addEventListener('mousemove', (e) => { const [x, y] = at(e); const h = inside(R1, x, y) ? 'edukasiai' : inside(R2, x, y) ? 'megaclass' : null; if (h !== hover) { hover = h; cv.style.cursor = h ? 'pointer' : 'default'; draw(); } });
cv.addEventListener('mouseleave', () => { if (hover) { hover = null; draw(); } });
cv.addEventListener('click', (e) => { const [x, y] = at(e); if (inside(R1, x, y)) show('edukasiai'); else if (inside(R2, x, y)) show('megaclass'); });

function show(id) {
  const view = VIEWS.some((v) => v.id === id) ? id : 'gedung';
  bld.hidden = view !== 'gedung';
  site.hidden = view !== 'megaclass';
  document.body.classList.toggle('room-mega', view === 'megaclass');
  document.body.classList.toggle('room-gedung', view === 'gedung');
  for (const b of nav.querySelectorAll('button')) { const on = b.dataset.room === view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  document.title = 'AI Agent Office · ' + VIEWS.find((v) => v.id === view).label.replace(/[🏢🚧]/gu, '').trim();
  set(view);
  if (view === 'gedung') { draw(); refresh(true); }
}
nav.addEventListener('click', (e) => { const b = e.target.closest('button[data-room]'); if (b) show(b.dataset.room); });
show(get() ?? 'gedung');
