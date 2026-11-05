// slop-check.mjs — pemeriksa "AI-slop" berbasis kode untuk copy dan saran visual (R-SLOP, R-KLISE-VISUAL).
// Murni: tanpa I/O. Galat berformat "slide N: [R-xx] ...". Konten lama tidak diperiksa (gerbang sama dengan content-rules-v2).
import { contentRulesApply } from './content-rules-v2.mjs';

// Frasa khas tulisan mesin / klise berbahasa Indonesia. Tiap pola: [regex, alasan singkat].
export const SLOP_PHRASES = [
  [/\bdi era (digital|modern|teknologi|disrupsi|ai)\b/i, 'pembuka klise "di era ..."'],
  [/\b(tidak|tak) dapat dipungkiri\b/i, 'frasa pengisi "tidak dapat dipungkiri"'],
  [/\bgame[- ]?changer\b|\brevolusioner\b|\bmengubah segalanya\b|\bmengguncang dunia\b|\bmenggebrak\b/i, 'klaim berlebihan tanpa bukti ("game changer", "revolusioner")'],
  [/\btahukah (kamu|anda|kalian)\b/i, 'pembuka klise "tahukah kamu"'],
  [/\bsimak (selengkapnya|ulasan|terus)\b/i, 'ajakan basa-basi "simak selengkapnya"'],
  [/\b(perlu|penting untuk) (dicatat|diingat|diketahui) bahwa\b|\bsangat penting untuk\b/i, 'hedging "perlu dicatat bahwa"'],
  [/\bmari kita (selami|bahas|simak|kupas)\b|\bmenyelami\b|\bselami\b/i, 'kata khas mesin "selami / mari kita bahas"'],
  [/\b(potensi (tak|tanpa) batas|tanpa batas|membuka potensi|unlock|unleash)\b/i, 'jargon motivasi kosong'],
  [/\b(holistik|komprehensif|krusial|seamless|robust|lanskap)\b/i, 'kosakata khas mesin (holistik, komprehensif, krusial, lanskap)'],
  [/\bsolusi (inovatif|terdepan|terbaik)\b|\bsecara signifikan\b/i, 'klaim kabur tanpa angka'],
];

const EMOJI_SLOP = /[🚀✨💡🔥🤯]/u;
const CONTRAST_FRAME = /\bbukan (sekadar|hanya)\b[^.!?]{3,70}\b(tapi|tetapi|melainkan)\b/i;
const slideText = (s) => `${s?.heading ?? ''} ${s?.body ?? ''}`;
const idx = (s, i) => s?.index ?? i + 1;

/** Galat R-SLOP untuk satu carousel.json. */
export function slopErrors(carousel, rules) {
  if (!contentRulesApply(carousel, rules)) return [];
  const slides = carousel?.slides ?? [];
  const errors = [];
  slides.forEach((s, i) => {
    const t = slideText(s);
    for (const [re, why] of SLOP_PHRASES) {
      const m = t.match(re);
      if (m) errors.push(`slide ${idx(s, i)}: [R-SLOP] ${why}: "${m[0]}"; tulis klaim spesifik dengan angka atau contoh nyata`);
    }
    if (EMOJI_SLOP.test(t)) errors.push(`slide ${idx(s, i)}: [R-SLOP] emoji klise (roket, kilau, bohlam, api); hapus`);
    if ((t.match(/!/g) ?? []).length > 1) errors.push(`slide ${idx(s, i)}: [R-SLOP] lebih dari satu tanda seru; nada berteriak terbaca seperti iklan mesin`);
  });
  const dashes = slides.reduce((n, s) => n + (slideText(s).match(/[—–]/g) ?? []).length, 0);
  if (dashes > 1) errors.push(`slide ${idx(slides[0], 0)}: [R-SLOP] tanda pisah panjang (—) dipakai ${dashes}x di satu carousel; maksimal 1`);
  const frames = slides.filter((s) => CONTRAST_FRAME.test(slideText(s)));
  if (frames.length >= 2) errors.push(`slide ${idx(frames[1], 0)}: [R-SLOP] pola "bukan sekadar X, tapi Y" muncul di ${frames.length} slide; pakai sekali saja`);
  const firsts = {};
  for (const s of slides.filter((x) => x.role !== 'cta')) {
    const w = String(s.heading ?? '').trim().split(/\s+/)[0]?.toLowerCase();
    if (w) (firsts[w] ??= []).push(s);
  }
  for (const [w, list] of Object.entries(firsts)) {
    if (list.length >= 3) errors.push(`slide ${idx(list[2], 0)}: [R-SLOP] ${list.length} judul slide diawali kata sama "${w}"; variasikan ritme`);
  }
  return errors;
}

// Klise visual pada saran visual/kueri gambar (Designer dan Copywriter tidak boleh meminta gambar generik).
export const VISUAL_CLICHES = /\b(robot (tangan|menyentuh|humanoid)|jabat tangan robot|otak (biru|neon|digital|bercahaya)|neon|futuristik|hologram|cyber|sirkuit|angka biner|binary|matrix|lampu bohlam|stock photo|ilustrasi ai generik|humanoid|gradasi ungu[- ]biru)\b/i;

/** Galat R-KLISE-VISUAL: saran visual berupa klise gambar AI. */
export function visualClicheErrors(carousel, rules) {
  if (!contentRulesApply(carousel, rules)) return [];
  const out = [];
  (carousel?.slides ?? []).forEach((s, i) => {
    const v = `${s?.visualIdea ?? ''} ${s?.imageQuery ?? ''}`;
    const m = v.match(VISUAL_CLICHES);
    if (m) out.push(`slide ${idx(s, i)}: [R-KLISE-VISUAL] saran visual klise AI ("${m[0]}"); minta tangkapan layar produk, foto sumber, atau diagram data yang nyata`);
  });
  return out;
}
