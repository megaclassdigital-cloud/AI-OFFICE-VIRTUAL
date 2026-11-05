// reply-queue.mjs — antrean persetujuan balasan komentar (ADR-0006, D-022). KODE MURNI + baca/tulis JSONL kecil. Tanpa LLM, tanpa browser.
// Tiga berkas append-only di workspace/agent/engagement/:
//   reply-drafts.jsonl     draf Haiku (reply-draft.mjs)
//   reply-decisions.jsonl  keputusan owner: approve (pakai draf), edit (teks tulisan owner), skip (tidak dibalas)
//   reply-sent.jsonl       hasil pengiriman oleh reply-publish.mjs: ok | gagal
// Status per komentar = catatan terbaru: menunggu -> siap-kirim -> terkirim | gagal-kirim ; atau dilewati.
// Owner yang menolak draf TIDAK memicu putaran model baru: ia menulis perbaikan sendiri (action "edit") dan teks itu langsung siap kirim.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ENGAGEMENT_DIR } from './store.mjs';

export const DECISION_FILE = path.join(ENGAGEMENT_DIR, 'reply-decisions.jsonl');
export const SENT_FILE = path.join(ENGAGEMENT_DIR, 'reply-sent.jsonl');

/** Batas panjang komentar per platform (TikTok membatasi komentar sekitar 150 karakter). */
export const PLATFORM_MAX = Object.freeze({ tiktok: 150, instagram: 2200 });
export const MAX_OWNER_TEXT = 2200;

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch { /* baris rusak: lewati */ } }
  return out;
}
const appendLine = (file, obj) => { mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, JSON.stringify(obj) + '\n', 'utf8'); };
const lastBy = (list) => { const m = new Map(); for (const r of list) m.set(r.commentId, r); return m; };

/**
 * Susun tampilan antrean. drafts/decisions/sent: isi berkas (urutan tulis). comments: baris komentar (untuk tautan video).
 * Hanya draf dengan status "draf" yang masuk antrean (ditolak-gerbang/lewati tidak ditampilkan sebagai tugas owner).
 * Mengembalikan [{ commentId, state, ...}] urut: menunggu, siap-kirim, gagal-kirim, terkirim, dilewati (terbaru dulu di tiap kelompok).
 */
export function buildQueue({ drafts, decisions, sent, comments = [] }) {
  const dec = lastBy(decisions); const snt = lastBy(sent);
  const cm = new Map(comments.map((c) => [c.id, c]));
  const latestDraft = lastBy(drafts.filter((d) => d.status === 'draf'));
  const out = [];
  for (const d of latestDraft.values()) {
    const decision = dec.get(d.commentId) ?? null;
    const s0 = snt.get(d.commentId) ?? null;
    const s = s0 && decision && String(s0.at) >= String(decision.at) ? s0 : null; // hasil kirim lama tidak berlaku bila owner memutuskan ulang sesudahnya
    const c = cm.get(d.commentId);
    let state = 'menunggu'; let finalText = null;
    if (decision?.action === 'skip') state = 'dilewati';
    else if (decision) { finalText = decision.text; state = 'siap-kirim'; }
    if (decision && decision.action !== 'skip' && s) state = s.status === 'ok' ? 'terkirim' : 'gagal-kirim';
    out.push({
      commentId: d.commentId, state, platform: d.platform, content: d.content ?? null, nickname: d.nickname, kind: d.kind, comment: d.comment,
      videoTitle: c?.post?.title ?? null, postUrl: c?.post?.url ?? null, tone: d.tone ?? null, follow: d.follow === true,
      draft: d.draft, finalText, edited: decision?.action === 'edit', decidedAt: decision?.at ?? null, sentAt: s?.at ?? null, error: s?.status === 'gagal' ? (s.error ?? 'gagal') : null,
      createdAt: d.createdAt,
    });
  }
  const order = { menunggu: 0, 'siap-kirim': 1, 'gagal-kirim': 2, terkirim: 3, dilewati: 4 };
  return out.sort((a, b) => order[a.state] - order[b.state] || String(b.createdAt).localeCompare(String(a.createdAt)));
}

export class ReplyError extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }

/**
 * Validasi dan susun catatan keputusan owner. Murni (tidak menulis). action: approve | edit | skip.
 * approve: teks yang disetujui HARUS sama dengan draf saat ini (mencegah menyetujui draf yang sudah berganti).
 * edit: teks owner (wajib, dalam batas platform). skip: tanpa teks.
 */
export function makeDecision({ queue, commentId, action, text, nowMs = Date.now() }) {
  const item = queue.find((q) => q.commentId === commentId);
  if (!item) throw new ReplyError('komentar tidak ada di antrean', 404);
  if (item.state === 'terkirim') throw new ReplyError('balasan ini sudah terkirim', 409);
  if (!['approve', 'edit', 'skip'].includes(action)) throw new ReplyError('action harus approve, edit, atau skip');
  const base = { commentId, action, at: new Date(nowMs).toISOString(), by: 'owner', platform: item.platform };
  if (action === 'skip') return { ...base, text: null };
  const t = String(action === 'approve' ? (item.draft ?? '') : (text ?? '')).replace(/\s+/g, ' ').trim();
  if (action === 'approve') {
    if (String(text ?? '').replace(/\s+/g, ' ').trim() !== t) throw new ReplyError('draf sudah berubah; muat ulang halaman', 409);
  }
  if (!t) throw new ReplyError(action === 'edit' ? 'teks perbaikan wajib diisi' : 'draf kosong tidak bisa disetujui');
  const max = Math.min(PLATFORM_MAX[item.platform] ?? 2200, MAX_OWNER_TEXT);
  if (t.length > max) throw new ReplyError(`maksimal ${max} karakter untuk ${item.platform} (sekarang ${t.length})`);
  return { ...base, text: t };
}

export const appendDecision = (rec, file = DECISION_FILE) => appendLine(file, rec);
export const appendSent = (rec, file = SENT_FILE) => appendLine(file, rec);

/** Item yang siap dikirim publisher: sudah diputuskan owner, belum terkirim, dan belum gagal lebih dari maxAttempts kali. */
export function pendingToSend({ queue, sent, maxAttempts = 3 }) {
  const fails = new Map();
  for (const s of sent) if (s.status !== 'ok') fails.set(s.commentId, (fails.get(s.commentId) ?? 0) + 1);
  return queue.filter((q) => (q.state === 'siap-kirim' || q.state === 'gagal-kirim') && (fails.get(q.commentId) ?? 0) < maxAttempts);
}

/** Baca keempat berkas dari folder engagement dan susun antrean. dir bisa diganti (tes, atau outputRoot server). */
export function loadQueue(dir = ENGAGEMENT_DIR) {
  const r = (n) => readJsonl(path.join(dir, n));
  const drafts = r('reply-drafts.jsonl'); const decisions = r('reply-decisions.jsonl'); const sent = r('reply-sent.jsonl'); const comments = r('comments.jsonl');
  return { drafts, decisions, sent, comments, queue: buildQueue({ drafts, decisions, sent, comments }) };
}
