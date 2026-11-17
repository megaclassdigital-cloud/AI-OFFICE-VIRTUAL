// uniform.js — seragam per divisi. Mewarnai ulang area baju (badan, baris 17–25 tiap frame 16x32) pada kanvas piksel asli,
// tanpa mengubah kulit, rambut, garis tepi, celana, atau sepatu. Hanya hitungan piksel sekali saat memuat (tanpa jaringan, tanpa LLM).
export const UNIFORMS = {
  // EdukasiAI: ungu merek (aksen #A78BFA), kerah/lis terang.
  edu: { base: [124, 58, 237], dark: [76, 29, 149], light: [221, 214, 254] },
  // Mega Class Digital: navy merek (#0b1f4d), lis sian (#38bdf8).
  mega: { base: [11, 31, 77], dark: [6, 18, 46], light: [56, 189, 248] },
  // Talent (Rafi, Nadia): hoodie biru Mega Class (#1d4ed8) dengan lis sian, sama dengan talent di video.
  talent: { base: [29, 78, 216], dark: [30, 58, 138], light: [34, 211, 238] },
};
const FW = 16, FH = 32, TOP = 17, BOTTOM = 25;
const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const sat = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };
const near = (a, b, d) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= d;

/** Salinan kanvas sprite (ukuran asli) dengan baju diganti warna seragam. */
export function uniformSprite(img, palette) {
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height); const d = id.data;
  // Warna kulit dan rambut (berkroma) dari bagian kepala: dikecualikan agar tangan dan rambut panjang tidak ikut berubah.
  const keep = [];
  for (let y = 0; y < TOP - 1; y++) for (let px = 0; px < FW; px++) {
    const i = (y * c.width + px) * 4; if (d[i + 3] < 128) continue;
    if (sat(d[i], d[i + 1], d[i + 2]) > 0.18) keep.push([d[i], d[i + 1], d[i + 2]]);
  }
  const uniq = []; for (const k of keep) if (!uniq.some((u) => near(u, k, 6))) uniq.push(k);
  for (let fy = 0; fy < c.height / FH; fy++) for (let fx = 0; fx < c.width / FW; fx++) {
    for (let y = TOP; y <= BOTTOM; y++) for (let px = 0; px < FW; px++) {
      const i = ((fy * FH + y) * c.width + fx * FW + px) * 4; if (d[i + 3] < 128) continue;
      const p = [d[i], d[i + 1], d[i + 2]]; const l = lum(...p);
      if (l < 0.07) continue; // garis tepi tetap
      if (uniq.some((u) => near(u, p, 28))) continue; // kulit/rambut tetap
      const t = y <= TOP + 1 && l > 0.6 ? palette.light : l < 0.3 ? palette.dark : palette.base; // kerah terang, selebihnya satu warna seragam
      d[i] = t[0]; d[i + 1] = t[1]; d[i + 2] = t[2];
    }
  }
  x.putImageData(id, 0, 0); return c;
}
