// Perapian mekanis keluaran Copywriter sebelum gerbang skema. Hanya kolom SARAN yang tidak dipakai sebagai isi tayang
// (visualIdea: saran visual untuk Designer) yang dipangkas; heading/body/caption tidak pernah diubah oleh kode.
// Alasan: satu saran visual kepanjangan menolak seluruh carousel dan memicu putaran Copywriter penuh (token + waktu),
// bahkan sampai memblokir konten (EDU-256).

const VISUAL_IDEA_MAX = 160;

/** Potong di batas kata terakhir yang muat; tanpa spasi di jendela, potong keras. */
function cutAtWord(text, max) {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const sp = head.lastIndexOf(' ');
  const cut = sp >= Math.floor(max * 0.6) ? head.slice(0, sp) : head;
  return cut.replace(/[\s,;:.\-–—(]+$/u, '') + '…';
}

/** Kembalikan salinan carousel dengan visualIdea ≤ 160 karakter. fixes: daftar "slide N" yang dipangkas. */
export function trimVisualIdeas(carousel, max = VISUAL_IDEA_MAX) {
  const fixes = [];
  if (!carousel || !Array.isArray(carousel.slides)) return { data: carousel, fixes };
  const data = { ...carousel, slides: carousel.slides.map((s, i) => {
    if (s && typeof s.visualIdea === 'string' && s.visualIdea.length > max) {
      fixes.push('slide ' + (i + 1));
      return { ...s, visualIdea: cutAtWord(s.visualIdea, max) };
    }
    return s;
  }) };
  return { data, fixes };
}
