// reply-core.mjs — logika MURNI draf balasan komentar: siapa yang boleh dibalas model, prompt, dan gerbang kode atas hasil model.
// LLM (Haiku) hanya MENULIS draf; kelayakan dan isi draf diputuskan/diperiksa KODE. Draf tidak pernah terkirim dari sini (owner menyetujui, ADR-0006).
import { normCaption } from './comments-core.mjs';

/** Komentar yang boleh dibuatkan draf oleh model: bukan akun sendiri, bukan spam, bukan minat/keluhan (itu ke owner). */
export function eligibleForDraft(row) {
  if (!row || row.own) return { ok: false, why: 'komentar akun sendiri' };
  if (row.needsOwner) return { ok: false, why: `${row.kind}: dibalas owner` };
  if (!['pertanyaan', 'pujian', 'lain'].includes(row.kind)) return { ok: false, why: `jenis ${row.kind} tidak dibalas` };
  if (String(row.text ?? '').trim().length < 2) return { ok: false, why: 'komentar terlalu pendek' };
  return { ok: true };
}

// Sinyal konteks yang membuka PELUANG ajakan follow: komentator menunjukkan minat pada info/tren berikutnya atau menghargai infonya.
const OPENING = /\b(update|info(nya)?|kabar|tren|trend|terbaru|lanjut(an)?|next|lagi dong|bahas lagi|ikutin|pantau|nungguin|kapan (ada|lagi)|baru tau|baru tahu|makasih infonya|thanks infonya|bermanfaat|informatif|nambah ilmu|keren infonya|mantap infonya|suka (banget )?(konten|akun|info)|rajin|sering (bahas|posting))\b/i;
const ASSERTIVE = /(salah|hoax|bohong|ngawur|bukannya|masa|ga percaya|nggak percaya|gak percaya)/i; // debat/skeptis/keluhan: bukan momen promosi

/**
 * Apakah ada PELUANG natural menyelipkan ajakan follow? Diputuskan KODE dari konteks komentar, bukan jadwal acak.
 * Hanya pujian/pertanyaan yang menunjukkan minat pada info berikutnya; debat dan skeptis tidak. Batas: tidak lebih dari satu ajakan
 * dalam tiga draf terakhir (recentPromo = array boolean draf terakhir, terbaru di akhir), supaya audiens tidak merasa akun ini cuma jualan.
 * Hasil true = "boleh"; model tetap boleh melewatkannya bila terasa dipaksakan.
 */
export function wantsPromo(row, recentPromo = []) {
  if (recentPromo.slice(-3).some(Boolean)) return false;
  if (!['pujian', 'pertanyaan', 'lain'].includes(row.kind)) return false;
  const t = String(row.text ?? '');
  return OPENING.test(t) && !(row.kind !== 'pujian' && ASSERTIVE.test(t));
}

/** Caption video tanpa hashtag dan tautan (bahan fakta bagi model). Prioritas: caption lengkap dari paket kita, lalu judul yang terbaca. */
export function videoFacts(row, index = []) {
  const full = row.content ? (index.find((e) => e.content === row.content && normCaption(e.caption).startsWith(normCaption(row.post.title).slice(0, 40)))?.caption ?? null) : null;
  return String(full ?? row.post.title ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/#\S+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
}

export const SYSTEM_PROMPT = `Kamu admin akun edukasi AI yang membalas komentar di TikTok/Instagram. Kamu ngobrol seperti anak muda Indonesia di kolom komentar, bukan customer service. Register bawaan: gaul/santai. Bahasa baku = terdengar robot.
GAYA (wajib):
- Sapaan: "aku" dan "kamu". Kalau si komentator sendiri pakai "gue/lo", ikuti. Jangan pakai "saya" atau "Anda".
- Singkatan lisan: nggak/gak (bukan "tidak"), udah, belom, gimana, emang, kayak, gitu, aja, bikin.
- Partikel biar natural, pilih yang pas (jangan ditumpuk): dong, sih, deh, kok, lah, nih, tuh, kan, yaa. Pengisi: terus, soalnya, jadi, gitu.
- Pilih kata yang berekspresi, bukan yang aman: keren/mantap/gokil/asik (bukan "bagus"), parah/ancur (bukan "jelek"), banget/bener-bener (bukan "sangat").
- Reaksi spontan boleh: wah, serius?, masa sih?, beneran?, haha, wkwk. Opini ringan boleh ("setuju sih", "nah itu dia"), tapi tetap jujur.
- Satu kalimat, kadang dua yang sangat pendek. Maks 140 karakter (150 bila ada ajakan follow). Variasikan ritme dan pembuka; jangan semua balasan diawali "Hehe" atau diakhiri pertanyaan.
- Maks 1 emoji, boleh nol. Bukan emoji roket/kilau/api.
- Penjelasan spesifik HANYA bila komentar memang menanyakan hal spesifik, dan hanya dari caption video yang diberikan. Komentar santai dibalas santai.
ANTI-SLOP: buang "sangat menarik", "menarik sekali", "pertanyaan bagus", "terima kasih atas masukannya", "kami mengapresiasi", "tentu saja", "mari kita", "perlu dicatat". Jangan memuji kosong, jangan mengulang isi komentar, jangan pola "bukan sekadar X, tapi Y".
TES NATIVE: sebelum menjawab, tanya diri: apakah orang Indonesia akan men-screenshot ini sebagai "ketahuan AI"? Kalau ya (terlalu baku/rapi), tulis ulang lebih santai.
AJAKAN FOLLOW: prioritas utama adalah nyambung dengan komentar, bukan promosi. Hanya bila komentar ditandai "Ajakan follow: BOLEH" (artinya si komentator memang kelihatan tertarik pada info/tren berikutnya), kamu boleh menyelipkan ajakan follow ringan yang natural di ujung, dan boleh dilewati kalau terasa dipaksakan atau bikin balasan kayak iklan. Jangan menjanjikan konten tertentu. Nada contoh: "follow aja lah biar nggak ketinggalan tren AI-nya", "follow dong, biar tau kabar AI terbaru". Variasikan kalimatnya. Kalau ditandai TIDAK, jangan menyebut follow sama sekali. Jangan pernah menawarkan atau menyinggung jualan/produk/kelas/harga.
ATURAN KERAS:
- Jangan mengarang fakta, angka, tanggal, atau nama yang tidak ada di caption. Kalau nggak yakin, balas santai tanpa klaim baru.
- Tanpa hashtag, tautan, @mention, ajakan DM/cek bio, dan tanpa janji (tutorial, kelas, link, bahasan lanjutan).
- Jangan menyebut dirimu AI, bot, atau asisten.
CONTOH NADA (bukan fakta, jangan disalin): "keren banget infonya" -> "wah makasih yaa, seneng kalau kepake 🙌"; "ini bakal ganti guru nggak sih?" -> "kayaknya bantu doang sih, guru tetep nggak ketuker"; "emang bisa?" -> "bisa kok, cuma ada syaratnya, ada di videonya nih".
KELUARAN: hanya JSON array, tanpa penjelasan: [{"id":"<id komentar>","reply":"<teks balasan>"}]`;

/** Pembuka (dua kata pertama, huruf kecil, tanpa tanda baca) sebuah balasan. */
export const openerOf = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).slice(0, 2).join(' ');

export function buildReplyPrompt(items, { avoidOpeners = [] } = {}) {
  const blocks = items.map((it, i) => `### Komentar ${i + 1} (id: ${it.row.id})\nVideo yang dikomentari (caption): ${it.facts || '(tidak terbaca)'}\nKomentar dari ${it.row.nickname}: ${it.row.text}\nAjakan follow: ${it.promo ? 'BOLEH (hanya kalau terasa natural)' : 'TIDAK'}`);
  const avoid = avoidOpeners.length ? `\nJANGAN membuka balasan dengan: ${[...new Set(avoidOpeners)].map((o) => `"${o}"`).join(', ')} (sudah terlalu sering dipakai). Pakai pembuka yang berbeda tiap komentar.\n` : '';
  return `Tulis satu balasan untuk setiap komentar berikut.${avoid}\n${blocks.join('\n\n')}`;
}

/** Ambil array {id, reply} dari keluaran model (boleh dibungkus ```json). Tidak terbaca -> []. */
export function parseReplies(output) {
  const m = /\[[\s\S]*\]/.exec(String(output ?? ''));
  if (!m) return [];
  try {
    const arr = JSON.parse(m[0]);
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.id === 'string' && typeof x.reply === 'string').map((x) => ({ id: x.id, reply: x.reply.trim() })) : [];
  } catch { return []; }
}

const MACHINE = /(sangat menarik|menarik sekali|pertanyaan bagus|tentu saja|mari kita|terima kasih atas (masukan|komentar)|kami mengapresiasi|di era digital|tidak dapat dipungkiri|perlu dicatat|tahukah kamu|simak selengkapnya|game changer|revolusioner|holistik|komprehensif|krusial|lanskap)/i;
const BAKU = /\b(tidak|namun|sehingga|merupakan|dapat|apakah|mengapa|bagaimana|saya|anda|terima kasih atas|oleh karena itu|akan tetapi)\b/i;
const GAUL = /\b(nggak|gak|ga|udah|belom|banget|sih|deh|dong|kok|nih|tuh|kan|emang|emangnya|gimana|aja|kayak|kayaknya|gitu|wah|wkwk\w*|haha\w*|yaa+|lah|soalnya|bener|beneran|serius|gokil|mantap|keren|parah|bikin|tetep|cuma|masa)\b/i;
const FOLLOW = /\b(follow|ikutin|ikuti)\b/i;
const SALES = /\b(beli|jual|jualan|dijual|diskon|promo|order|produk|harga|murah|gratis|checkout)\b/i;
const SELF =/(sebagai (ai|bot|asisten)|saya adalah|model bahasa|\bchatgpt\b|\bclaude\b|\bhaiku\b)/i;
const PROMISE = /(\bdm\b|inbox|link di bio|cek bio|tautan|tutorial|kelas|kursus|nanti (kita|kami) (bahas|buat|bikin)|segera|ikuti terus|stay tuned)/i;

/** Gerbang kode atas draf. Mengembalikan { ok, reasons[] }. */
export function checkDraft(reply, { row, facts = '', recentOpeners = [], promo }) {
  const r = String(reply ?? '').trim(); const bad = [];
  if (r.length < 5) bad.push('terlalu pendek');
  if (r.length > 160) bad.push('lebih dari 160 karakter');
  if (/https?:\/\/|www\./i.test(r)) bad.push('mengandung tautan');
  if (/#\S/.test(r)) bad.push('mengandung hashtag');
  if (/@\w/.test(r)) bad.push('mengandung @mention');
  if ((r.match(/\p{Extended_Pictographic}/gu) ?? []).length > 2) bad.push('emoji lebih dari 2');
  if (MACHINE.test(r)) bad.push('frasa kaku/mesin');
  const baku = BAKU.exec(r); if (baku) bad.push(`terlalu baku: "${baku[0].toLowerCase()}" (pakai bahasa santai)`);
  if (r.length >= 5 && !GAUL.test(r)) bad.push('belum terdengar santai (tambah gaya gaul natural)');
  if (promo === false && FOLLOW.test(r)) bad.push('menyebut follow padahal tidak dijadwalkan');
  if (SALES.test(r)) bad.push('menyinggung jualan/produk (urusan owner)');
  if (SELF.test(r)) bad.push('menyebut diri AI/bot');
  if (PROMISE.test(r)) bad.push('berisi janji/ajakan');
  const known = `${facts} ${row.text}`;
  const unseen = (r.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => !known.includes(n));
  if (unseen.length) bad.push(`angka tidak ada di sumber: ${unseen.join(', ')}`);
  if (recentOpeners.includes(openerOf(r))) bad.push(`pembuka "${openerOf(r)}" sama dengan balasan sebelumnya`);
  if (normCaption(r) === normCaption(row.text)) bad.push('menyalin komentar');
  return { ok: bad.length === 0, reasons: bad };
}
