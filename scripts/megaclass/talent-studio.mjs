// talent-studio.mjs — format video "talent take dulu, lalu diselingi editan" (13 Nov 2026, owner).
// A-roll = studio 2D hidup + SATU talent (cowok atau cewek, dipilih brief) berhoodie Mega Class; B-roll = kartu buatan kode (diberi label ILUSTRASI);
// caption pil 2-3 kata; ukuran shot berganti (punch-in) bergantian dengan potongan ke kartu. Murni dan deterministik (tanpa Math.random/Date.now),
// jadi cocok untuk HyperFrames. LLM tidak menulis HTML: ia hanya mengisi storyboard (talent, shot, broll) yang divalidasi storyboard-checks.mjs.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fonts } from './render.mjs';
import { videoEnv } from './video-doctor.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TS_FILE = path.resolve(HERE, '..', '..', 'divisions', 'megaclassdigital', 'brand', 'talent-studio.json');
export const loadTalentStudio = () => JSON.parse(readFileSync(TS_FILE, 'utf8'));
export const TALENTS = ['cowok', 'cewek', 'stickman', 'mograf'];
export const SHOTS = ['wide', 'mcu', 'cu'];
import { BROLL_KINDS, MOODS, GESTURES, DATA_KINDS } from './talent-rules.mjs';
import { allSetsHtml, tableHtml, propsHtml, LOKASI as SETS } from './stickman-sets.mjs';
export { BROLL_KINDS, MOODS, GESTURES };
export const LEAD = 0.15; // narasi mulai 0,15 dtk setelah adegan (sama dengan audio-mix.mjs)
const f2 = (n) => Math.round(n * 1000) / 1000;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Mode talent-studio? (storyboard memuat adegan bertipe "talent"). */
export const isTalentStoryboard = (sb) => (sb?.scenes ?? []).some((s) => s.type === 'talent');

// ───────────────────────── desain karakter eksternal ─────────────────────────
// Karakter hasil desain (SVG di brand/talent-design/<gender>.svg) dipakai bila lolos validasi struktur;
// bila tidak ada / tidak lolos, rig bawaan di bawah dipakai sebagai cadangan (dan alasannya dicatat).
export const DESIGN_DIR = path.resolve(HERE, '..', '..', 'divisions', 'megaclassdigital', 'brand', 'talent-design');
export const designFile = (gender) => path.join(DESIGN_DIR, gender + '.svg');
const HANDS = ['rileks', 'terbuka', 'tunjuk', 'kepal'];
export const DESIGN_REQUIRED = ['torso', 'hairBack', 'hairFront', 'headg', 'browL', 'browR', 'browLw', 'browRw', 'eyeL', 'eyeR', 'eyeLm', 'eyeRm', 'pupL', 'pupR', 'smile', 'mouth',
  'armL', 'armR', 'upL', 'upR', 'foL', 'foR', 'hdL', 'hdR', ...['L', 'R'].flatMap((s) => HANDS.map((v) => `hd${s}_${v}`)),
  ...['L', 'R'].flatMap((s) => ['kaget', 'serius', 'mikir'].map((v) => `brow${s}_${v}`)), ...['L', 'R'].flatMap((s) => ['senyum', 'kaget'].map((v) => `eye${s}_${v}`)), 'smile_lebar', 'mouth_o'];
/** Periksa struktur SVG desain terhadap kontrak id renderer. Mengembalikan daftar masalah (kosong = lolos). */
export function validateTalentDesign(svg) {
  const issues = []; const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  DESIGN_REQUIRED.filter((id) => !ids.includes(id)).forEach((id) => issues.push('id hilang: ' + id));
  [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))].forEach((id) => issues.push('id ganda: ' + id));
  if (/<(image|filter|foreignObject|script|animate|animateTransform|set)\b/i.test(svg)) issues.push('elemen terlarang (raster/filter/script/animasi)');
  for (const id of ['armL', 'armR', 'upL', 'upR', 'foL', 'foR', 'hdL', 'hdR']) {
    const m = svg.match(new RegExp(`<g id="${id}"[^>]*>`)); const t = m && m[0].match(/transform="([^"]*)"/);
    if (t && !/^\s*translate\([^)]*\)\s*$/.test(t[1])) issues.push(`pivot ${id} harus hanya translate`);
  }
  if (!/viewBox="0 0 560 520"/.test(svg)) issues.push('viewBox harus 0 0 560 520');
  return issues;
}
function wrapGroup(s, id, wid) {
  const a = s.indexOf(`<g id="${id}"`); if (a < 0) throw new Error('grup tidak ada: ' + id);
  const re = /<g\b|<\/g>/g; re.lastIndex = a; let d = 0, m;
  while ((m = re.exec(s))) { d += m[0] === '</g>' ? -1 : 1; if (d === 0) { const e = m.index + 4; return s.slice(0, a) + `<g id="${wid}">` + s.slice(a, e) + '</g>' + s.slice(e); } }
  throw new Error('grup tidak tertutup: ' + id);
}
const designCache = new Map();
/** SVG desain siap pakai: palet merek (hoodie/trim) dari talent-studio.json, badan diperpanjang ke bawah (tanpa garis tepi),
 *  dibungkus hostg/headm/awL/awR yang dianimasikan skrip halaman. null bila tak ada / tak lolos. */
function designSvg(gender, c) {
  const f = designFile(gender); if (!existsSync(f) || process.env.MEGA_TALENT_RIG === 'bawaan') return null;
  const key = f + ':' + statSync(f).mtimeMs + ':' + c.hoodie + c.hoodieGelap + c.trim;
  if (designCache.has(key)) return designCache.get(key);
  let svg = readFileSync(f, 'utf8').replace(/\r/g, '');
  const bad = validateTalentDesign(svg);
  if (bad.length) { console.warn(`[talent-studio] desain ${gender}.svg tidak lolos, pakai rig bawaan: ` + bad.slice(0, 4).join('; ')); designCache.set(key, null); return null; }
  for (const [k, v] of [['hoodie', c.hoodie], ['hoodieGelap', c.hoodieGelap], ['trim', c.trim]]) svg = svg.replace(new RegExp(`(--${k}:\\s*)#[0-9a-fA-F]{3,8}`), `$1${v}`);
  // badan: desain berhenti di y=530 dengan garis tepi; tutup garis itu dan lanjutkan ke bawah (shot wide menampakkan bagian bawah frame)
  const ext = `<path d="M 87 526 L 70 900 L 490 900 L 473 526 Z" fill="var(--hoodie)"/><path d="M 87.5 528 L 70 900 M 472.5 528 L 490 900" stroke="#111827" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
  const cut = svg.indexOf('<g id="hairBack"'); svg = svg.slice(0, cut) + ext + '\n' + svg.slice(cut); // sesudah torso, di bawah rambut & lengan
  svg = wrapGroup(svg, 'headg', 'headm'); svg = wrapGroup(svg, 'armL', 'awL'); svg = wrapGroup(svg, 'armR', 'awR');
  const open = svg.match(/<svg[^>]*>/)[0]; const afterDefs = svg.indexOf('</defs>') + 7; const end = svg.lastIndexOf('</svg>');
  svg = `<svg viewBox="0 0 560 520" width="1378" height="1280" style="overflow:visible" xmlns="http://www.w3.org/2000/svg">${svg.slice(open.length, afterDefs)}<g id="hostg">${svg.slice(afterDefs, end)}</g></svg>`;
  designCache.set(key, svg); return svg;
}
export const talentHasDesign = (gender, ts = loadTalentStudio()) => !!designSvg(gender, ts.talents[gender]);

// ───────────────────────── talent (SVG) ─────────────────────────
/** Talent 2D berhoodie Mega Class. id yang dianimasikan: hostg, headg, browL, browR, eyeL, eyeR, mouth. */
export function talentSvg(gender, ts = loadTalentStudio()) {
  const c = ts.talents[gender]; if (!c) throw new Error('talent tidak dikenal: ' + gender);
  const dz = designSvg(gender, c); if (dz) return dz;
  const w = gender === 'cewek';
  const hairBack = w ? `<path d="M172 190 C140 300 150 372 200 398 C222 372 214 300 214 230Z" fill="${c.rambut}"/><path d="M388 190 C420 300 410 372 360 398 C338 372 346 300 346 230Z" fill="${c.rambut}"/><path d="M180 120 C176 70 230 44 280 44 C330 44 384 70 380 120 L380 200 L180 200Z" fill="${c.rambut}"/>` : '';
  const hairFront = w
    ? `<path d="M168 188 C150 80 236 36 296 44 C372 46 426 96 394 190 C384 142 350 112 300 108 C246 106 190 134 168 188Z" fill="${c.rambut}"/><path d="M200 120 C240 60 330 56 372 112 C320 90 262 96 200 120Z" fill="#2a1d36"/><path d="M300 108 C262 112 214 128 190 176" stroke="#7a4a3e" stroke-width="5" stroke-linecap="round" fill="none" opacity=".7"/>`
    : `<path d="M165 175 C150 70 230 38 292 44 C362 40 424 78 396 175 C380 124 340 104 290 104 C240 104 190 124 165 175Z" fill="${c.rambut}"/><path d="M196 86 C224 22 306 8 348 44 C306 40 262 52 196 86Z" fill="${c.rambut}"/>`;
  const lashes = w ? '<path d="M206 178 Q232 160 258 176 M302 176 Q328 160 354 178" stroke="#17171c" stroke-width="5" stroke-linecap="round" fill="none"/>' : '';
  const brow = w ? 7 : 10;
  const mouthLine = w ? '#a53a52' : '#9a4a36';
  return `<svg viewBox="0 0 560 520" width="1378" height="1280" style="overflow:visible" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="hdG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.hoodie}"/><stop offset="1" stop-color="${c.hoodieGelap}"/></linearGradient></defs><g id="hostg">
<rect x="238" y="290" width="84" height="100" fill="${c.kulitGelap}"/>
<path d="M20 530 C34 432 110 392 200 374 L360 374 C450 392 526 432 540 530Z" fill="url(#hdG)"/>
<path d="M200 376 C150 392 96 420 70 530 M360 376 C410 392 464 420 490 530" stroke="${c.trim}" stroke-width="5" opacity=".55" fill="none"/>
<path d="M222 372 Q280 452 338 372 L322 372 Q280 424 238 372Z" fill="${c.kulit}"/>
<path d="M196 380 C186 350 214 340 238 348 Q280 424 322 348 C346 340 374 350 364 380 C340 424 220 424 196 380Z" fill="${c.hoodieGelap}"/>
<path d="M196 380 C186 350 214 340 238 348 Q280 424 322 348 C346 340 374 350 364 380" fill="none" stroke="${c.hoodie}" stroke-width="12" stroke-linecap="round"/>
<path d="M248 392 L242 470 M312 392 L318 470" stroke="${c.trim}" stroke-width="6" stroke-linecap="round"/>
<circle cx="242" cy="474" r="7" fill="${c.trim}"/><circle cx="318" cy="474" r="7" fill="${c.trim}"/>
<g transform="translate(356 448)"><rect width="70" height="52" rx="12" fill="#0b1f4d" stroke="${c.trim}" stroke-width="3"/><text x="35" y="36" text-anchor="middle" font-family="Manrope" font-weight="800" font-size="30" fill="#ffffff">MC</text></g>
<g transform="translate(312 404)"><rect width="16" height="30" rx="6" fill="#0a0a0f"/><circle cx="8" cy="9" r="3" fill="${c.trim}"/></g>
${arms(c)}
${hairBack}
<g id="headm"><g id="headg">
<ellipse cx="174" cy="200" rx="17" ry="30" fill="${c.kulitGelap}"/><ellipse cx="386" cy="200" rx="17" ry="30" fill="${c.kulitGelap}"/>
<ellipse cx="280" cy="190" rx="106" ry="126" fill="${c.kulit}"/>
${hairFront}
<g id="browLw"><path id="browL" d="M196 150 Q228 134 264 146" stroke="${c.rambut}" stroke-width="${brow}" stroke-linecap="round" fill="none"/></g>
<g id="browRw"><path id="browR" d="M296 146 Q332 134 364 150" stroke="${c.rambut}" stroke-width="${brow}" stroke-linecap="round" fill="none"/></g>
<g transform="translate(232 192)"><g id="eyeLm"><g id="eyeL"><ellipse rx="27" ry="21" fill="#fff" stroke="#2a2a2a" stroke-width="3"/><g id="pupL"><circle r="12" cy="2" fill="#17171c"/><circle r="3.6" cx="4" cy="-3" fill="#fff"/></g></g></g></g>
<g transform="translate(328 192)"><g id="eyeRm"><g id="eyeR"><ellipse rx="27" ry="21" fill="#fff" stroke="#2a2a2a" stroke-width="3"/><g id="pupR"><circle r="12" cy="2" fill="#17171c"/><circle r="3.6" cx="4" cy="-3" fill="#fff"/></g></g></g></g>
${lashes}
<path d="M280 206 Q268 238 282 244" stroke="${c.kulitGelap}" stroke-width="5" stroke-linecap="round" fill="none"/>
<ellipse cx="206" cy="246" rx="22" ry="12" fill="#ef8f8f" opacity=".35"/><ellipse cx="354" cy="246" rx="22" ry="12" fill="#ef8f8f" opacity=".35"/>
<g transform="translate(280 262)"><defs><clipPath id="mcl"><path d="M-36 0 Q0 -6 36 0 Q34 50 0 54 Q-34 50 -36 0Z"/></clipPath></defs>
<g id="smile"><path d="M-40 -2 Q0 26 40 -2" stroke="${mouthLine}" stroke-width="6" stroke-linecap="round" fill="none"/></g>
<g id="mouth" opacity="0"><path d="M-36 0 Q0 -6 36 0 Q34 50 0 54 Q-34 50 -36 0Z" fill="#4a1520"/><g clip-path="url(#mcl)"><rect x="-34" y="-4" width="68" height="13" rx="4" fill="#fff"/><ellipse cy="50" rx="22" ry="12" fill="#e0707a"/></g><path d="M-36 0 Q0 -6 36 0 Q34 50 0 54 Q-34 50 -36 0Z" stroke="${mouthLine}" stroke-width="5" stroke-linejoin="round" fill="none"/></g></g>
</g></g></g></svg>`;
}

/** Lengan + tangan berengsel (bahu -> siku -> tangan). id: awL/awR (pembungkus: denyut), armL/armR (bahu), upL/upR (lengan atas), foL/foR (lengan bawah), hdL/hdR (tangan), idxL/idxR (telunjuk), fanL/fanR (jari terbuka).
 * Sudut diberikan dalam konvensi lengan KIRI (positif = ke luar kiri); lengan kanan dicerminkan oleh skrip halaman. */
export const SHOULDER = { L: [112, 420], R: [448, 420] }; // di garis bahu hoodie (kurva badan melewati sekitar (102,408) dan (458,408))
function arms(c) {
  const one = (sd) => {
    const [sx, sy] = SHOULDER[sd]; const th = sd === 'L' ? -1 : 1; const inner = th * -22; // sisi dalam lengan (menghadap badan)
    const skin = `fill="${c.kulit}" stroke="${c.kulitGelap}" stroke-width="2"`;
    return `<g id="aw${sd}"><g id="arm${sd}" transform="translate(${sx} ${sy})"><g id="up${sd}"><circle cx="0" cy="6" r="25" fill="${c.hoodie}"/><path d="M-26 6 L26 6 L22 96 L-22 96Z" fill="${c.hoodie}"/><path d="M${inner} 8 L${inner} 94" stroke="${c.hoodieGelap}" stroke-width="5" stroke-linecap="round" opacity=".45"/><g id="fo${sd}" transform="translate(0 96)"><circle r="23" fill="${c.hoodie}"/><path d="M-23 0 L23 0 L21 84 L-21 84Z" fill="${c.hoodie}"/><path d="M${inner} 6 L${inner * 0.9} 80" stroke="${c.hoodieGelap}" stroke-width="5" stroke-linecap="round" opacity=".45"/><rect x="-24" y="72" width="48" height="13" rx="6" fill="${c.trim}" opacity=".95"/><g id="hd${sd}" transform="translate(0 100)"><g id="fan${sd}" opacity="0">${[-38, -13, 13, 38].map((r) => `<rect x="-6.5" y="14" width="13" height="40" rx="6.5" ${skin} transform="rotate(${r})"/>`).join('')}</g><rect id="idx${sd}" x="${th * -6 - 6.5}" y="12" width="13" height="42" rx="6.5" ${skin} opacity="0" transform="rotate(${th * -16})"/><ellipse rx="25" ry="26" ${skin}/><path d="M-12 8 V24 M0 10 V27 M12 8 V24" stroke="${c.kulitGelap}" stroke-width="3" stroke-linecap="round" fill="none"/><ellipse cx="${th * 22}" cy="-2" rx="9" ry="16" ${skin} transform="rotate(${th * -20} ${th * 22} -2)"/></g></g></g></g></g>`;
  };
  return one('L') + one('R');
}

// ───────────────────────── studio (HTML) ─────────────────────────
const lcg = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function studioHtml(ts, logoUri) {
  const S = ts.studio; const rnd = lcg(7);
  const bars = [0.35, 0.5, 0.42, 0.66, 0.58, 0.82, 0.74, 0.95].map((h, i) => `<rect class="bar" x="${22 + i * 38}" y="${196 - h * 150}" width="26" height="${h * 150}" rx="5" fill="${S.layar.batang[i % 3]}"/>`).join('');
  const leaves = [-62, -38, -16, 6, 28, 50, 70].map((a, i) => `<g transform="translate(130 480) rotate(${a})"><g class="lf"><path d="M0 0 C34 -70 30 -170 0 -${210 - Math.abs(a) * 0.9} C-30 -170 -34 -70 0 0Z" fill="${S.tanaman[i % 4]}"/><path d="M0 0 L0 -${180 - Math.abs(a) * 0.8}" stroke="#1a4d24" stroke-width="3"/></g></g>`).join('');
  const dust = Array.from({ length: 16 }, () => `<i class="dust" style="left:${Math.round(rnd() * 1040)}px;top:${Math.round(300 + rnd() * 1300)}px;width:${3 + Math.round(rnd() * 5)}px;height:${3 + Math.round(rnd() * 5)}px"></i>`).join('');
  const slats = `<div id="slats"></div>`;
  return `<div id="wall"></div>${slats}<div id="rim"></div><div id="warm"></div>
 <div id="sign"><img src="${logoUri}" width="150" height="150" alt=""/><div id="signtxt">MEGA CLASS</div></div>
 <div id="mon"><svg width="322" height="212" viewBox="0 0 322 212">${bars}<path class="trend" d="M20 170 L80 140 L140 150 L200 96 L260 80 L306 40" fill="none" stroke="#ffe94a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg><div id="monglow"></div></div>
 <div id="montag"><b></b>LIVE</div>
 <div id="ring"></div>
 <svg id="plant" width="260" height="560" viewBox="0 0 260 560">${leaves}<path d="M80 480 L180 480 L168 556 L92 556Z" fill="${S.pot}"/><rect x="74" y="470" width="112" height="16" rx="6" fill="#80502f"/></svg>
 ${dust}`;
}

// ───────────────────────── B-roll ─────────────────────────
const markIn = (title, mark, id) => { const t = esc(title); if (!mark) return t; const m = esc(mark); const i = t.toLowerCase().indexOf(m.toLowerCase()); return i < 0 ? t : `${t.slice(0, i)}<mark id="${id}">${t.slice(i, i + m.length)}</mark>${t.slice(i + m.length)}`; };
export const LATAR = { terang: { bg: '#cbd5e1', ghost: '#94a3b8', dim: 'rgba(203,213,225,.35)' }, gelap: { bg: '#0f172a', ghost: '#1e293b', dim: 'rgba(2,6,23,.25)' }, biru: { bg: '#1e3a8a', ghost: '#2a4bb4', dim: 'rgba(30,58,138,.18)' }, hangat: { bg: '#fde68a', ghost: '#fbbf24', dim: 'rgba(253,230,138,.3)' } };
const ICON_SVG = {
  uang: '<circle cx="50" cy="50" r="36"/><text x="50" y="62" text-anchor="middle" font-family="Manrope" font-weight="800" font-size="34" fill="#2563eb" stroke="none">Rp</text>',
  jam: '<circle cx="50" cy="50" r="38"/><path d="M50 24 V50 L68 62"/>',
  alert: '<path d="M50 12 L92 84 H8Z"/><path d="M50 40 V62"/><circle cx="50" cy="73" r="2" fill="#2563eb"/>',
  web: '<rect x="8" y="16" width="84" height="68" rx="9"/><path d="M8 34 H92"/><circle cx="20" cy="25" r="2" fill="#2563eb"/><circle cx="30" cy="25" r="2" fill="#2563eb"/><rect x="22" y="46" width="30" height="8" rx="3"/><rect x="22" y="62" width="56" height="8" rx="3"/>',
  chat: '<path d="M12 20 H88 V68 H48 L28 86 V68 H12Z"/><path d="M28 38 H72 M28 52 H58"/>',
  keranjang: '<path d="M8 20 H24 L34 62 H78 L90 30 H28"/><circle cx="42" cy="78" r="6"/><circle cx="72" cy="78" r="6"/>',
  target: '<circle cx="50" cy="50" r="38"/><circle cx="50" cy="50" r="24"/><circle cx="50" cy="50" r="9" fill="#2563eb"/>',
  kunci: '<rect x="20" y="44" width="60" height="44" rx="9"/><path d="M32 44 V32 A18 18 0 0 1 68 32 V44"/><circle cx="50" cy="66" r="5" fill="#2563eb"/>',
  grafik: '<path d="M10 90 H92"/><rect x="18" y="56" width="14" height="34" rx="3"/><rect x="42" y="38" width="14" height="52" rx="3"/><rect x="66" y="16" width="14" height="74" rx="3"/>',
  orang: '<circle cx="50" cy="32" r="18"/><path d="M14 90 C16 62 84 62 86 90Z"/>',
};
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
/** Footage {file, host} -> {uri (data URI), host}; berkas hilang -> null (kartu tampil tanpa gambar; render sebenarnya sudah gagal lebih dulu). */
const footageUri = (ft) => {
  if (!(ft?.file && existsSync(ft.file))) return null;
  const buf = readFileSync(ft.file); const png = buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG';
  return { uri: `data:${MIME[path.extname(ft.file).toLowerCase()] ?? 'image/png'};base64,` + buf.toString('base64'), host: ft.host ?? '', w: png ? buf.readUInt32BE(16) : 0, h: png ? buf.readUInt32BE(20) : 0 };
};
/** Ukuran tampil footage: maksimal 1,7x ukuran asli (gambar kecil tidak diperbesar sampai buram) dan muat di kotak 816x430; sisanya diisi salinan buram gambar itu sendiri. */
const footSize = (ft) => { if (!ft?.w || !ft?.h) return 'width:100%;height:100%'; const k = Math.min(1.7, 816 / ft.w, 430 / ft.h); return `width:${Math.round(ft.w * k)}px;height:${Math.round(ft.h * k)}px`; };
const srcLine = (br) => (br.sumber?.nama ? `<div class="src">Sumber: ${esc(br.sumber.nama)}</div>` : '');
const ghostOf = (br) => { const w = String(br.mark || br.value || br.title || '').replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).sort((a, b) => b.length - a.length)[0] || ''; return esc(w.slice(0, 9)); };

/** HTML + potongan skrip GSAP untuk satu kartu B-roll; id unik per adegan. T = ekspresi waktu awal kartu. */
function brollBlock(i, br, ts, top, tilt, foot = null, mog = false) {
  const C = ts.broll.card; const id = 'b' + i; const tag = `<div class="tag">${C.tag}</div>`;
  let card = ''; let js = '';
  const LT = LATAR[br.latar] ?? LATAR.terang;
  const ghost = `<div class="bbig" style="color:${LT.ghost}">${ghostOf(br)}</div><div class="bdim" style="background:${LT.dim}"></div>`;
  const wrap = (inner, h, extra = '') => { const card = `<div class="bcard" id="${id}c" style="top:${mog ? Math.round(876 - h / 2) : top}px;height:${h}px;transform:rotate(${tilt}deg);${extra}">${inner}</div>`; return mog ? `<div style="position:absolute;inset:0;transform:scale(1.12);transform-origin:50% 40%">${card}</div>` : card; };
  if (br.kind === 'kartu') {
    card = wrap(`${tag}<div class="bt">${markIn(br.title, br.mark, id + 'm')}</div>${br.sub ? `<div class="bs">${esc(br.sub)}</div>` : ''}`, br.sub ? 560 : 440);
    js = `tl.from('#${id}c',{y:60,scale:.9,opacity:0,duration:.28,ease:'back.out(1.5)'},T+.02);${br.mark ? `tl.to('#${id}m',{backgroundSize:'100% 70%',duration:.5,ease:'power2.inOut'},T+.55);` : ''}`;
  } else if (br.kind === 'angka') {
    card = wrap(`${tag}<svg style="position:absolute;left:260px;top:120px" width="420" height="420" viewBox="0 0 480 480"><circle cx="240" cy="240" r="210" fill="none" stroke="#dbe3ef" stroke-width="18"/><circle id="${id}a" cx="240" cy="240" r="210" fill="none" stroke="#3b82f6" stroke-width="22" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1.2" stroke-dashoffset="1.1" transform="rotate(-90 240 240)"/></svg><div id="${id}n" class="bnum">${esc(br.value)}</div><div class="bunit">${esc(br.unit)}</div>${br.title ? `<div class="bs" style="position:absolute;left:0;width:940px;text-align:center;bottom:34px">${esc(br.title)}</div>` : ''}`, 760);
    js = `tl.from('#${id}c',{scale:.88,opacity:0,duration:.28,ease:'power3.out'},T+.02);tl.to('#${id}a',{strokeDashoffset:0,duration:1.2,ease:'none'},T+.25);tl.from('#${id}n',{scale:.4,opacity:0,duration:.35,ease:'back.out(2.2)'},T+.2);`;
  } else if (br.kind === 'daftar') {
    const items = (br.items ?? []).slice(0, 3);
    card = wrap(`${tag}<div class="bt" style="font-size:64px">${markIn(br.title, br.mark, id + 'm')}</div>${items.map((x, k) => `<div class="bi" id="${id}i${k}"><span class="dot"></span>${esc(x)}</div>`).join('')}`, 330 + items.length * 105);
    js = `tl.from('#${id}c',{y:60,opacity:0,duration:.3,ease:'power3.out'},T+.02);${br.mark ? `tl.to('#${id}m',{backgroundSize:'100% 70%',duration:.45,ease:'power2.inOut'},T+.5);` : ''}${items.map((_, k) => `tl.from('#${id}i${k}',{x:-70,opacity:0,duration:.32,ease:'power2.out'},T+.45+${k * 0.28});`).join('')}`;
  } else if (br.kind === 'pertanyaan') {
    const ch = (br.choices ?? []).slice(0, 2);
    card = wrap(`${tag}<div class="bt" style="font-size:66px">${esc(br.title)}</div>${ch.map((x, k) => `<div class="bch" id="${id}h${k}"><b>${'AB'[k]}</b>${esc(x)}</div>`).join('')}`, 420 + ch.length * 150);
    js = `tl.from('#${id}c',{y:70,opacity:0,duration:.3,ease:'power3.out'},T+.02);${ch.map((_, k) => `tl.from('#${id}h${k}',{x:${k ? 80 : -80},opacity:0,duration:.34,ease:'power2.out'},T+.5+${k * 0.25});`).join('')}tl.to('#${id}h0',{scale:1.04,duration:.3,yoyo:true,repeat:1,ease:'sine.inOut'},T+1.3);`;
  } else if (br.kind === 'ikon') {
    card = wrap(`${tag}<svg style="position:absolute;left:310px;top:100px" width="320" height="320" viewBox="0 0 100 100" fill="none" stroke="#2563eb" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" id="${id}ic">${ICON_SVG[br.icon] ?? ICON_SVG.alert}</svg><div class="bt" style="position:absolute;left:62px;right:62px;top:450px;text-align:center;font-size:68px">${markIn(br.title, br.mark, id + 'm')}</div>${br.sub ? `<div class="bs" style="position:absolute;left:62px;right:62px;top:600px;text-align:center">${esc(br.sub)}</div>` : ''}`, br.sub ? 700 : 600);
    js = `tl.from('#${id}c',{y:60,scale:.9,opacity:0,duration:.28,ease:'back.out(1.5)'},T+.02);tl.from('#${id}ic',{scale:.2,rotation:-25,transformOrigin:'50% 50%',opacity:0,duration:.5,ease:'back.out(2.2)'},T+.15);tl.to('#${id}ic',{scale:1.06,duration:.5,yoyo:true,repeat:2,ease:'sine.inOut',transformOrigin:'50% 50%'},T+.7);${br.mark ? `tl.to('#${id}m',{backgroundSize:'100% 70%',duration:.5,ease:'power2.inOut'},T+.6);` : ''}`;
  } else if (br.kind === 'mockup') {
    const it = br.items ?? []; const J = br.jenis;
    let inner = '';
    if (J === 'web') inner = `<div class="mk-web"><div class="mk-bar"><i></i><i></i><i></i><span class="mk-url">www.bisnis-anda.id</span></div><div class="mk-hero"><div class="mk-title" id="${id}t">${esc(br.title)}</div><div class="mk-btn" id="${id}b">${esc(it[0])}</div></div><div class="mk-row">${it.slice(1).map((x, k) => `<div class="mk-chip" id="${id}k${k}">${esc(x)}</div>`).join('')}</div></div>`;
    else if (J === 'chat') inner = `<div class="mk-chat"><div class="mk-head">${esc(br.title)}</div>${it.map((x, k) => `<div class="mk-bub ${k % 2 ? 'r' : 'l'}" id="${id}k${k}">${esc(x)}</div>`).join('')}</div>`;
    else if (J === 'dashboard') inner = `<div class="mk-dash"><div class="mk-side"><i></i><i></i><i></i><i></i></div><div class="mk-main"><div class="mk-head2">${esc(br.title)}</div><div class="mk-tiles">${it.map((x, k) => `<div class="mk-tile" id="${id}k${k}"><span>${esc(x)}</span><b></b></div>`).join('')}</div><svg viewBox="0 0 400 130" class="mk-line"><polyline id="${id}p" points="0,110 60,96 120,100 180,66 240,72 300,34 400,14" fill="none" stroke="#2563eb" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1 1.1" stroke-dashoffset="1.1"/></svg></div></div>`;
    else inner = `<div class="mk-phone"><div class="mk-notch"></div><div class="mk-ptitle" id="${id}t">${esc(br.title)}</div>${it.map((x, k) => `<div class="mk-prow" id="${id}k${k}"><u>&#10003;</u>${esc(x)}</div>`).join('')}</div>`;
    card = wrap(`${tag}${inner}`, J === 'ponsel' ? 860 : 700, 'padding-bottom:34px');
    js = `tl.from('#${id}c',{y:70,opacity:0,duration:.3,ease:'power3.out'},T+.02);${it.slice(0, J === 'web' ? it.length - 1 : it.length).map((_, k) => `tl.from('#${id}k${k}',{${J === 'chat' ? `x:${k % 2 ? 90 : -90},` : 'y:30,'}opacity:0,duration:.34,ease:'power2.out'},T+.4+${k * 0.42});`).join('')}${J === 'dashboard' ? `tl.to('#${id}p',{strokeDashoffset:0,duration:1.1,ease:'none'},T+.5);` : ''}${J === 'web' ? `tl.from('#${id}t',{y:24,opacity:0,duration:.3},T+.3);tl.fromTo('#${id}b',{scale:1},{scale:1.08,duration:.3,yoyo:true,repeat:1,ease:'sine.inOut'},T+1.1);` : ''}`;
  } else if (br.kind === 'grafik') {
    const vs = br.values ?? []; const mx = Math.max(...vs, 1); const n = vs.length; const W = 820; const gw = W / n;
    const bars = vs.map((v, k) => { const h = Math.max(14, (v / mx) * 300); return `<g><rect id="${id}g${k}" x="${k * gw + gw * 0.17}" y="${340 - h}" width="${gw * 0.66}" height="${h}" rx="10" fill="${k === n - 1 ? '#2563eb' : '#93b4f5'}"/><text x="${k * gw + gw / 2}" y="${330 - h}" text-anchor="middle" font-family="Manrope" font-weight="800" font-size="40" fill="#0b1f4d">${esc(String(v))}</text><text x="${k * gw + gw / 2}" y="388" text-anchor="middle" font-family="Manrope" font-weight="700" font-size="30" fill="#475569">${esc((br.items ?? [])[k] ?? '')}</text></g>`; }).join('');
    card = wrap(`${tag}<div class="bt" style="font-size:58px">${esc(br.title)}</div><svg style="margin-top:26px" width="820" height="410" viewBox="0 0 820 410">${bars}</svg>${srcLine(br)}`, 770);
    js = `tl.from('#${id}c',{y:60,opacity:0,duration:.3,ease:'power3.out'},T+.02);${vs.map((_, k) => `tl.from('#${id}g${k}',{scaleY:0,transformOrigin:'50% 100%',duration:.55,ease:'power3.out'},T+.35+${k * 0.18});`).join('')}`;
  } else if (br.kind === 'fakta') {
    card = wrap(`${tag}<div class="bt" style="font-size:56px">${esc(br.title)}</div><div id="${id}n" class="bnum" style="top:200px;font-size:210px">${esc(br.value)}</div><div class="bunit" style="top:470px">${esc(br.unit)}</div>${srcLine(br)}`, 700);
    js = `tl.from('#${id}c',{scale:.88,opacity:0,duration:.28,ease:'power3.out'},T+.02);tl.from('#${id}n',{scale:.35,opacity:0,duration:.4,ease:'back.out(2.4)'},T+.2);tl.fromTo('#${id}n',{y:0},{y:-8,duration:.5,yoyo:true,repeat:2,ease:'sine.inOut'},T+.7);`;
  } else if (br.kind === 'perbandingan') {
    card = wrap(`${tag}<div class="bt" style="font-size:58px">${esc(br.title)}</div><div class="vs"><div class="vl" id="${id}l"><u>&#10007;</u>${esc(br.left)}</div><div class="vr" id="${id}r"><u>&#10003;</u>${esc(br.right)}</div></div>`, 640);
    js = `tl.from('#${id}c',{y:60,opacity:0,duration:.3,ease:'power3.out'},T+.02);tl.from('#${id}l',{x:-120,opacity:0,duration:.36,ease:'power2.out'},T+.4);tl.from('#${id}r',{x:120,opacity:0,duration:.36,ease:'back.out(1.6)'},T+.8);`;
  } else if (br.kind === 'tangkapan') {
    const host = foot?.host || (br.url ? new URL(br.url).hostname.replace(/^www\./, '') : '');
    card = wrap(`<div class="tag">TANGKAPAN LAYAR</div><div class="shotbox"><img class="bgi" src="${foot?.uri ?? ''}" alt=""/><img id="${id}i" class="fgi" src="${foot?.uri ?? ''}" style="${footSize(foot)}" alt=""/></div><div class="bt" style="font-size:50px;margin-top:28px">${esc(br.title)}</div>${host ? `<div class="src">Sumber: ${esc(host)}</div>` : ''}`, 800);
    js = `tl.from('#${id}c',{y:60,scale:.92,opacity:0,duration:.3,ease:'back.out(1.4)'},T+.02);tl.fromTo('#${id}i',{scale:1.02},{scale:1.16,duration:3.2,ease:'none'},T+.1);`;
  } else throw new Error('jenis broll tidak dikenal: ' + br.kind);
  if (br.sumber?.nama && !['grafik', 'fakta'].includes(br.kind)) card = card.replace(/<\/div>$/, srcLine(br) + '</div>'); // angka dst.: sumber tampil di kaki kartu
  const TR = { slide: "tl.fromTo('#" + id + "',{x:1080},{x:0,duration:.24,ease:'power3.out',immediateRender:false},T);", zoom: "tl.fromTo('#" + id + "',{scale:1.2},{scale:1,duration:.32,ease:'power3.out',immediateRender:false},T);", flash: "tl.fromTo('#flash',{opacity:.9},{opacity:0,duration:.26,immediateRender:false},T);" }[br.transisi] ?? '';
  return { html: `<div class="b" id="${id}" style="background:${LT.bg}">${ghost}${card}</div>`, js: js + TR };
}

// ───────────────────────── waktu: kata, envelope mulut ─────────────────────────
const probeSec = (f) => { const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f], { env: videoEnv(), encoding: 'utf8' }); const n = Number(String(p.stdout ?? '').trim()); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Envelope amplitudo 15 Hz (0..1) dari WAV lewat ffmpeg; [] bila tak terbaca. */
export function envelopeOf(wav) {
  if (!existsSync(wav)) return [];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', wav, '-ac', '1', '-ar', '15000', '-f', 's16le', '-'], { env: videoEnv(), maxBuffer: 64 * 1024 * 1024 });
  const b = r.stdout; if (!b || b.length < 2000) return [];
  const N = Math.floor(b.length / 2); const out = [];
  for (let i = 0; i + 1000 <= N; i += 1000) { let a = 0; for (let k = 0; k < 1000; k++) { const v = b.readInt16LE((i + k) * 2); a += v * v; } out.push(Math.sqrt(a / 1000)); }
  const ref = [...out].sort((x, y) => x - y)[Math.floor(out.length * 0.95)] || 1;
  return out.map((v) => Math.min(1, v / ref)).map((v, i, a) => f2((a[i - 1] ?? v) * 0.25 + v * 0.75));
}

/** Waktu tiap adegan: mulai, panjang suara, kata (t0 relatif adegan), envelope. audioDir berisi narasi-NN.wav dari voice.narrateStoryboard. */
export function talentTiming(sb, audioDir) {
  let st = 0;
  return sb.scenes.map((s, i) => {
    const wav = audioDir ? path.join(audioDir, `narasi-${String(i + 1).padStart(2, '0')}.wav`) : null;
    const ws = String(s.caption).trim().split(/\s+/);
    const voice = wav && existsSync(wav) ? probeSec(wav) : 0;
    const v = voice || Math.min(s.seconds - 0.4, ws.length * 0.36);
    const win = Math.max(0.5, v - 0.25); const wt = ws.map((x) => x.length + 1.5); const sum = wt.reduce((a, b) => a + b, 0);
    let acc = 0; const words = ws.map((x, k) => { const t0 = LEAD + 0.05 + (acc / sum) * win; acc += wt[k]; return { x, t0: f2(t0) }; });
    const env = voice ? envelopeOf(wav) : [];
    const o = { i, start: st, dur: s.seconds, voice: v, words, env, real: !!voice }; st += s.seconds; return o;
  });
}

/** Rencana potongan per adegan: [{ts,te,ty:'A'|'B', shot|id}] (waktu absolut). Cutaway minimal ts.broll.minSeconds. */
export function planSegments(sb, timing, ts = loadTalentStudio()) {
  const segs = []; const minB = ts.broll.minSeconds;
  sb.scenes.forEach((s, i) => {
    const T = timing[i]; const d = s.data ?? {}; const end = T.start + T.dur;
    if (d.talent === 'mograf') { segs.push({ ts: f2(T.start), te: f2(end), ty: 'B', v: 'b' + i, i }); return; } // mograf: kartu mengisi seluruh adegan, tidak ada A-roll
    if (!d.broll) { segs.push({ ts: f2(T.start), te: f2(end), ty: 'A', v: d.shot, i }); return; }
    let after = Math.max(1, Math.min(d.broll.after ?? 3, T.words.length - 1));
    const cutAt = (k) => T.start + T.words[k].t0 - 0.06;
    while (after > 1 && end - cutAt(after) < minB) after--;
    const cut = cutAt(after);
    segs.push({ ts: f2(T.start), te: f2(cut), ty: 'A', v: d.shot, i }, { ts: f2(cut), te: f2(end), ty: 'B', v: 'b' + i, i });
  });
  return segs;
}

/** Efek suara otomatis (nama dari enum storyboard) untuk adegan yang belum punya sfx: whoosh saat potong ke/kembali dari kartu, pop/ding saat kartu mendarat. */
export function autoSfx(sb, timing, segs) {
  return sb.scenes.map((s, i) => {
    if (s.sfx?.length) return s.sfx;
    const T = timing[i]; const out = []; const b = segs.find((x) => x.i === i && x.ty === 'B');
    if (i > 0 && segs.some((x) => x.i === i - 1 && x.ty === 'B')) out.push({ name: 'whoosh', at: 0.02 });
    if (b) { out.push({ name: 'whoosh', at: f2(Math.max(0, b.ts - T.start - 0.02)) }); out.push({ name: DATA_KINDS.includes(s.data.broll.kind) ? 'ding' : 'pop', at: f2(b.ts - T.start + 0.4) }); }
    return out.slice(0, 4);
  });
}

// ───────────────────────── halaman ─────────────────────────
const CSS = (ts) => {
  const S = ts.studio; const C = ts.broll.card; const P = ts.caption;
  return `*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1920px;overflow:hidden;background:#020617}
#root{position:relative;width:1080px;height:1920px;overflow:hidden;background:#020617;font-family:Manrope,sans-serif}
#drift,#aroll{position:absolute;inset:0}
#aroll{transform-origin:50% 42%}
#wall{position:absolute;inset:0;background:radial-gradient(circle at 50% 34%,${S.dinding[0]} 0,${S.dinding[1]} 58%,${S.dinding[2]} 100%)}
#slats{position:absolute;left:560px;top:0;width:520px;height:1500px;opacity:.9;background:repeating-linear-gradient(90deg,${S.panel} 0 34px,rgba(2,6,23,.55) 34px 40px);-webkit-mask-image:linear-gradient(90deg,transparent,#000 38%);mask-image:linear-gradient(90deg,transparent,#000 38%)}
#rim{position:absolute;left:0;top:300px;width:300px;height:1300px;background:linear-gradient(90deg,${S.lampuDingin},rgba(34,211,238,0))}
#warm{position:absolute;left:520px;top:-140px;width:900px;height:900px;border-radius:50%;background:radial-gradient(circle,${S.lampuHangat} 0,rgba(255,190,110,0) 68%)}
#sign{position:absolute;left:640px;top:190px;width:300px;display:flex;flex-direction:column;align-items:center;gap:10px;filter:drop-shadow(0 0 22px ${S.neon})}
#sign img{width:112px;height:112px;border-radius:24px;opacity:.95}
#signtxt{font:800 26px Manrope;letter-spacing:5px;white-space:nowrap;color:${S.neonSoft};text-shadow:0 0 14px ${S.neon},0 0 34px ${S.neon}}
#mon{position:absolute;left:50px;top:190px;width:350px;height:240px;border:14px solid #05070f;border-radius:14px;background:${S.layar.bg};overflow:hidden;box-shadow:0 0 90px rgba(59,130,246,.55),0 0 26px rgba(34,211,238,.45)}
#mon svg{position:absolute;left:0;top:0}
#monglow{position:absolute;inset:0;background:radial-gradient(circle at 50% 100%,rgba(34,211,238,.35),rgba(34,211,238,0) 70%)}
#montag{position:absolute;left:66px;top:206px;font:800 20px Manrope;color:#fca5a5;letter-spacing:3px;z-index:3;display:flex;align-items:center;gap:10px}
#montag b{width:14px;height:14px;border-radius:50%;background:${S.layar.live};display:block}
#ring{position:absolute;left:760px;top:520px;width:230px;height:230px;border-radius:50%;border:16px solid #e2e8f0;box-shadow:0 0 70px rgba(255,236,200,.55),inset 0 0 26px rgba(255,236,200,.5);opacity:.85}
#plant{position:absolute;left:810px;top:700px}
#hostw svg{overflow:visible}
.dust{position:absolute;border-radius:50%;background:rgba(190,235,255,.65);display:block}
#hostw{position:absolute;left:-149px;top:330px;width:1378px;height:1280px}
#hoodext{position:absolute;left:-200px;top:1590px;width:1480px;height:1200px;background:linear-gradient(${ts.talents.cowok.hoodieGelap},#172554)} /* lanjutan badan: MULAI dari warna dasar SVG (hoodieGelap) agar tak ada garis tegas di shot wide */
.b{position:absolute;inset:0;z-index:10;opacity:0;background:${ts.broll.backdrop[0]};overflow:hidden}
.bbig{position:absolute;left:-60px;top:560px;font:800 560px Manrope;color:#94a3b8;filter:blur(18px);opacity:.8;white-space:nowrap;text-transform:uppercase;letter-spacing:-20px}
.bdim{position:absolute;inset:0;background:rgba(203,213,225,.35)}
.bcard{position:absolute;left:70px;width:940px;background:${C.bg};border-radius:26px;box-shadow:0 40px 100px rgba(2,6,23,.45),0 8px 20px rgba(2,6,23,.22);padding:56px 62px;border-top:8px solid #3b82f6}
.shotbox{position:relative;margin-top:26px;height:430px;overflow:hidden;border-radius:16px;background:#e2e8f0;border:2px solid #cbd5e1;display:flex;align-items:center;justify-content:center}.shotbox .bgi{position:absolute;left:-40px;top:-40px;width:calc(100% + 80px);height:calc(100% + 80px);object-fit:cover;filter:blur(28px) brightness(.88)}.shotbox .fgi{position:relative;object-fit:contain;display:block;border-radius:6px;box-shadow:0 10px 34px rgba(2,6,23,.35);transform-origin:50% 50%}
.tag{font:800 22px Manrope;letter-spacing:4px;color:${C.muted};text-transform:uppercase}
.bt{font:800 76px/1.12 Manrope;color:${C.text};margin-top:30px;letter-spacing:-2px}
.bs{font:600 38px/1.3 Manrope;color:${C.muted};margin-top:28px}
.bnum{position:absolute;left:0;width:940px;text-align:center;top:210px;font:800 230px/1 Manrope;color:${C.text};letter-spacing:-8px}
.bunit{position:absolute;left:0;width:940px;text-align:center;top:560px;font:800 50px Manrope;color:#2563eb;letter-spacing:4px;text-transform:uppercase}
.bi{display:flex;align-items:center;font:800 52px Manrope;color:${C.text};margin-top:30px;letter-spacing:-1px}
.dot{width:26px;height:26px;border-radius:50%;background:#22d3ee;margin-right:26px;flex:none}
.bch{display:flex;align-items:center;margin-top:34px;padding:26px 32px;border-radius:22px;background:#e8eefb;font:800 50px Manrope;color:${C.text}}
.bch b{width:76px;height:76px;border-radius:20px;background:#2563eb;color:#fff;display:flex;align-items:center;justify-content:center;margin-right:28px;font:800 44px Manrope}
.src{position:absolute;left:62px;right:62px;bottom:24px;font:700 27px Manrope;color:${C.muted};padding-top:12px;border-top:2px solid #e2e8f0}
.mk-web,.mk-chat,.mk-dash,.mk-phone{margin-top:28px;border:3px solid #cbd5e1;border-radius:20px;background:#fff;overflow:hidden}
.mk-bar{display:flex;align-items:center;gap:10px;padding:16px 22px;background:#e8eefb}.mk-bar i{width:16px;height:16px;border-radius:50%;background:#94a3b8;display:block}.mk-url{margin-left:18px;background:#fff;border-radius:14px;padding:8px 24px;font:700 26px Manrope;color:#64748b;flex:1}
.mk-hero{padding:50px 46px 40px;background:linear-gradient(135deg,#1d4ed8,#22d3ee)}.mk-title{font:800 54px/1.12 Manrope;color:#fff;letter-spacing:-1px}.mk-btn{display:inline-block;margin-top:30px;background:#ffe94a;color:#0b1f4d;font:800 34px Manrope;padding:16px 34px;border-radius:16px}
.mk-row{display:flex;gap:18px;padding:28px 36px}.mk-chip{flex:1;background:#e8eefb;color:${C.text};font:800 32px Manrope;padding:26px 20px;border-radius:16px;text-align:center}
.mk-chat{background:#f1f5f9;padding-bottom:26px}.mk-head{background:#2563eb;color:#fff;font:800 36px Manrope;padding:22px 30px}.mk-bub{max-width:640px;margin:24px 30px 0;padding:22px 28px;border-radius:26px;font:700 34px/1.25 Manrope}.mk-bub.l{background:#fff;color:${C.text};border-bottom-left-radius:6px}.mk-bub.r{background:#2563eb;color:#fff;margin-left:auto;border-bottom-right-radius:6px}
.mk-dash{display:flex;min-height:430px}.mk-side{width:90px;background:#0b1f4d;padding:30px 0;display:flex;flex-direction:column;align-items:center;gap:26px}.mk-side i{width:34px;height:34px;border-radius:10px;background:#3b82f6;display:block;opacity:.8}.mk-main{flex:1;padding:24px 30px}.mk-head2{font:800 38px Manrope;color:${C.text}}.mk-tiles{display:flex;gap:16px;margin-top:20px}.mk-tile{flex:1;background:#e8eefb;border-radius:14px;padding:16px;font:700 24px Manrope;color:#475569}.mk-tile b{display:block;margin-top:12px;height:14px;width:70%;border-radius:7px;background:#3b82f6}.mk-line{width:100%;margin-top:18px}
.mk-phone{width:430px;margin:26px auto 0;border:10px solid #0b1f4d;border-radius:46px;padding:0 0 30px;background:#fff}.mk-notch{width:120px;height:20px;background:#0b1f4d;border-radius:0 0 14px 14px;margin:0 auto}.mk-ptitle{font:800 42px/1.15 Manrope;color:${C.text};padding:30px 28px 10px}.mk-prow{display:flex;align-items:center;font:700 32px Manrope;color:${C.text};padding:16px 28px}.mk-prow u{text-decoration:none;width:44px;height:44px;border-radius:50%;background:#22d3ee;color:#0b1f4d;display:flex;align-items:center;justify-content:center;margin-right:18px;font:800 28px Manrope}
.vs{display:flex;gap:26px;margin-top:40px}.vl,.vr{flex:1;border-radius:22px;padding:44px 30px;font:800 44px/1.2 Manrope;text-align:center}.vl{background:#e2e8f0;color:#64748b}.vr{background:#2563eb;color:#fff}.vl u,.vr u{display:block;text-decoration:none;font:800 90px/1 Manrope;margin-bottom:18px}.vl u{color:#ef4444}.vr u{color:#ffe94a}
#flash{position:absolute;inset:0;z-index:40;background:#fff;opacity:0;pointer-events:none}
mark{background:linear-gradient(${C.marker},${C.marker}) 0 88%/0% 70% no-repeat;color:inherit}
#caps{position:absolute;left:0;right:0;top:${ts.penempatan.captionTop}px;height:140px;z-index:30;pointer-events:none}
.cw{position:absolute;left:0;right:0;top:0;display:flex;justify-content:center;opacity:0}
.pill{font:${P.weight} ${P.size}px Manrope;color:${P.text};background:${P.bg};border-radius:22px;padding:18px 38px;white-space:nowrap;letter-spacing:-1px}
.pill.em{color:${P.emphasis}}
#brand{position:absolute;left:44px;top:84px;z-index:28;display:flex;align-items:center;gap:12px;font:800 24px Manrope;letter-spacing:4px;color:#e2e8f0;background:rgba(2,6,23,.55);padding:12px 22px;border-radius:30px}
#brand i{width:14px;height:14px;border-radius:50%;background:${S.neon};display:block;box-shadow:0 0 14px ${S.neon}}
#cta{position:absolute;left:0;right:0;top:150px;display:flex;justify-content:center;z-index:29;opacity:0}
#cta div{font:800 40px Manrope;color:#0b1f4d;background:#ffe94a;border-radius:40px;padding:16px 44px;letter-spacing:1px}
#vig{position:absolute;inset:0;z-index:25;pointer-events:none;background:radial-gradient(circle at 50% 45%,rgba(0,0,0,0) 55%,rgba(0,0,0,.45) 100%)}`;
};

/**
 * HTML HyperFrames untuk storyboard talent-studio. timing dari talentTiming(); gsapJs dari hf-compose.gsapSource().
 * cta: { site } bila butir BOFU (kode memasang situs di adegan terakhir).
 */
export function buildTalentPage(sb, timing, gsapJs, { cta = null, logoPng = null, footage = {} } = {}) {
  const ts = loadTalentStudio(); const TOTAL = timing.reduce((a, t) => a + t.dur, 0);
  const gender = sb.scenes[0].data.talent; const MOG = gender === 'mograf'; const STK = gender === 'stickman'; const EXT = MOG ? false : talentHasDesign(gender, ts);
  const segs = planSegments(sb, timing, ts);
  const logoUri = logoPng && existsSync(logoPng) ? 'data:image/png;base64,' + readFileSync(logoPng).toString('base64') : '';
  const P = ts.penempatan;
  // caption pil: chunk 2-3 kata per adegan
  const chunks = [];
  sb.scenes.forEach((s, i) => {
    const T = timing[i]; const ws = T.words; const hl = (s.highlight ?? []).map((h) => h.toLowerCase());
    let k = 0; const first = chunks.length;
    while (k < ws.length) { let n = 1; let len = ws[k].x.length; while (k + n < ws.length && n < ts.caption.maxWords && len + ws[k + n].x.length < ts.caption.maxChars && !/[,.?]$/.test(ws[k + n - 1].x)) { len += ws[k + n].x.length; n++; } chunks.push({ i, a: k, n, t0: f2(T.start + ws[k].t0) }); k += n; }
    chunks.slice(first).forEach((c, j, arr) => { c.t1 = f2(arr[j + 1] ? arr[j + 1].t0 - 0.02 : T.start + T.dur - 0.04); const words = ws.slice(c.a, c.a + c.n).map((w) => w.x.replace(/[,.?!]$/g, '')); c.text = words.join(' ').toLowerCase(); c.emph = words.some((w) => hl.includes(w.toLowerCase())); });
  });
  const capHtml = chunks.map((c, j) => `<div class="cw" id="cp${j}"><div class="pill${c.emph ? ' em' : ''}">${esc(c.text)}</div></div>`).join('');
  const brolls = sb.scenes.map((s, i) => (s.data.broll ? brollBlock(i, s.data.broll, ts, P.cardTop[i % P.cardTop.length], P.cardTilt[i % P.cardTilt.length], footageUri(footage?.[i]), MOG) : null));
  const brollHtml = brolls.filter(Boolean).map((b) => b.html).join('');
  const brollJs = brolls.map((b, i) => (b ? `(function(){var T=TB[${i}];${b.js}})();` : '')).join('');
  const TB = segs.reduce((o, s) => (s.ty === 'B' ? (o[s.i] = s.ts, o) : o), {});
  const TBarr = sb.scenes.map((_, i) => TB[i] ?? 0);
  const MG = { netral: 1, senyum: 1, kaget: 1.28, serius: 0.85, mikir: 0.9, antusias: 1.12 };
  const sceneAt = (t) => { let k = 0; timing.forEach((T, i) => { if (t >= T.start - 1e-6) k = i; }); return k; };
  const MO = sb.scenes.map((x) => x.data.mood ?? 'netral'); const GE = sb.scenes.map((x) => x.data.gesture ?? 'diam'); const ST = timing.map((T) => f2(T.start));
  const ENV = []; timing.forEach((T) => { T.env.forEach((v, k) => { const t = f2(T.start + LEAD + k / 15); if (t < T.start + T.dur) ENV.push([t, f2(Math.min(1, v * (MG[MO[sceneAt(t)]] ?? 1))), sceneAt(t)]); }); if (!T.env.length) T.words.forEach((w) => { ENV.push([f2(T.start + w.t0), 0.8 * (MG[MO[T.i]] ?? 1), T.i], [f2(T.start + w.t0 + 0.14), 0.15, T.i]); }); });
  const EMW = []; sb.scenes.forEach((s, i) => { const hl = (s.highlight ?? []).map((h) => h.toLowerCase()); timing[i].words.forEach((w) => { if (hl.includes(w.x.replace(/[,.?!]$/g, '').toLowerCase())) EMW.push(f2(timing[i].start + w.t0)); }); });
  const last = sb.scenes.length - 1; const ctaT = f2(timing[last].start + Math.max(0.4, timing[last].dur - 2.4));
  const data = { MO, GE, ST, TOTAL, SEG: segs, CH: chunks.map((c) => ({ t0: c.t0, t1: c.t1 })), ENV, EMW, TB: TBarr, CAM: ts.shot, OX: P.originX, ctaT, cta: !!cta, ext: EXT, ...(STK ? { LOK: sb.scenes.map((x) => x.data.lokasi ?? SETS[0]), SETS, PRN: sb.scenes.map((x) => (x.data.properti ?? []).length) } : {}) };
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=1080, height=1920"><style>${fonts()}${CSS(ts)}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1080" data-height="1920">
<div id="drift"><div id="aroll">${MOG ? '<div id="wall"></div>' : STK ? `${allSetsHtml()}<div id="hostw" style="z-index:3">${talentSvg(gender, ts)}</div>${tableHtml()}${sb.scenes.map((x, i) => propsHtml(i, x.data.properti)).join('')}` : `${studioHtml(ts, logoUri)}${EXT ? '' : '<div id="hoodext"></div>'}<div id="hostw">${talentSvg(gender, ts)}</div>`}</div></div>
${brollHtml}
<div id="brand"><i></i>MEGA CLASS DIGITAL</div>
${cta ? `<div id="cta"><div>${esc(cta.site)}</div></div>` : ''}
<div id="caps">${capHtml}</div>
<div id="vig"></div><div id="flash"></div>
</div>
<script>${gsapJs.replace(/<\/script>/gi, '<\\/script>')}</script>
<script>
(function(){
var D=${JSON.stringify(data)}; var TOTAL=D.TOTAL; var TB=D.TB;
var tl=gsap.timeline({paused:true});
D.SEG.forEach(function(s){
  if(s.ty==='A'){ tl.set('#aroll',{scale:D.CAM[s.v],transformOrigin:D.OX[s.i%D.OX.length]+' 42%'},s.ts); tl.to('#aroll',{scale:D.CAM[s.v]*1.035,duration:Math.max(.2,s.te-s.ts),ease:'none'},s.ts+.001); }
  else { tl.set('#'+s.v,{opacity:1},s.ts); tl.set('#'+s.v,{opacity:0},s.te); }
});
${brollJs}
if(D.LOK){ D.LOK.forEach(function(l,i){ var t=D.ST[i], te=i+1<D.ST.length?D.ST[i+1]:TOTAL, prev=i?D.LOK[i-1]:null; if(i===0||l!==prev){ tl.set('#set_'+l,{zIndex:(i%2)+1},t); tl.fromTo('#set_'+l,{opacity:i?0:1},{opacity:1,duration:i?.22:.01},t); if(prev) tl.set('#set_'+prev,{opacity:0},t+.23); }
  if(D.PRN[i]){ tl.fromTo('#pr'+i,{opacity:0,y:46},{opacity:1,y:0,duration:.32,ease:'back.out(1.8)'},t+.08); tl.set('#pr'+i,{opacity:0},te-.02); } }); }
if(D.LOK){ D.ST.forEach(function(t,i){ tl.fromTo('#hostg',{y:-26},{y:0,duration:.34,ease:'bounce.out',immediateRender:false},t+.02); }); }
D.CH.forEach(function(c,j){ tl.set('#cp'+j,{opacity:1},c.t0); tl.fromTo('#cp'+j+' .pill',{scale:.88,y:14},{scale:1,y:0,duration:.1,ease:'back.out(2)'},c.t0); tl.set('#cp'+j,{opacity:0},c.t1); });
var IDLEV={senyum:'smile_lebar',antusias:'smile_lebar',kaget:'mouth_o'}; var IDLES=['smile','smile_lebar','mouth_o'];
D.ENV.forEach(function(e){ if(e[0]>TOTAL) return; var o=Math.min(1,e[1]*1.05); var idle=D.ext?(IDLEV[D.MO[e[2]]]||'smile'):'smile'; if(e[1]<.12){ tl.set('#mouth',{opacity:0},e[0]); IDLES.forEach(function(z){ if(D.ext||z==='smile') tl.set('#'+z,{opacity:z===idle?1:0},e[0]); }); } else { IDLES.forEach(function(z){ if(D.ext||z==='smile') tl.set('#'+z,{opacity:0},e[0]); }); tl.set('#mouth',{opacity:1,scaleY:Math.max(.3,o),scaleX:1-.1*o,transformOrigin:'50% 0%'},e[0]); } });
for(var b=0.9;b<TOTAL;b+=3.7){ tl.to('#eyeL,#eyeR',{scaleY:.08,duration:.07,transformOrigin:'50% 50%',ease:'power1.in'},b); tl.to('#eyeL,#eyeR',{scaleY:1,duration:.09,ease:'power1.out'},b+.08); }
var MOODS={netral:{bl:[0,0],br:[0,0],ey:[1,1],pu:[0,0],sm:[1,1],hd:[0,0,0]},senyum:{bl:[-3,0],br:[-3,0],ey:[1,.86],pu:[0,0],sm:[1.1,1.45],hd:[0,-2,1.5]},kaget:{bl:[-24,0],br:[-24,0],ey:[1.16,1.18],pu:[0,0],sm:[.8,.5],hd:[0,-8,0]},serius:{bl:[5,9],br:[5,-9],ey:[1,.8],pu:[0,2],sm:[.9,.15],hd:[0,5,0]},mikir:{bl:[-19,-6],br:[3,3],ey:[1,1],pu:[9,-7],sm:[.7,.35],hd:[0,0,-4.5]},antusias:{bl:[-13,0],br:[-13,0],ey:[1.04,1.1],pu:[0,0],sm:[1.15,1.7],hd:[0,-4,1]}};
var MOODSX={netral:{bl:[0,0],br:[0,0],ey:[1,1],pu:[0,0],sm:[1,1],hd:[0,0,0]},senyum:{bl:[-2,0],br:[-2,0],ey:[1,.95],pu:[0,0],sm:[1,1],hd:[0,-2,1.5]},kaget:{bl:[-6,0],br:[-6,0],ey:[1,1],pu:[0,0],sm:[1,1],hd:[0,-8,0]},serius:{bl:[2,0],br:[2,0],ey:[1,.92],pu:[0,2],sm:[1,1],hd:[0,5,0]},mikir:{bl:[0,0],br:[0,0],ey:[1,1],pu:[9,-7],sm:[1,1],hd:[0,0,-4.5]},antusias:{bl:[-4,0],br:[-4,0],ey:[1,1.04],pu:[0,0],sm:[1,1],hd:[0,-4,1]}};
var VARM={kaget:{b:'kaget',e:'kaget'},serius:{b:'serius'},mikir:{b:'mikir'}};
D.MO.forEach(function(m,i){ var P=(D.ext?MOODSX:MOODS)[m]||MOODS.netral,t=D.ST[i],d=i?.28:.01;
  if(D.ext){ var V=VARM[m]||{}; ['L','R'].forEach(function(s){ ['kaget','serius','mikir'].forEach(function(v){ tl.set('#brow'+s+'_'+v,{opacity:V.b===v?1:0},t); }); tl.set('#brow'+s,{opacity:V.b?0:1},t); ['senyum','kaget'].forEach(function(v){ tl.set('#eye'+s+'_'+v,{opacity:V.e===v?1:0},t); }); tl.set('#eye'+s,{opacity:V.e?0:1},t); }); } tl.to('#browLw',{y:P.bl[0],rotation:P.bl[1],svgOrigin:'230 142',duration:d,ease:'power2.out'},t); tl.to('#browRw',{y:P.br[0],rotation:P.br[1],svgOrigin:'330 142',duration:d,ease:'power2.out'},t); tl.to('#eyeLm,#eyeRm',{scaleX:P.ey[0],scaleY:P.ey[1],transformOrigin:'50% 50%',duration:d,ease:'power2.out'},t); tl.to('#pupL,#pupR',{x:P.pu[0],y:P.pu[1],duration:d+.1,ease:'power2.out'},t); tl.to('#smile',{scaleX:P.sm[0],scaleY:P.sm[1],transformOrigin:'50% 50%',duration:d,ease:'power2.out'},t); tl.to('#headm',{x:P.hd[0],y:P.hd[1],rotation:P.hd[2],svgOrigin:'280 380',duration:d+.1,ease:'power2.out'},t); });
var POSE={diam:{L:[4,2],R:[4,2]},tunjuk:{L:[4,2],R:[-14,150,'tunjuk']},buka:{L:[16,-135,'terbuka'],R:[16,-135,'terbuka']},tegas:{L:[10,-150,'kepal'],R:[10,-150,'kepal']},dada:{L:[4,2],R:[-20,-105]},angguk:{L:[4,2],R:[4,2]}};
var HANDV=['rileks','terbuka','tunjuk','kepal'];
function hand(sd,h,t){ if(D.ext){ HANDV.forEach(function(v){ tl.to('#hd'+sd+'_'+v,{opacity:v===h?1:0,duration:.12},t); }); } else { tl.to('#fan'+sd,{opacity:h==='terbuka'?1:0,duration:.12},t); tl.to('#idx'+sd,{opacity:h==='tunjuk'?1:0,duration:.12},t); } }
D.GE.forEach(function(g,i){ var P=POSE[g]||POSE.diam,t=D.ST[i]+.08,d=i?.42:.01; ['L','R'].forEach(function(sd){ var q=P[sd],k=sd==='L'?1:-1; tl.to('#up'+sd,{rotation:q[0]*k,duration:d,ease:'power2.out'},t); tl.to('#fo'+sd,{rotation:q[1]*k,duration:d,ease:'power2.out'},t); hand(sd,q[2]||'rileks',t+.12); if(g==='angguk'){ tl.to('#headm',{y:7,duration:.14,yoyo:true,repeat:3,ease:'sine.inOut'},D.ST[i]+.3); } }); });
['L','R'].forEach(function(sd,k){ var d=2.4+.3*k; tl.fromTo('#aw'+sd,{rotation:-1.4,svgOrigin:(sd==='L'?'112 420':'448 420')},{rotation:1.4,svgOrigin:(sd==='L'?'112 420':'448 420'),duration:d,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/d)-1},0); });
D.EMW.forEach(function(t){ ['L','R'].forEach(function(sd){ tl.fromTo('#aw'+sd,{y:0},{y:-9,duration:.12,ease:'power2.out',yoyo:true,repeat:1,immediateRender:false},Math.max(0,t-.04)); }); });
var BRS=D.ext?'#browL,#browR,#browL_kaget,#browR_kaget,#browL_serius,#browR_serius,#browL_mikir,#browR_mikir':'#browL,#browR'; var BRY=D.ext?-8:-14;
D.EMW.forEach(function(t){ tl.to(BRS,{y:BRY,duration:.12,ease:'power2.out'},Math.max(0,t-.05)); tl.to(BRS,{y:0,duration:.35,ease:'power2.inOut'},t+.5); tl.to('#headg',{rotation:2.2,y:-8,transformOrigin:'50% 100%',duration:.18,ease:'power2.out'},Math.max(0,t-.05)); tl.to('#headg',{rotation:-1.2,y:0,duration:.5,ease:'sine.inOut'},t+.15); });
tl.fromTo('#hostg',{y:0},{y:9,duration:1.45,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/1.45)-1},0);
tl.fromTo('#hostg',{rotation:-.5,transformOrigin:'50% 100%'},{rotation:.5,duration:2.6,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/2.6)-1},0);
tl.fromTo('#drift',{rotation:-.35,x:-5},{rotation:.35,x:5,duration:3.3,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/3.3)-1},0);
document.querySelectorAll('.bar').forEach(function(el,i){ var d=.9+.13*i; tl.to(el,{scaleY:.55+.07*(i%4),transformOrigin:'50% 100%',duration:d,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/d)-1},.05*i); });
tl.fromTo('.trend',{opacity:.55},{opacity:1,duration:.8,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/.8)-1},0);
tl.fromTo('#montag b',{opacity:1},{opacity:.2,duration:.6,ease:'steps(1)',yoyo:true,repeat:Math.ceil(TOTAL/.6)-1},0);
tl.fromTo('#sign',{opacity:.82},{opacity:1,duration:1.7,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/1.7)-1},0);
tl.to('#monglow',{opacity:.45,duration:.9,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/.9)-1},0);
document.querySelectorAll('.lf').forEach(function(el,i){ var d=2.2+.25*i; tl.to(el,{rotation:(i%2?5:-5),transformOrigin:'0% 100%',duration:d,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/d)-1},.15*i); });
document.querySelectorAll('.dust').forEach(function(el,i){ var d=7+i%5; tl.to(el,{y:-420,x:(i%2?60:-60),opacity:.15,duration:d,ease:'sine.inOut',repeat:Math.ceil(TOTAL/d)-1},i*.1); });
tl.to('#warm',{x:-40,y:30,duration:6,ease:'sine.inOut',yoyo:true,repeat:Math.ceil(TOTAL/6)-1},0);
if(D.cta){ tl.set('#cta',{opacity:1},D.ctaT); tl.from('#cta div',{y:-40,scale:.85,opacity:0,duration:.35,ease:'back.out(1.8)'},D.ctaT); }
window.__timelines=window.__timelines||{}; window.__timelines['main']=tl;
})();
</script></body></html>`;
}

export { esc as _esc };
