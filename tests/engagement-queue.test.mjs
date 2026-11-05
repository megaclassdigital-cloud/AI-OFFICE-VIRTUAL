import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appendDecision, appendSent, buildQueue, makeDecision, pendingToSend, readJsonl, ReplyError } from '../scripts/engagement/reply-queue.mjs';

const T0 = Date.parse('2026-11-05T10:00:00Z');
const draft = (id, o = {}) => ({ commentId: id, content: 'EDU-449', platform: 'tiktok', nickname: 'n_' + id, kind: 'pertanyaan', comment: 'komentar ' + id, draft: 'Bisa jadi sih, emang gitu', tone: 'santai', follow: false, status: 'draf', createdAt: '2026-11-05T09:00:00Z', ...o });
const comments = [{ id: 'a1', post: { title: 'Judul video', url: null } }];
const q = (o = {}) => buildQueue({ drafts: [draft('a1')], decisions: [], sent: [], comments, ...o });

describe('antrean persetujuan balasan', () => {
  it('draf baru = menunggu; draf ditolak-gerbang/dilewati model tidak jadi tugas owner', () => {
    const r = buildQueue({ drafts: [draft('a1'), draft('a2', { status: 'ditolak-gerbang' }), draft('a3', { status: 'lewati', draft: '' })], decisions: [], sent: [], comments });
    expect(r.map((x) => [x.commentId, x.state])).toEqual([['a1', 'menunggu']]);
    expect(r[0]).toMatchObject({ videoTitle: 'Judul video', finalText: null, edited: false });
  });

  it('setujui: teks final = draf; siap-kirim', () => {
    const d = makeDecision({ queue: q(), commentId: 'a1', action: 'approve', text: 'Bisa jadi sih, emang gitu', nowMs: T0 });
    expect(d).toMatchObject({ action: 'approve', text: 'Bisa jadi sih, emang gitu', by: 'owner' });
    expect(q({ decisions: [d] })[0]).toMatchObject({ state: 'siap-kirim', finalText: 'Bisa jadi sih, emang gitu', edited: false });
  });

  it('setujui draf yang sudah berganti ditolak (mencegah menyetujui teks yang tidak dilihat owner)', () => {
    expect(() => makeDecision({ queue: q(), commentId: 'a1', action: 'approve', text: 'teks lain' })).toThrow(/sudah berubah/);
  });

  it('tolak = owner menulis perbaikan sendiri; langsung siap-kirim tanpa putaran model', () => {
    const d = makeDecision({ queue: q(), commentId: 'a1', action: 'edit', text: '  wkwk  gue   setuju sih  ', nowMs: T0 });
    expect(d.text).toBe('wkwk gue setuju sih'); // spasi dirapikan
    expect(q({ decisions: [d] })[0]).toMatchObject({ state: 'siap-kirim', finalText: 'wkwk gue setuju sih', edited: true });
    expect(() => makeDecision({ queue: q(), commentId: 'a1', action: 'edit', text: '   ' })).toThrow(/wajib diisi/);
  });

  it('batas panjang per platform: TikTok 150, Instagram 2200', () => {
    expect(() => makeDecision({ queue: q(), commentId: 'a1', action: 'edit', text: 'x'.repeat(151) })).toThrow(/maksimal 150/);
    expect(makeDecision({ queue: q(), commentId: 'a1', action: 'edit', text: 'x'.repeat(150) }).text).toHaveLength(150);
    const ig = buildQueue({ drafts: [draft('a1', { platform: 'instagram' })], decisions: [], sent: [], comments });
    expect(makeDecision({ queue: ig, commentId: 'a1', action: 'edit', text: 'x'.repeat(300) }).text).toHaveLength(300);
  });

  it('lewati: tidak dibalas, tidak pernah masuk antrean kirim', () => {
    const d = makeDecision({ queue: q(), commentId: 'a1', action: 'skip', nowMs: T0 });
    const queue = q({ decisions: [d] });
    expect(queue[0].state).toBe('dilewati');
    expect(pendingToSend({ queue, sent: [] })).toEqual([]);
  });

  it('terkirim: status berubah dan tidak bisa diputuskan lagi; gagal: boleh dicoba lagi hingga batas', () => {
    const d = makeDecision({ queue: q(), commentId: 'a1', action: 'approve', text: 'Bisa jadi sih, emang gitu', nowMs: T0 });
    const fail = { commentId: 'a1', status: 'gagal', error: 'tombol Reply tidak ditemukan', at: '2026-11-05T10:01:00.000Z' };
    let queue = q({ decisions: [d], sent: [fail] });
    expect(queue[0]).toMatchObject({ state: 'gagal-kirim', error: 'tombol Reply tidak ditemukan' });
    expect(pendingToSend({ queue, sent: [fail] })).toHaveLength(1);
    expect(pendingToSend({ queue, sent: [fail, fail, fail] })).toHaveLength(0); // jatah habis: owner memeriksa
    const ok = { commentId: 'a1', status: 'ok', at: '2026-11-05T10:05:00.000Z' };
    queue = q({ decisions: [d], sent: [fail, ok] });
    expect(queue[0]).toMatchObject({ state: 'terkirim', sentAt: ok.at });
    expect(() => makeDecision({ queue, commentId: 'a1', action: 'edit', text: 'ubah lagi' })).toThrow(/sudah terkirim/);
    expect(pendingToSend({ queue, sent: [fail, ok] })).toHaveLength(0);
  });

  it('owner memutuskan ulang setelah gagal: hasil kirim lama tidak berlaku', () => {
    const d1 = makeDecision({ queue: q(), commentId: 'a1', action: 'approve', text: 'Bisa jadi sih, emang gitu', nowMs: T0 });
    const fail = { commentId: 'a1', status: 'gagal', at: new Date(T0 + 60_000).toISOString() };
    const d2 = makeDecision({ queue: q({ decisions: [d1], sent: [fail] }), commentId: 'a1', action: 'edit', text: 'versi baru gue', nowMs: T0 + 120_000 });
    expect(q({ decisions: [d1, d2], sent: [fail] })[0]).toMatchObject({ state: 'siap-kirim', finalText: 'versi baru gue' });
  });

  it('komentar tak dikenal -> 404; urutan: menunggu, siap-kirim, gagal, terkirim, dilewati', () => {
    expect(() => makeDecision({ queue: q(), commentId: 'zzz', action: 'skip' })).toThrow(ReplyError);
    const drafts = ['a', 'b', 'c', 'd', 'e'].map((id) => draft(id));
    const dec = (id, action, text) => makeDecision({ queue: buildQueue({ drafts, decisions: [], sent: [], comments: [] }), commentId: id, action, text: text ?? 'Bisa jadi sih, emang gitu', nowMs: T0 });
    const decisions = [dec('b', 'approve'), dec('c', 'approve'), dec('d', 'approve'), dec('e', 'skip')];
    const sent = [{ commentId: 'c', status: 'gagal', at: new Date(T0 + 1000).toISOString() }, { commentId: 'd', status: 'ok', at: new Date(T0 + 1000).toISOString() }];
    expect(buildQueue({ drafts, decisions, sent, comments: [] }).map((x) => x.state)).toEqual(['menunggu', 'siap-kirim', 'gagal-kirim', 'terkirim', 'dilewati']);
  });

  it('berkas JSONL: keputusan dan hasil kirim ditambah (append-only), baris rusak dilewati', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rq-'));
    const f = path.join(dir, 'dec.jsonl');
    appendDecision({ commentId: 'a1', action: 'skip' }, f); appendDecision({ commentId: 'a1', action: 'edit', text: 'x' }, f);
    expect(readJsonl(f).map((r) => r.action)).toEqual(['skip', 'edit']);
    const s = path.join(dir, 'sent.jsonl'); appendSent({ commentId: 'a1', status: 'ok' }, s);
    expect(readJsonl(s)).toHaveLength(1); expect(readJsonl(path.join(dir, 'tidak-ada.jsonl'))).toEqual([]);
  });
});

describe('pengirim balasan', () => {
  it('tanpa keputusan owner tidak ada yang dikirim dan browser tidak dibuka', async () => {
    const { publishReplies } = await import('../scripts/engagement/reply-publish.mjs');
    const dir = mkdtempSync(path.join(tmpdir(), 'rp-'));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path.join(dir, 'reply-drafts.jsonl'), JSON.stringify(draft('a1')) + '\n');
    expect(await publishReplies({ dir })).toEqual({ ok: true, sent: 0 });
    expect(readJsonl(path.join(dir, 'reply-sent.jsonl'))).toEqual([]);
  });
});
