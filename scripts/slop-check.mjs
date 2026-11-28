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

// ───── Mega Class: anti AI-slop untuk brief Scriptwriter (hook, story, narasi, teks desain). Murni, tanpa I/O. ─────
// Klise pemasaran berbahasa Indonesia yang membuat tulisan terbaca seperti iklan mesin (dilengkapi SLOP_PHRASES di atas).
export const MARKETING_SLOP = [
  [/\b(ke|naik) level (berikutnya|selanjutnya)\b/i, 'klise "ke level berikutnya"'],
  [/\bdi dunia (bisnis|usaha)\b[^.!?]{0,30}\b(semakin|makin) (kompetitif|ketat)\b|\bpersaingan (yang )?(semakin|makin) (ketat|kompetitif)\b/i, 'pembuka klise "persaingan makin ketat"'],
  [/\b(kunci|rahasia) (utama )?(sukses|kesuksesan)\b/i, 'klise "kunci sukses"'],
  [/\bsolusi (terbaik|terpercaya|lengkap|tepat|andal)\b/i, 'klaim kabur "solusi terbaik/tepat"'],
  [/\b(pasti|dijamin) (untung|laris|sukses|naik|ramai)\b|\bdijamin\b/i, 'janji berlebihan tanpa bukti'],
  [/\b(maksimalkan|optimalkan) (potensi|bisnis|performa)\b/i, 'jargon kosong "maksimalkan potensi"'],
  [/\bdalam (era|zaman) (yang )?(serba|semakin)\b/i, 'pembuka klise "dalam era serba ..."'],
  [/\bbisa jadi (kunci|jawaban)\b|\bmenjadi (kunci|jawaban)\b/i, 'hedging kabur "bisa jadi kuncinya"'],
];


// ───── Audit copy Mega 20 Nov 2026: kebiasaan mesin yang lolos dan istilah yang tidak dipakai audiens (pemilik UMKM, kontraktor, distributor). ─────
export const AUDIENCE_TELLS = [
  [/\bbiar (tidak|nggak|ga) ketinggalan\b|\blike kalau (ini|itu) (kamu|kamu juga|relate)\b/i, 'ajakan follow/like berpola seragam; beri alasan khusus konten ini (apa yang akan mereka dapat/rasakan)'],
  [/\b(naik|meningkat|membaik|bertambah) (jelas|signifikan|drastis)\b|\bsignifikan\b/i, 'hasil kabur tanpa angka; sebut angka dari brief atau hapus klaimnya'],
  [/\bimpersonat\w*|\borganized crime\b|\bend[- ]to[- ]end\b|\bsocial proof\b|\bself[- ]diagnosis\b|\bqualified\b|\bbreakdown\b|\bno surprise\b|\bvague\b|\bwireframe\b|\bmockup\b|\bquality assurance\b|\bdeployment\b|\bhidden cost\b|\btrust signal\b|\bbuyer[- ]intent\b|\bdata[- ]driven\b|\bconversion rate\b/i, 'istilah Inggris/korporat yang tidak dipakai audiens; ganti kata sehari-hari (menyamar, bukti dari pembeli lain, rincian, tanpa biaya tersembunyi, dst.)'],
];
const PRONOUN_ANDA = /\banda\b/i; const PRONOUN_KAMU = /\b(kamu|kau|mu)\b|(?<=\w)mu\b/i;

/** Galat R-SLOP untuk SATU brief Mega: [{ label, text }] dari hook, story, narasi, headline, poin, caption. */
export function slopBriefErrors(brief) {
  const fields = [['hook', brief?.hook], ...(brief?.story ?? []).map((t, i) => [`story[${i + 1}]`, t]), ...(brief?.video?.scenes ?? []).map((s, i) => [`adegan ${i + 1}`, s.narration]), ['design.headline', brief?.design?.headline], ...(brief?.design?.points ?? []).map((t, i) => [`design.poin[${i + 1}]`, t]), ['design.caption', brief?.design?.caption]].filter(([, t]) => typeof t === 'string' && t.trim());
  const e = [];
  for (const [label, t] of fields) {
    for (const [re, why] of [...SLOP_PHRASES, ...MARKETING_SLOP, ...AUDIENCE_TELLS]) { const m = t.match(re); if (m) e.push(`${label}: [R-SLOP] ${why}: "${m[0]}"; tulis klaim spesifik (siapa, apa, berapa, dari sumber mana)`); }
    if (EMOJI_SLOP.test(t)) e.push(`${label}: [R-SLOP] emoji klise (roket, kilau, bohlam, api); hapus`);
    if ((t.match(/!/g) ?? []).length > 1) e.push(`${label}: [R-SLOP] lebih dari satu tanda seru; nada berteriak terbaca seperti iklan`);
  }
  const all = fields.map(([, t]) => t).join(' ');
  if (PRONOUN_ANDA.test(all) && PRONOUN_KAMU.test(all)) e.push('brief: [R-SLOP] sapaan campur "Anda" dan "kamu"; pakai "kamu" saja di seluruh konten (nada akun Mega Class)');
  const dashes = (all.match(/[—–]/g) ?? []).length;
  if (dashes > 1) e.push(`brief: [R-SLOP] tanda pisah panjang dipakai ${dashes}x; maksimal 1`);
  const frames = fields.filter(([, t]) => CONTRAST_FRAME.test(t));
  if (frames.length >= 2) e.push(`${frames[1][0]}: [R-SLOP] pola "bukan sekadar X, tapi Y" muncul ${frames.length}x; pakai sekali saja`);
  const firsts = {};
  for (const [label, t] of fields.filter(([l]) => l.startsWith('adegan'))) { const w = t.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, ''); if (w) (firsts[w] ??= []).push(label); }
  for (const [w, list] of Object.entries(firsts)) if (list.length >= 4) e.push(`${list[3]}: [R-SLOP] ${list.length} narasi adegan diawali kata sama "${w}"; variasikan ritme`);
  return e;
}

/** Untuk teks desain (slide): galat kebiasaan mesin + istilah asing. label mis. "slide 2". */
export function copyTellErrors(label, text) {
  const e = [];
  for (const [re, why] of [...SLOP_PHRASES, ...MARKETING_SLOP, ...AUDIENCE_TELLS]) { const m = String(text ?? '').match(re); if (m) e.push(`${label}: [R-SLOP] ${why}: "${m[0]}"`); }
  return e;
}
