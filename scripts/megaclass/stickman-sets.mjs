// stickman-sets.mjs — pustaka latar dan properti untuk format "stickman drama" (monolog bercerita, 20 Nov 2026).
// Semua digambar KODE (SVG/CSS datar, tanpa gambar raster). Scriptwriter hanya memilih nama dari daftar di bawah; tidak menulis HTML/CSS.
export const LOKASI = ['kantor', 'kafe', 'pasar', 'rumah', 'jalan', 'toko', 'malam'];
export const PROPERTI = ['laptop', 'ponsel', 'uang', 'dokumen', 'keranjang', 'grafik', 'gembok', 'jam'];

const W = 1080; const H = 1920;
const rect = (x, y, w, h, f, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
const circ = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
const svg = (inner) => `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:0;top:0">${inner}</svg>`;
const windowPane = (x, y, w, h, sky) => rect(x, y, w, h, '#0f172a', 14) + rect(x + 12, y + 12, w - 24, h - 24, sky, 8) + rect(x + w / 2 - 4, y + 12, 8, h - 24, '#0f172a') + rect(x + 12, y + h / 2 - 4, w - 24, 8, '#0f172a');

const SET_SVG = {
  kantor: () => rect(0, 0, W, H, '#e8eefb') + rect(0, 1180, W, 740, '#c7d2e8') + windowPane(70, 260, 420, 520, '#bfe3ff') + rect(600, 330, 360, 430, '#d3dcf0', 16)
    + rect(630, 360, 300, 40, '#94a3b8', 8) + rect(630, 430, 300, 40, '#94a3b8', 8) + rect(630, 500, 300, 40, '#94a3b8', 8) + rect(620, 780, 320, 24, '#64748b', 6) + circ(900, 250, 70, '#fde68a'),
  kafe: () => rect(0, 0, W, H, '#f3e1c7') + rect(0, 1100, W, 820, '#b98a5b') + rect(60, 220, 960, 24, '#7a4e2b') + circ(220, 420, 70, '#fbbf24') + circ(540, 420, 70, '#fbbf24') + circ(860, 420, 70, '#fbbf24')
    + rect(214, 244, 12, 110, '#7a4e2b') + rect(534, 244, 12, 110, '#7a4e2b') + rect(854, 244, 12, 110, '#7a4e2b') + rect(120, 700, 260, 340, '#e2c79f', 18) + rect(700, 700, 260, 340, '#e2c79f', 18) + circ(250, 800, 40, '#a16207') + circ(830, 800, 40, '#a16207'),
  pasar: () => rect(0, 0, W, H, '#cfe8d8') + rect(0, 1150, W, 770, '#d9b98a')
    + ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#a855f7'].map((c, i) => rect(i * 180, 330, 180, 140, i % 2 ? '#fff' : c, 0) + rect(i * 180, 330, 180, 70, c)).join('')
    + rect(60, 470, 14, 560, '#7a4e2b') + rect(1006, 470, 14, 560, '#7a4e2b') + rect(120, 840, 300, 190, '#c2410c', 16) + rect(660, 840, 300, 190, '#15803d', 16)
    + [0, 1, 2, 3].map((i) => circ(170 + i * 70, 830, 34, ['#ef4444', '#f97316', '#facc15', '#ef4444'][i])).join('') + [0, 1, 2, 3].map((i) => circ(700 + i * 70, 830, 34, ['#22c55e', '#84cc16', '#16a34a', '#a3e635'][i])).join(''),
  rumah: () => rect(0, 0, W, H, '#f1e4d4') + rect(0, 1200, W, 720, '#a77b57') + rect(80, 760, 420, 300, '#b45309', 40) + rect(80, 700, 420, 140, '#d97706', 40) + windowPane(620, 260, 340, 460, '#1e3a8a')
    + circ(790, 390, 40, '#fef3c7') + rect(140, 330, 18, 360, '#6b4423') + rect(60, 280, 180, 80, '#fcd34d', 30) + rect(560, 800, 440, 24, '#8b5a2b', 8),
  jalan: () => rect(0, 0, W, 1000, '#bfe3ff') + rect(0, 1000, W, 920, '#64748b') + rect(0, 1560, W, 360, '#475569') + circ(900, 240, 90, '#fde68a')
    + rect(40, 480, 200, 560, '#94a3b8', 6) + rect(270, 360, 240, 680, '#cbd5e1', 6) + rect(540, 520, 220, 520, '#a5b4c9', 6) + rect(790, 420, 250, 620, '#b6c2d6', 6)
    + [0, 1, 2, 3, 4, 5].map((i) => rect(70 + (i % 2) * 90, 520 + Math.floor(i / 2) * 120, 56, 70, '#fef3c7', 6)).join('') + [0, 1, 2, 3, 4, 5].map((i) => rect(300 + (i % 2) * 110, 400 + Math.floor(i / 2) * 120, 60, 70, '#fef3c7', 6)).join('')
    + [0, 1, 2, 3, 4].map((i) => rect(60 + i * 220, 1330, 120, 14, '#f8fafc')).join(''),
  toko: () => rect(0, 0, W, H, '#fde9d2') + rect(0, 1180, W, 740, '#c9a27a')
    + [0, 1, 2].map((r) => rect(80, 300 + r * 250, 920, 16, '#7a4e2b') + [0, 1, 2, 3, 4, 5].map((i) => rect(110 + i * 150, 220 + r * 250, 100, 80, ['#38bdf8', '#f472b6', '#a3e635', '#fbbf24', '#818cf8', '#fb7185'][(i + r) % 6], 10)).join('')).join('')
    + rect(380, 1000, 320, 90, '#b91c1c', 14),
  malam: () => rect(0, 0, W, H, '#0b1226') + circ(860, 320, 90, '#e2e8f0') + circ(900, 300, 80, '#0b1226')
    + [[40, 700, 160, 480], [220, 560, 180, 620], [420, 760, 150, 420], [590, 520, 200, 660], [810, 660, 230, 520]].map(([x, y, w, h]) => rect(x, y, w, h, '#16244f', 4)).join('')
    + [...Array(28)].map((_, i) => rect(60 + (i % 7) * 140, 600 + Math.floor(i / 7) * 140, 34, 44, i % 3 ? '#fde68a' : '#1e3a8a', 4)).join('') + rect(0, 1200, W, 720, '#0f1b3d'),
};

export const setLayerHtml = (name) => `<div id="set_${name}" class="stkset" style="position:absolute;inset:0;opacity:${name === LOKASI[0] ? 1 : 0}">${svg(SET_SVG[name]())}</div>`;
export const allSetsHtml = () => LOKASI.map(setLayerHtml).join('');

// meja di depan tokoh (menutup tangan saat diam) + properti di atasnya
export const tableHtml = () => `<div id="stktable" style="position:absolute;left:0;top:1620px;width:${W}px;height:340px;z-index:6"><svg viewBox="0 0 ${W} 420" width="${W}" height="420" xmlns="http://www.w3.org/2000/svg">${rect(-20, 0, W + 40, 44, '#8b5a2b', 12)}${rect(-20, 36, W + 40, 400, '#6b4423')}${rect(-20, 36, W + 40, 10, '#4a2f17')}</svg></div>`;

const PROP_SVG = {
  laptop: () => `${rect(0, 0, 250, 160, '#1e293b', 12)}${rect(14, 14, 222, 128, '#38bdf8', 6)}${rect(-30, 160, 310, 22, '#94a3b8', 10)}`,
  ponsel: () => `${rect(0, 0, 130, 230, '#0f172a', 24)}${rect(12, 24, 106, 170, '#a5f3fc', 10)}${circ(65, 212, 8, '#475569')}`,
  uang: () => `${rect(0, 40, 250, 110, '#16a34a', 10)}${rect(14, 54, 222, 82, '#22c55e', 6)}${circ(125, 95, 30, '#bbf7d0')}${rect(10, 20, 250, 110, '#15803d', 10).replace('<rect', '<rect opacity=".6"')}`,
  dokumen: () => `${rect(0, 0, 190, 240, '#f8fafc', 8)}${rect(24, 36, 142, 12, '#94a3b8')}${rect(24, 72, 142, 12, '#94a3b8')}${rect(24, 108, 100, 12, '#94a3b8')}${rect(24, 190, 70, 20, '#ef4444', 4)}`,
  keranjang: () => `${rect(0, 60, 250, 120, '#b45309', 16)}${rect(20, 20, 210, 14, '#92400e', 7)}${circ(80, 56, 34, '#ef4444')}${circ(135, 48, 34, '#facc15')}${circ(185, 56, 34, '#22c55e')}`,
  grafik: () => `${rect(0, 0, 250, 190, '#f8fafc', 14)}${rect(30, 110, 36, 56, '#3b82f6')}${rect(86, 80, 36, 86, '#22d3ee')}${rect(142, 40, 36, 126, '#1d4ed8')}${rect(198, 20, 26, 146, '#22c55e')}`,
  gembok: () => `<path d="M 60 70 V 50 a 45 45 0 0 1 90 0 V 70" fill="none" stroke="#94a3b8" stroke-width="22"/>${rect(30, 70, 150, 120, '#facc15', 18)}${circ(105, 120, 16, '#92400e')}${rect(98, 124, 14, 40, '#92400e', 4)}`,
  jam: () => `${circ(100, 100, 100, '#f8fafc')}${circ(100, 100, 92, '#e2e8f0')}${rect(96, 30, 8, 74, '#0f172a', 4)}${rect(96, 96, 56, 8, '#ef4444', 4)}${circ(100, 100, 10, '#0f172a')}`,
};
const SLOTS = [{ x: 140, y: 1380 }, { x: 700, y: 1380 }];
/** Properti satu adegan: grup #pr<i> (disembunyikan sampai adegan mulai), tiap properti bergeser ke slot kiri/kanan di atas meja. */
export const propsHtml = (i, list = []) => `<div id="pr${i}" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;opacity:0;z-index:7;pointer-events:none">${(list ?? []).slice(0, 2).filter((p) => PROP_SVG[p]).map((p, k) => `<svg viewBox="0 0 280 240" width="280" height="240" style="position:absolute;left:${SLOTS[k].x}px;top:${SLOTS[k].y - 20}px;overflow:visible" xmlns="http://www.w3.org/2000/svg">${PROP_SVG[p]()}</svg>`).join('')}</div>`;
