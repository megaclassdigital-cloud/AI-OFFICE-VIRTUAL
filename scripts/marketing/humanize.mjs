// Anti AI-slop untuk artikel bahasa Indonesia. Murni dan diuji (tests/marketing-humanize.test.mjs).
// Dua bagian: fixPunctuation() = perbaikan MEKANIS yang aman (tanda baca, emoji, nomor subjudul, tebal berlebihan);
// lintSlop() = pengukuran pola yang butuh penulisan ulang oleh penulis (kata pengisi, hedging, struktur seragam).
// Prinsip diambil dari skill content-humanizer: pola AI diukur dulu, yang mekanis dibetulkan kode, yang butuh suara/penilaian dikembalikan ke penulis.

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;

// Frasa pengisi khas teks AI berbahasa Indonesia. Dicari tanpa membedakan huruf besar/kecil.
export const FILLERS = [
  'di era digital', 'era digital saat ini', 'dunia digital', 'tidak dapat dipungkiri', 'tak dapat dipungkiri',
  'perlu diingat bahwa', 'penting untuk diingat', 'penting untuk dicatat', 'perlu dicatat bahwa', 'pada dasarnya',
  'secara keseluruhan', 'dengan demikian', 'sangat krusial', 'krusial', 'komprehensif', 'holistik', 'solusi terbaik',
  'bukan lagi kemewahan', 'membawa perubahan besar', 'di tengah persaingan', 'dalam artikel ini kita akan', 'mari kita',
  'memainkan peran penting', 'kunci sukses', 'mengoptimalkan potensi', 'lanskap', 'game changer', 'tak heran',
  'tidak hanya itu', 'tanpa ragu', 'seiring berkembangnya', 'seiring dengan perkembangan',
];
const HEDGES = ['mungkin saja', 'bisa jadi', 'pada umumnya', 'dalam banyak kasus', 'tentu saja', 'sudah tentu', 'tidak bisa dipungkiri'];

// Pisahkan blok kode (jangan disentuh) dari teks biasa.
const mapProse = (md, fn) => String(md).split(/(```[\s\S]*?```)/g).map((p, i) => (i % 2 ? p : fn(p))).join('');

export function fixPunctuation(md) {
  return mapProse(md, (t) => t
    .replace(EMOJI, '')
    // rentang harga: "Rp 1 juta – Rp 5 juta" -> "Rp 1 juta sampai Rp 5 juta"
    .replace(/(\S)\s+[–—]\s+(Rp\s?\d)/g, '$1 sampai $2')
    // rentang angka: "1–2 minggu" -> "1-2 minggu"
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1-$2')
    // jeda kalimat: em dash / en dash di antara kata -> koma
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s+–\s+/g, ', ')
    .replace(/(\p{L})–(\p{L})/gu, '$1-$2')
    // subjudul bernomor "### 1. Judul" -> "### Judul"
    .replace(/^(#{2,4})\s+\d+[.)]\s+/gm, '$1 ')
    // penanda daftar berupa tanda centang/silang yang tersisa setelah emoji hilang
    .replace(/^([-*]\s+)\s+/gm, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/[ \t]+$/gm, '')
    .replace(/ {2,}/g, ' '));
}

// Tebal berlebihan: di dalam butir daftar hanya label awal ("- **Harga:** ...") yang dipertahankan.
export function trimBold(md) {
  return mapProse(md, (t) => t.split('\n').map((l) => {
    const m = l.match(/^(\s*(?:[-*]|\d+[.)])\s+)(\*\*[^*]{1,40}:\*\*)?(.*)$/);
    if (!m) return l;
    return `${m[1]}${m[2] ?? ''}${m[3].replace(/\*\*([^*]+)\*\*/g, '$1')}`;
  }).join('\n'));
}

const count = (re, s) => (s.match(re) || []).length;
const words = (s) => (s.replace(/[#>*_`|\-\[\]()]/g, ' ').match(/\S+/g) || []).length;

export function lintSlop(md) {
  const prose = String(md).replace(/```[\s\S]*?```/g, ' ');
  const low = prose.toLowerCase();
  const w = Math.max(words(prose), 1);
  const f = {
    emDash: count(/—/g, prose),
    enDash: count(/–/g, prose),
    emoji: count(EMOJI, prose),
    numberedHeadings: count(/^#{2,4}\s+\d+[.)]\s/gm, prose),
    boldPer100: Number(((count(/\*\*[^*]+\*\*/g, prose) / w) * 100).toFixed(1)),
    fillers: FILLERS.filter((x) => low.includes(x)).map((x) => ({ phrase: x, n: low.split(x).length - 1 })),
    hedges: HEDGES.reduce((n, h) => n + (low.split(h).length - 1), 0),
    colonLeadIns: count(/^[^\n#-].{10,}:\s*$/gm, prose),
  };
  const fillerHits = f.fillers.reduce((n, x) => n + x.n, 0);
  // Skor 0-100 (makin tinggi makin manusiawi). Bobot sesuai tingkat gangguan terhadap pembaca.
  const per500 = 500 / w;
  let score = 100;
  score -= Math.min(30, (f.emDash + f.enDash) * 2);
  score -= Math.min(15, f.emoji * 2);
  score -= Math.min(10, f.numberedHeadings);
  score -= Math.min(15, Math.max(0, f.boldPer100 - 1.5) * 4);
  score -= Math.min(25, fillerHits * per500 * 4);
  score -= Math.min(10, f.hedges * per500 * 2);
  return { score: Math.max(0, Math.round(score)), words: w, fillerHits, ...f };
}

// Dipakai penggerak: perbaikan mekanis lengkap + laporan sisa.
export function humanize(md) {
  const fixed = trimBold(fixPunctuation(md));
  return { content: fixed, before: lintSlop(md), after: lintSlop(fixed) };
}

// Aturan penulisan yang disisipkan ke tugas penulis dan verifikator (pencegahan lebih murah daripada perbaikan).
/**
 * Pola yang membuat pesan outreach terbaca seperti chatbot/penjual massal (dievaluasi dari sisi penerima, 19 Nov 2026):
 * menawarkan bantuan tanpa alasan, minta izin berlebihan, memuji dulu, dan jargon pemasaran. Dipakai validator email dan WhatsApp.
 */
export const SERVILE_RE = /(mau (saya|kami|aku) bantu|boleh (saya|kami|aku) (bantu|kirim|tawarkan|share|bagikan|jelaskan|tunjukkan|perlihatkan|berikan|sampaikan)|ada yang bisa (saya|kami) bantu|izin(kan)? (saya|kami)|apakah (anda|bapak|ibu|kakak) (berminat|tertarik)|kalau (berminat|tertarik)|semoga email ini|mohon maaf (mengganggu|atas gangguan)|perkenalkan,? nama saya|salam kenal|saya (ingin|mau) menawarkan|kami menawarkan|(saya|kami) bisa (bantu|bikin|buat|perbaiki|tambah|siapkan|setup)|(bisa|boleh) (saya|kami) (bantu|setup|buatkan|bikinkan)|tertarik (coba|untuk)|siap dimulai|mau (lihat|coba|dicoba|saya))/i;
// Keputusan owner 27 Nov 2026: outreach harus bersopan santun Indonesia (perkenalan, mohon maaf, minta izin, ruang menolak).
// Yang tetap dilarang hanyalah pola bot/penjual massal.
export const BOT_RE = /(mau (saya|kami|aku) bantu|ada yang bisa (saya|kami) bantu|apakah (anda|bapak|ibu|bapak\/ibu|kakak) (berminat|tertarik)|semoga email ini|salam kenal)/i;
/** Kata yang menilai/menebak kekurangan; dilarang di kalimat pengamatan ("Saya sempat ..."). */
export const JUDGE_RE = /\b(masih|belum|hanya|cuma|harus|tidak (ada|bisa|dapat|menemukan|langsung|tersedia|punya)|manual|satu per satu|rusak|lambat|susah|sulit|ribet|kurang)\b/i;
export const OBSERVATION_RE = /Saya sempat (membuka|melihat|mampir|mengunjungi)[^.?]*[.?]/i;
export const FLATTERY_RE = /(keren|bagus banget|mantap|luar biasa|impresif|salut|kagum|sangat menarik|rapi banget|profesional banget)/i;
export const JARGON_RE = /(conversion|konversi|online presence|optimalkan|optimasi bisnis|tingkatkan (omzet|penjualan|bisnis)|solusi (digital|terbaik|terpadu)|go digital|branding|engagement|brand awareness|leverage|growth)/i;
export const ANTI_SLOP_RULES = [
  'GAYA TULIS (anti AI-slop, wajib):',
  '- Jangan pakai em dash (—) atau en dash (–) sebagai jeda kalimat; pakai titik atau koma. Rentang angka: "1-2 minggu", "Rp 1 juta sampai Rp 5 juta".',
  '- Tanpa emoji, tanpa ikon centang/silang/bendera di teks.',
  '- Subjudul tanpa nomor ("## Faktor biaya", bukan "### 1. Faktor biaya"). Tebal (**) hanya untuk istilah kunci yang jarang, bukan label di setiap butir.',
  '- Larang kata pengisi: "di era digital", "tidak dapat dipungkiri", "perlu diingat bahwa", "pada dasarnya", "krusial", "komprehensif", "holistik", "solusi terbaik", "mari kita", "dengan demikian". Langsung ke inti.',
  '- Variasikan ritme: campur kalimat pendek dan panjang. Tidak semua paragraf berpola "pernyataan, penjelasan, contoh, penutup". Boleh paragraf satu kalimat.',
  '- Sebut hal konkret (nama, angka bersumber, contoh nyata) daripada klaim umum seperti "banyak perusahaan" atau "sangat meningkat".',
  '- Hindari daftar butir untuk hal yang lebih enak dibaca sebagai paragraf. Pakai daftar hanya untuk 3-6 butir yang benar-benar paralel.',
  '- Sapa pembaca langsung ("Anda") dan boleh punya pendapat tegas yang bisa dipertanggungjawabkan.',
].join('\n');
