// comments-core.mjs — logika MURNI komentar audiens (ADR-0006): parser teks halaman, klasifikasi aturan, pemetaan video -> konten kita.
// Tanpa jaringan, tanpa LLM, tanpa tangkapan layar: hanya teks (nickname, isi komentar, video yang dikomentari). Bagian yang tidak terbaca
// TIDAK ditebak: dilewati dan dihitung di `unparsed` supaya pemanggil bisa menandai perlu_manual.
import { createHash } from 'node:crypto';

export const OWN_NICKS = Object.freeze(['edukasiai.co.id', 'edukasiai']);

const AGO_RE = /^(just now|\d+\s*(s|m|h|d|w|mo|y|sec|min|hr|hrs|seconds?|minutes?|hours?|days?|weeks?|months?|years?)(\s*ago)?|\d{1,4}-\d{1,2}(-\d{1,4})?)$/i;
const CONTROL_TT = /^(Delete|Hide|Report|Like|Pin|Hide replies|View \d+ repl(y|ies))$/i;
const CONTROL_IG = /^(Like|Reply|Hide|See translation|View( all)? \d+ (more )?repl(y|ies)|Hide( all)? repl(y|ies)|Edited|Pinned|Verified)$/i;
const IG_END = /^(View insights|Boost post|Add a comment…?|Add a comment\.\.\.|Log in|Sign up)$/i;

const lines = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
const clean = (s, max) => String(s).replace(/\s+/g, ' ').trim().slice(0, max);

/** Umur relatif ("44m ago", "5h", "2 days ago") -> milidetik; null bila bukan umur relatif. */
export function agoToMs(ago) {
  const m = /^(?:(just now)|(\d+)\s*(s|sec|seconds?|m|min|minutes?|h|hr|hrs|hours?|d|days?|w|weeks?|mo|months?|y|years?))(?:\s*ago)?$/i.exec(String(ago ?? '').trim());
  if (!m) return null;
  if (m[1]) return 0;
  const n = Number(m[2]); const u = m[3].toLowerCase();
  const unit = u === 'mo' || u.startsWith('month') ? 2_592_000_000
    : u === 'm' || u.startsWith('min') ? 60_000
      : u.startsWith('s') ? 1000
        : u.startsWith('h') ? 3_600_000
          : u.startsWith('d') ? 86_400_000
            : u.startsWith('w') ? 604_800_000 : 31_536_000_000;
  return n * unit;
}
export const commentedAtOf = (ago, nowMs) => { const d = agoToMs(ago); return d == null ? null : new Date(nowMs - d).toISOString(); };

/**
 * TikTok Studio > Komentar (innerText). Per komentar: nickname, "·", umur, isi (bisa banyak baris), jumlah like, "Reply", kontrol, lalu caption video.
 * Mengembalikan { comments:[{nickname, ago, text, likes, videoCaption}], unparsed }.
 * Caption kosong -> videoCaption "" (tidak mewarisi dari komentar lain: salah-atribusi lebih buruk daripada tidak tahu).
 */
export function parseTikTokComments(text) {
  const L = lines(text);
  const isStart = (i) => L[i + 1] === '·' && AGO_RE.test(L[i + 2] ?? '');
  const comments = []; let unparsed = 0;
  for (let i = 0; i < L.length; i++) {
    if (!isStart(i)) continue;
    const nickname = L[i]; const ago = L[i + 2];
    let j = i + 3; const body = [];
    const isEnd = (k) => /^\d+$/.test(L[k]) && (L[k + 1] === 'Reply' || (/^View \d+ repl(y|ies)$/i.test(L[k + 1] ?? '') && L[k + 2] === 'Reply'));
    while (j < L.length && !isEnd(j) && !isStart(j)) body.push(L[j++]);
    if (j >= L.length || isStart(j) || !body.length) { unparsed++; i = Math.max(i, j - 1); continue; }
    const likes = Number(L[j]); j += 1;
    while (j < L.length && (L[j] === "Reply" || CONTROL_TT.test(L[j]))) j++;
    const cap = [];
    while (j < L.length && !isStart(j)) cap.push(L[j++]);
    comments.push({ nickname: clean(nickname, 80), ago, text: clean(body.join(' '), 1000), likes, videoCaption: clean(cap.join(' '), 400) });
    i = j - 1;
  }
  return { comments, unparsed };
}

/**
 * Halaman satu posting Instagram (innerText). Header: nick, nick, umur; lalu caption; lalu komentar (nick, umur, isi, kontrol) atau "No comments yet".
 * CATATAN: format komentar IG belum terverifikasi dengan komentar nyata (semua posting akun masih 0 komentar saat parser ditulis);
 * bagian "No comments yet" sudah terverifikasi. Pemanggil menandai perlu_manual bila halaman jelas punya komentar tetapi parser tak menemukannya.
 */
export function parseInstagramPost(text) {
  let L = lines(text);
  const end = L.findIndex((l) => IG_END.test(l));
  if (end >= 0) L = L.slice(0, end);
  const h = L.findIndex((l, i) => i <= 4 && AGO_RE.test(l));
  const body = h >= 0 ? L.slice(h + 1) : L;
  const noComments = body.some((l) => /^No comments yet\.?$/i.test(l));
  const isStart = (i) => /^[A-Za-z0-9._]{1,30}$/.test(body[i] ?? '') && AGO_RE.test(body[i + 1] ?? '') && !/^\d+$/.test(body[i] ?? '');
  const cap = []; let i = 0;
  while (i < body.length && !isStart(i) && !/^(No comments yet\.?|Start the conversation\.?)$/i.test(body[i])) cap.push(body[i++]);
  const comments = []; let unparsed = 0;
  for (; i < body.length; i++) {
    if (!isStart(i)) continue;
    const nickname = body[i]; const ago = body[i + 1]; let j = i + 2; const t = []; let likes = null;
    while (j < body.length && !isStart(j) && !CONTROL_IG.test(body[j])) {
      const lk = /^(\d+) likes?$/i.exec(body[j]); if (lk) likes = Number(lk[1]); else t.push(body[j]);
      j++;
    }
    while (j < body.length && !isStart(j) && (CONTROL_IG.test(body[j]) || /^\d+ likes?$/i.test(body[j]))) { const lk = /^(\d+) likes?$/i.exec(body[j]); if (lk) likes = Number(lk[1]); j++; }
    if (!t.length) unparsed++; else comments.push({ nickname: clean(nickname, 80), ago, text: clean(t.join(' '), 1000), likes });
    i = j - 1;
  }
  return { caption: clean(cap.join(' '), 600), comments, noComments, unparsed };
}

// ── Klasifikasi (aturan kode; LLM tidak dipakai) ──────────────────────────────────────────────
const RX = {
  spam: /(https?:\/\/|www\.|wa\.me|t\.me|bit\.ly|\bslot\b|gacor|\bjudi\b|togel|cuan cepat|f4f|follow back|followback|sub4sub|cek bio|klik link|check my|dm me|promo murah)/i,
  keluhan: /\b(salah|keliru|hoax|hoaks|bohong|bohongan|ngawur|menyesatkan|tidak benar|gak benar|ga benar|gak bener|ga bener|tidak akurat|clickbait|sampah|jelek|tidak setuju|gak setuju|ga setuju|kecewa|lebay)\b/i,
  minat: /\b(link|linknya|tautan|kelas|kursus|course|training|pelatihan|workshop|webinar|harga|biaya|daftar|pendaftaran|beli|order|template|prompt|ebook|modul|jual|dijual|tutorial|ajarin|ajari|belajar dimana|belajar di mana|mau belajar|mau ikut|mau join|join)\b/i,
  pertanyaan: /(\?|^(apa|apakah|kenapa|mengapa|gimana|bagaimana|siapa|kapan|dimana|di mana|berapa|bisa|boleh|emang|emangnya|kok|bukannya)\b)/i,
  pujian: /\b(bagus|keren|mantap|makasih|terima kasih|thanks|thx|bermanfaat|informatif|suka|top|good|nice|helpful|lanjutkan|semangat|josss?)\b|[👍❤🔥👏🙏💯]/iu,
};

/** { kind, signals, needsOwner } dari teks komentar. Prioritas: spam > keluhan > minat > pertanyaan > pujian > lain. */
export function classifyComment(text) {
  const t = String(text ?? '').toLowerCase().trim();
  for (const kind of ['spam', 'keluhan', 'minat', 'pertanyaan', 'pujian']) {
    const m = RX[kind].exec(t);
    if (m) return { kind, signals: [clean(m[0], 30)], needsOwner: kind === 'minat' || kind === 'keluhan' };
  }
  return { kind: 'lain', signals: [], needsOwner: false };
}

// ── Pemetaan video -> konten kita ───────────────────────────────────────────────────────────
export const normCaption = (s) => String(s ?? '').toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** index: [{content, caption}] urut paling baru dulu. Cocok bila awal caption sama (min. 25 karakter, maks. 60). Tidak cocok -> null. */
export function matchContent(title, index) {
  const a = normCaption(title);
  for (const e of index ?? []) {
    const b = normCaption(e.caption);
    const n = Math.min(a.length, b.length, 60);
    if (n >= 25 && a.slice(0, n) === b.slice(0, n)) return e.content;
  }
  return null;
}

export const commentId = (platform, postKey, nickname, text) =>
  createHash('sha1').update([platform, postKey, nickname.toLowerCase(), String(text).toLowerCase().replace(/\s+/g, ' ')].join('|')).digest('hex').slice(0, 16);

/**
 * Ubah hasil parser menjadi baris komentar siap simpan.
 * raw: [{nickname, ago, text, likes, post:{key,title,url?}}]; index: lihat matchContent.
 */
export function toCommentRows({ platform, raw, index, nowMs, ownNicks = OWN_NICKS, ownRe = null }) {
  const own = new Set(ownNicks.map((n) => n.toLowerCase()));
  return raw.map((r) => {
    const c = classifyComment(r.text);
    const isOwn = own.has(r.nickname.toLowerCase()) || !!(ownRe && ownRe.test(r.nickname));
    const title = r.post.title ? clean(r.post.title, 200) : '(video tidak terbaca)';
    return {
      id: commentId(platform, r.post.key, r.nickname, r.text), platform,
      content: r.post.title ? matchContent(r.post.title, index) : null,
      post: { key: clean(r.post.key, 120), title, url: r.post.url ?? null },
      nickname: r.nickname, text: r.text, likes: r.likes ?? null, ago: r.ago ?? null, commentedAt: commentedAtOf(r.ago, nowMs),
      kind: isOwn ? 'lain' : c.kind, signals: isOwn ? [] : c.signals, needsOwner: isOwn ? false : c.needsOwner, own: isOwn,
      capturedAt: new Date(nowMs).toISOString(),
    };
  });
}

/** Kelompokkan per video: judul, konten, jumlah per jenis, dan komentar yang perlu owner. Komentar akun sendiri tidak dihitung. */
export function groupByVideo(rows) {
  const map = new Map();
  for (const r of rows) {
    if (r.own) continue;
    const k = `${r.platform}|${r.post.key}`;
    let g = map.get(k);
    if (!g) { g = { platform: r.platform, content: r.content ?? null, title: r.post.title, url: r.post.url ?? null, total: 0, byKind: {}, needsOwner: 0, comments: [] }; map.set(k, g); }
    g.total++; g.byKind[r.kind] = (g.byKind[r.kind] ?? 0) + 1; if (r.needsOwner) g.needsOwner++;
    g.comments.push({ id: r.id, nickname: r.nickname, text: r.text, kind: r.kind, ago: r.ago, needsOwner: r.needsOwner });
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}
