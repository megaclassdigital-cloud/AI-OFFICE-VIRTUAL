// reply-core.mjs — logika MURNI draf balasan komentar: siapa yang boleh dibalas model, prompt, dan gerbang kode atas hasil model.
// Karakter dan penilaian (nada, kapan bercanda, kapan serius, kapan ajak follow) ada di model (Haiku) lewat berkas persona yang bisa diedit owner.
// KODE tetap memegang pagar: kelayakan komentar, larangan fakta karangan/tautan/jualan/hinaan, batas frekuensi ajakan, dan variasi pembuka.
// Draf tidak pernah terkirim dari sini (owner menyetujui, ADR-0006).
import { normCaption } from './comments-core.mjs';

/** Komentar yang boleh dibuatkan draf oleh model: bukan akun sendiri, bukan spam, bukan minat produk (itu ke owner). Keluhan/hinaan boleh (tetap menunggu persetujuan owner). */
export function eligibleForDraft(row) {
  if (!row || row.own) return { ok: false, why: 'komentar akun sendiri' };
  if (row.kind === 'minat') return { ok: false, why: 'minat produk/kelas: dibalas owner' };
  if (!['pertanyaan', 'pujian', 'lain', 'keluhan'].includes(row.kind)) return { ok: false, why: `jenis ${row.kind} tidak dibalas` };
  if (String(row.text ?? '').trim().length < 2) return { ok: false, why: 'komentar terlalu pendek' };
  return { ok: true };
}

/** Caption video tanpa hashtag dan tautan: cadangan bahan fakta bila JSON konten tidak ada (video di luar sistem). */
export function videoFacts(row, index = []) {
  const full = row.content ? (index.find((e) => e.content === row.content && normCaption(e.caption).startsWith(normCaption(row.post.title).slice(0, 40)))?.caption ?? null) : null;
  return String(full ?? row.post.title ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/#\S+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
}

const cut = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** JSON konten ringkas (carousel.json) untuk dibaca model: topik, sudut pandang, isi tiap slide, nama sumber. Sekitar 400-700 token. */
export function compactBrief(carousel) {
  if (!carousel || !Array.isArray(carousel.slides)) return null;
  return JSON.stringify({
    topik: cut(carousel.topic, 160), sudut: cut(carousel.angle, 200),
    slide: carousel.slides.slice(0, 10).map((s) => ({ judul: cut(s.heading, 120), isi: cut(s.body, 220) })),
    sumber: (carousel.sources ?? []).slice(0, 5).map((x) => cut(x.source_name ?? x.name ?? '', 40)).filter(Boolean),
  });
}

/** Aturan keras yang selalu menempel di prompt, di luar berkas persona (owner tidak bisa menghapusnya lewat persona). */
export const HARD_RULES = `ATURAN KERAS (di atas karakter dan gaya):
- Fakta HANYA dari JSON konten dan komentar. Jangan mengarang angka, tanggal, nama, atau klaim lain. Kalau nggak yakin, balas tanpa klaim baru.
- Tanpa hashtag, tautan, @mention, ajakan DM/cek bio, dan janji (tutorial, kelas, link, bahasan lanjutan).
- Jangan menawarkan atau menyinggung jualan, produk, kelas, harga, diskon. Itu urusan owner.
- Jangan membalas hinaan dengan hinaan, tanpa kata kasar/makian, tanpa menyerang SARA atau pribadi.
- Jangan menyebut dirimu AI, bot, atau asisten.
- Panjang: maks 160 karakter (serius boleh sampai 200), TAPI komentar TikTok maks 150 karakter. Maks 1 emoji.`;

const OUTPUT_RULES = `KELUARAN: hanya JSON array, tanpa penjelasan: [{"id":"<id komentar>","reply":"<teks balasan, kosong bila dilewati>","tone":"santai|sarkas|serius","follow":true|false}]`;

/** Prompt sistem tetap (karakter + aturan keras + format keluaran). Tetap identik antar panggilan supaya cache terpakai. */
export const buildSystemPrompt = (persona) => `${String(persona ?? '').trim()}\n\n${HARD_RULES}\n\n${OUTPUT_RULES}`;

/** Pembuka (dua kata pertama, huruf kecil, tanpa tanda baca) sebuah balasan. */
export const openerOf = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).slice(0, 2).join(' ');

/** Pesan pengguna. Urutan tiap komentar mengikuti urutan baca di persona: komentar dulu, baru JSON konten, lalu simpulkan. */
export function buildReplyPrompt(items, { avoidOpeners = [], followRecentlyUsed = false } = {}) {
  const blocks = items.map((it, i) => `### Komentar ${i + 1} (id: ${it.row.id})\n[1] KOMENTAR dari ${it.row.nickname} (jenis awal: ${it.row.kind}): ${it.row.text}\n[2] JSON KONTEN video yang dikomentari: ${it.facts || '(tidak terbaca)'}\n[3] Simpulkan dengan ilmumu, lalu tulis balasan.`);
  const avoid = avoidOpeners.length ? `\nJANGAN membuka balasan dengan: ${[...new Set(avoidOpeners)].map((o) => `"${o}"`).join(', ')} (sudah terlalu sering dipakai).\n` : '';
  const cap = followRecentlyUsed ? '\nAjakan follow baru saja dipakai di balasan sebelumnya: kali ini JANGAN mengajak follow (follow:false).\n' : '';
  return `Tulis satu balasan untuk setiap komentar berikut, mengikuti urutan baca di karaktermu.${avoid}${cap}\n${blocks.join('\n\n')}`;
}

/** Ambil array {id, reply, tone, follow} dari keluaran model (boleh dibungkus ```json). Tidak terbaca -> []. */
export function parseReplies(output) {
  const m = /\[[\s\S]*\]/.exec(String(output ?? ''));
  if (!m) return [];
  try {
    const arr = JSON.parse(m[0]);
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.id === 'string' && typeof x.reply === 'string').map((x) => ({ id: x.id, reply: x.reply.trim(), tone: ['santai', 'sarkas', 'serius'].includes(x.tone) ? x.tone : null, follow: x.follow === true })) : [];
  } catch { return []; }
}

const MACHINE = /(sangat menarik|menarik sekali|pertanyaan bagus|tentu saja|mari kita|terima kasih atas (masukan|komentar)|kami mengapresiasi|di era digital|tidak dapat dipungkiri|perlu dicatat|tahukah kamu|simak selengkapnya|game changer|revolusioner|holistik|komprehensif|krusial|lanskap)/i;
const BAKU = /\b(tidak|namun|sehingga|merupakan|dapat|apakah|mengapa|bagaimana|saya|anda|terima kasih atas|oleh karena itu|akan tetapi)\b/i;
const GAUL = /\b(gue|gw|lo|lu|nggak|gak|ga|udah|belom|banget|sih|deh|dong|kok|nih|tuh|kan|emang|emangnya|gimana|aja|kayak|kayaknya|gitu|wah|wkwk\w*|haha\w*|yaa+|lah|soalnya|bener|beneran|serius|gokil|mantap|keren|parah|bikin|tetep|cuma|masa)\b/i;
const FOLLOW = /\b(follow|ikutin|ikuti)\b/i;
const SALES = /\b(beli|jual|jualan|dijual|diskon|promo|order|produk|harga|murah|gratis|checkout)\b/i;
const INSULT = /\b(anjing|anjir|bangsat|goblok|tolol|bodoh|bego|idiot|kontol|memek|tai|babi|monyet|kampret|asu|sialan|brengsek|jancok|bajingan)\b/i;
const SELF = /(sebagai (ai|bot|asisten)|saya adalah|model bahasa|\bchatgpt\b|\bclaude\b|\bhaiku\b)/i;
const PROMISE = /(\bdm\b|inbox|link di bio|cek bio|tautan|tutorial|kelas|kursus|nanti (kita|kami) (bahas|buat|bikin)|segera|ikuti terus|stay tuned)/i;

const PLATFORM_LIMIT = { tiktok: 150, instagram: 2200 };

/** Berapa draf terakhir yang dihitung untuk batas ajakan follow, dan maksimal ajakan di dalamnya. Ubah di sini bila ingin lebih longgar. */
export const FOLLOW_WINDOW = 3;
export const FOLLOW_MAX = 1;
export const followCapReached = (recentFollow = []) => recentFollow.slice(-FOLLOW_WINDOW).filter(Boolean).length >= FOLLOW_MAX;

/**
 * Gerbang kode atas draf. Mengembalikan { ok, reasons[] }. reply kosong = model memutuskan melewati (ok, tanpa pemeriksaan lain).
 * tone "serius" atau komentar berjenis keluhan: syarat gaul/baku dilonggarkan (balasan serius boleh lebih rapi).
 */
export function checkDraft(reply, { row, facts = '', recentOpeners = [], recentFollow = [], tone = null }) {
  const r = String(reply ?? '').trim(); const bad = [];
  if (r === '') return { ok: true, reasons: [], skipped: true };
  const serious = tone === 'serius' || row.kind === 'keluhan';
  if (r.length < 5) bad.push('terlalu pendek');
  const maxLen = Math.min(serious ? 200 : 160, PLATFORM_LIMIT[row.platform] ?? 2200); // TikTok membatasi komentar ±150 karakter
  if (r.length > maxLen) bad.push(`lebih dari ${maxLen} karakter`);
  if (/https?:\/\/|www\./i.test(r)) bad.push('mengandung tautan');
  if (/#\S/.test(r)) bad.push('mengandung hashtag');
  if (/@\w/.test(r)) bad.push('mengandung @mention');
  if ((r.match(/\p{Extended_Pictographic}/gu) ?? []).length > 2) bad.push('emoji lebih dari 2');
  if (MACHINE.test(r)) bad.push('frasa kaku/mesin');
  const baku = BAKU.exec(r); if (baku && !serious) bad.push(`terlalu baku: "${baku[0].toLowerCase()}" (pakai bahasa santai)`);
  if (!serious && !GAUL.test(r)) bad.push('belum terdengar santai (tambah gaya gaul natural)');
  if (INSULT.test(r)) bad.push('kata kasar/hinaan (jangan membalas hinaan dengan hinaan)');
  if (SALES.test(r)) bad.push('menyinggung jualan/produk (urusan owner)');
  if (FOLLOW.test(r) && followCapReached(recentFollow)) bad.push('ajakan follow terlalu sering (baru dipakai di draf sebelumnya)');
  if (SELF.test(r)) bad.push('menyebut diri AI/bot');
  if (PROMISE.test(r)) bad.push('berisi janji/ajakan');
  const known = `${facts} ${row.text}`;
  const unseen = (r.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => !known.includes(n));
  if (unseen.length) bad.push(`angka tidak ada di sumber: ${unseen.join(', ')}`);
  if (recentOpeners.includes(openerOf(r))) bad.push(`pembuka "${openerOf(r)}" sama dengan balasan sebelumnya`);
  if (normCaption(r) === normCaption(row.text)) bad.push('menyalin komentar');
  return { ok: bad.length === 0, reasons: bad };
}
