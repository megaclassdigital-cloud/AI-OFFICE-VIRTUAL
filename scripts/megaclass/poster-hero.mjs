// poster-hero.mjs — poster komersial putih-biru Mega Class (layout "putih") untuk single-design.
// Dipelajari dari referensi owner (screenshot Pinterest "desain pamflet agency", 20 Nov 2026): satu headline raksasa dua warna,
// visual hero berlapis yang menimpa bentuk lengkung, kartu UI melayang, chip layanan, tombol ajakan, bar kontak.
// Semua digambar KODE (SVG/CSS), gratis. Designer hanya memilih `hero` dari daftar HEROES; tidak menulis HTML/CSS.
// Kartu melayang HANYA berisi ikon/bentuk, tanpa teks, supaya tidak ada klaim yang tidak ada di brief.
export const HEROES = ['ponsel', 'laptop', 'grafik'];

const bars = (x, y, hs, c1, c2) => hs.map((h, i) => `<rect x="${x + i * 46}" y="${y - h}" width="30" height="${h}" rx="8" fill="${i === hs.length - 1 ? c2 : c1}"/>`).join('');

const HERO_SVG = {
  ponsel: () => `
    <g transform="rotate(8 330 330)">
      <rect x="150" y="30" width="360" height="620" rx="54" fill="#0b1f4d"/>
      <rect x="168" y="48" width="324" height="584" rx="42" fill="#f8fbff"/>
      <rect x="270" y="58" width="120" height="22" rx="11" fill="#0b1f4d"/>
      <rect x="196" y="110" width="268" height="150" rx="26" fill="url(#gB)"/>
      ${bars(226, 236, [40, 62, 90, 124], '#bfdbfe', '#fde047')}
      <circle cx="420" cy="150" r="20" fill="#ffffff" opacity=".9"/>
      <rect x="196" y="290" width="268" height="26" rx="13" fill="#dbeafe"/>
      <rect x="196" y="332" width="200" height="22" rx="11" fill="#e2e8f0"/>
      <rect x="196" y="380" width="268" height="120" rx="24" fill="#eaf2ff"/>
      <circle cx="240" cy="440" r="26" fill="#1d4ed8"/><rect x="284" y="424" width="150" height="18" rx="9" fill="#93c5fd"/><rect x="284" y="452" width="110" height="16" rx="8" fill="#bfdbfe"/>
      <rect x="196" y="530" width="268" height="62" rx="31" fill="url(#gB)"/>
    </g>`,
  laptop: () => `
    <g transform="rotate(-4 330 330)">
      <rect x="40" y="110" width="580" height="380" rx="30" fill="#0b1f4d"/>
      <rect x="58" y="128" width="544" height="344" rx="18" fill="#f8fbff"/>
      <rect x="58" y="128" width="544" height="44" rx="18" fill="#dbeafe"/>
      <circle cx="90" cy="150" r="8" fill="#60a5fa"/><circle cx="116" cy="150" r="8" fill="#93c5fd"/><circle cx="142" cy="150" r="8" fill="#bfdbfe"/>
      <rect x="90" y="200" width="250" height="26" rx="13" fill="#1d4ed8"/><rect x="90" y="242" width="200" height="18" rx="9" fill="#cbd5e1"/>
      <rect x="90" y="300" width="170" height="52" rx="26" fill="#fde047"/>
      <rect x="370" y="196" width="200" height="250" rx="24" fill="url(#gB)"/>${bars(398, 420, [50, 86, 126, 170], '#bfdbfe', '#fde047')}
      <path d="M0 500 H660 L620 534 H40 Z" fill="#93c5fd"/>
    </g>`,
  grafik: () => `
    <g>
      <rect x="60" y="80" width="540" height="500" rx="46" fill="#ffffff" stroke="#bfdbfe" stroke-width="6"/>
      <path d="M120 480 L230 380 L330 420 L470 250 L550 150" fill="none" stroke="#1d4ed8" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M470 150 H552 V232" fill="none" stroke="#06b6d4" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
      ${bars(110, 540, [60, 96, 140, 190, 250], '#dbeafe', '#fde047')}
    </g>`,
};

const FLOATS = [
  { x: 500, y: 20, rot: 8, icon: 'bolt' },
  { x: 560, y: 470, rot: -6, icon: 'chart' },
];
const FICON = {
  check: '<circle cx="36" cy="36" r="22" fill="#22c55e"/><path d="M25 37 L33 45 L48 28" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
  bolt: '<circle cx="36" cy="36" r="22" fill="#fde047"/><path d="M40 16 L26 40 H36 L32 56 L48 30 H38 Z" fill="#0b1f4d"/>',
  chart: '<circle cx="36" cy="36" r="22" fill="#06b6d4"/><path d="M24 46 L32 36 L38 41 L48 26" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
};
const floatCard = (f) => `<g transform="translate(${f.x} ${f.y}) rotate(${f.rot})"><rect width="110" height="84" rx="24" fill="#fff" filter="url(#sh)"/><g transform="translate(19 6)">${FICON[f.icon]}</g></g>`;

/** h: { esc, emphasize, fonts, iconSvg }. Mengembalikan HTML penuh. */
export function buildPosterWhiteHtml(slide, ctx, h) {
  const { W, H, config } = ctx; const s = slide.slots; const em = slide.emphasis ?? [];
  const hero = HEROES.includes(s.hero) ? s.hero : 'ponsel';
  const chips = (s.items ?? []).slice(0, 2).map((x) => `<li><i></i>${h.esc(x)}</li>`).join('');
  const wa = ctx.cta === 'wa' ? `WhatsApp ${h.esc(config.whatsapp?.display ?? '+62 898-7633-469')}` : '';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><style>${h.fonts()}
*{box-sizing:border-box;margin:0;padding:0}html,body{width:${W}px;height:${H}px;overflow:hidden}
body{font-family:'Manrope',sans-serif;position:relative;background:#f3f8ff;color:#0b1f4d}
.blob{position:absolute;right:-260px;bottom:-240px;width:1000px;height:1000px;border-radius:50%;background:linear-gradient(145deg,#2563eb 0,#1d4ed8 55%,#0b1f4d 100%)}
.ring{position:absolute;right:-120px;bottom:60px;width:620px;height:620px;border-radius:50%;border:34px solid rgba(34,211,238,.55)}
.dots{position:absolute;left:-30px;top:560px;width:360px;height:360px;background:radial-gradient(circle,rgba(29,78,216,.22) 3px,transparent 4px) 0 0/28px 28px}
.brand{position:absolute;left:64px;top:52px;display:flex;align-items:center;gap:14px;font-weight:800;font-size:28px;letter-spacing:.02em}
.brand .mc{width:52px;height:52px;border-radius:13px;background:#0b1f4d;color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:26px;letter-spacing:-.04em}
.brand .a{font-style:normal;color:#0b1f4d}.brand .b{font-style:normal;color:#2563eb}.brand .c{font-style:normal;color:#06b6d4}
.badge{position:absolute;right:56px;top:56px;background:#1d4ed8;color:#fde047;font-weight:800;font-size:34px;letter-spacing:.04em;text-transform:uppercase;padding:14px 34px;border-radius:40px;box-shadow:0 10px 24px rgba(29,78,216,.35)}
h1{font-weight:800;font-size:88px;line-height:1.0;letter-spacing:-.035em;text-transform:uppercase;color:#0b1f4d}
mark{background:linear-gradient(transparent 70%,#fde047 70%);color:#1d4ed8;padding:0 6px}
.body{width:640px;font-weight:600;font-size:36px;line-height:1.3;color:#334155}
.hero{position:absolute;left:${W - 700}px;top:${H - 770}px;width:660px;height:700px}
ul{position:absolute;left:64px;top:760px;list-style:none;display:flex;flex-direction:column;gap:18px;width:430px}
li{display:flex;align-items:center;gap:16px;background:#fff;border-radius:40px;padding:14px 26px;font-weight:800;font-size:30px;box-shadow:0 10px 26px rgba(11,31,77,.14)}
li i{flex:none;width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,#1d4ed8,#06b6d4)}
.cta{position:absolute;left:64px;bottom:150px;display:flex;align-items:center;gap:22px;background:linear-gradient(90deg,#1d4ed8,#06b6d4);color:#fff;font-weight:800;font-size:40px;letter-spacing:-.01em;padding:26px 36px 26px 44px;border-radius:70px;box-shadow:0 16px 34px rgba(29,78,216,.4);max-width:560px;line-height:1.1}
.cta b{flex:none;width:64px;height:64px;border-radius:50%;background:#fde047;color:#0b1f4d;display:flex;align-items:center;justify-content:center;font-size:38px}
.foot{position:absolute;left:64px;right:64px;bottom:52px;display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:30px;color:#0b1f4d}
.foot>span:first-child{background:#fff;border-radius:40px;padding:12px 28px;box-shadow:0 8px 20px rgba(11,31,77,.18)}.foot b{color:#1d4ed8}.foot .wa{background:#0b1f4d;color:#fff;border-radius:40px;padding:12px 28px;font-size:28px}
#safe{position:absolute;left:64px;top:170px;width:${W - 128}px;height:590px;display:flex;flex-direction:column;gap:26px}
.hero{overflow:visible}
</style></head><body><div class="blob"></div>
<div class="brand"><span class="mc">MC</span><span class="wm"><i class="a">MEGA</i> <i class="b">CLASS</i> <i class="c">DIGITAL</i></span></div>
${s.badge ? `<div class="badge">${h.esc(s.badge)}</div>` : ''}
<div id="safe"><h1>${h.emphasize(s.title ?? '', em)}</h1>${s.body ? `<p class="body">${h.emphasize(s.body, em)}</p>` : ''}</div>
<svg class="hero" viewBox="0 0 660 700" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="gB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#06b6d4"/></linearGradient><filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#0b1f4d" flood-opacity=".25"/></filter></defs><g transform="translate(50 10) scale(.9)">${HERO_SVG[hero]()}</g>${FLOATS.map(floatCard).join('')}</svg>
${chips ? `<ul>${chips}</ul>` : ''}
${s.offer ? `<div class="cta"><span>${h.esc(s.offer)}</span><b>→</b></div>` : ''}
<div class="foot"><span><b>megaclassdigital.com</b></span>${wa ? `<span class="wa">${wa}</span>` : ''}</div>
</body></html>`;
}
