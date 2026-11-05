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

/** Caption video tanpa hashtag dan tautan (bahan fakta bagi model). Prioritas: caption lengkap dari paket kita, lalu judul yang terbaca. */
export function videoFacts(row, index = []) {
  const full = row.content ? (index.find((e) => e.content === row.content && normCaption(e.caption).startsWith(normCaption(row.post.title).slice(0, 40)))?.caption ?? null) : null;
  return String(full ?? row.post.title ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/#\S+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
}

export const SYSTEM_PROMPT = `Kamu admin akun edukasi AI berbahasa Indonesia yang membalas komentar di TikTok/Instagram.
GAYA: ramah, santai, hangat, seperti ngobrol dengan teman. Kalimat pendek, bahasa sehari-hari, tidak formal, tidak menggurui, tanpa istilah teknis yang tidak perlu.
Pakai penjelasan lebih spesifik HANYA bila komentarnya memang menanyakan hal spesifik, dan hanya dari isi caption video yang diberikan.
ATURAN KERAS:
- Jangan mengarang fakta, angka, tanggal, atau nama yang tidak ada di caption. Kalau tidak yakin, balas ramah tanpa klaim baru (sapa, apresiasi, atau tanya balik ringan).
- Maksimal 2 kalimat dan 200 karakter. Maksimal 1 emoji.
- Tanpa hashtag, tautan, @mention, ajakan DM/cek bio, dan tanpa janji (tutorial, kelas, link, bahasan lanjutan).
- Jangan menyebut dirimu AI, bot, atau asisten. Jangan memakai frasa kaku ("sangat menarik", "terima kasih atas masukannya", "kami mengapresiasi").
- Sapa tanpa menyebut nama akun. Jangan mengulang komentar mentah-mentah.
KELUARAN: hanya JSON array, tanpa penjelasan: [{"id":"<id komentar>","reply":"<teks balasan>"}]`;

export function buildReplyPrompt(items) {
  const blocks = items.map((it, i) => `### Komentar ${i + 1} (id: ${it.row.id})\nVideo yang dikomentari (caption): ${it.facts || '(tidak terbaca)'}\nKomentar dari ${it.row.nickname}: ${it.row.text}`);
  return `Tulis satu balasan untuk setiap komentar berikut.\n\n${blocks.join('\n\n')}`;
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

const MACHINE = /(sangat menarik|terima kasih atas (masukan|komentar)|kami mengapresiasi|di era digital|tidak dapat dipungkiri|perlu dicatat|tahukah kamu|simak selengkapnya|game changer|revolusioner|holistik|komprehensif|krusial|lanskap)/i;
const SELF = /(sebagai (ai|bot|asisten)|saya adalah|model bahasa|\bchatgpt\b|\bclaude\b|\bhaiku\b)/i;
const PROMISE = /(\bdm\b|inbox|link di bio|cek bio|tautan|tutorial|kelas|kursus|nanti (kita|kami) (bahas|buat|bikin)|segera|ikuti terus|stay tuned)/i;

/** Gerbang kode atas draf. Mengembalikan { ok, reasons[] }. */
export function checkDraft(reply, { row, facts = '' }) {
  const r = String(reply ?? '').trim(); const bad = [];
  if (r.length < 5) bad.push('terlalu pendek');
  if (r.length > 220) bad.push('lebih dari 220 karakter');
  if (/https?:\/\/|www\./i.test(r)) bad.push('mengandung tautan');
  if (/#\S/.test(r)) bad.push('mengandung hashtag');
  if (/@\w/.test(r)) bad.push('mengandung @mention');
  if ((r.match(/\p{Extended_Pictographic}/gu) ?? []).length > 2) bad.push('emoji lebih dari 2');
  if (MACHINE.test(r)) bad.push('frasa kaku/mesin');
  if (SELF.test(r)) bad.push('menyebut diri AI/bot');
  if (PROMISE.test(r)) bad.push('berisi janji/ajakan');
  const known = `${facts} ${row.text}`;
  const unseen = (r.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => !known.includes(n));
  if (unseen.length) bad.push(`angka tidak ada di sumber: ${unseen.join(', ')}`);
  if (normCaption(r) === normCaption(row.text)) bad.push('menyalin komentar');
  return { ok: bad.length === 0, reasons: bad };
}
