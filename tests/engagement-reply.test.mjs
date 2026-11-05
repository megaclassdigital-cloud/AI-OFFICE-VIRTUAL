import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReplyPrompt, checkDraft, eligibleForDraft, openerOf, parseReplies, videoFacts, wantsPromo } from '../scripts/engagement/reply-core.mjs';
import { draftReplies, readDrafts } from '../scripts/engagement/reply-draft.mjs';

const CAP = 'Google mengumumkan bahwa sekolah K-12 yang menolak alat AI akan kehilangan akses Google Search. Sumber: ABC News. #GoogleK12 #AI';
const row = (o = {}) => ({ id: 'aaaaaaaaaaaaaaaa', platform: 'tiktok', content: 'EDU-449', post: { key: 'k', title: CAP.slice(0, 60) }, nickname: 'blackzero0702', text: 'bukannya ai google itu malah rugi besar ya ?', kind: 'pertanyaan', needsOwner: false, own: false, ...o });

describe('gerbang kelayakan: siapa yang boleh dibalas model', () => {
  it('pertanyaan, pujian, lain boleh', () => {
    for (const kind of ['pertanyaan', 'pujian', 'lain']) expect(eligibleForDraft(row({ kind })).ok).toBe(true);
  });
  it('minat dan keluhan (ke owner), spam, dan akun sendiri tidak', () => {
    expect(eligibleForDraft(row({ kind: 'minat', needsOwner: true })).ok).toBe(false);
    expect(eligibleForDraft(row({ kind: 'keluhan', needsOwner: true })).ok).toBe(false);
    expect(eligibleForDraft(row({ kind: 'spam' })).ok).toBe(false);
    expect(eligibleForDraft(row({ own: true })).ok).toBe(false);
  });
});

describe('bahan fakta dan prompt', () => {
  it('fakta = caption video tanpa hashtag/tautan; komentar ikut di prompt dengan id', () => {
    const facts = videoFacts(row(), [{ content: 'EDU-449', caption: CAP }]);
    expect(facts).toBe('Google mengumumkan bahwa sekolah K-12 yang menolak alat AI akan kehilangan akses Google Search. Sumber: ABC News.');
    const p = buildReplyPrompt([{ row: row(), facts }]);
    expect(p).toContain('id: aaaaaaaaaaaaaaaa'); expect(p).toContain('bukannya ai google');
  });
  it('parseReplies membaca JSON polos atau dalam blok kode; sampah -> []', () => {
    expect(parseReplies('```json\n[{"id":"a","reply":" halo "}]\n```')).toEqual([{ id: 'a', reply: 'halo' }]);
    expect(parseReplies('maaf tidak bisa')).toEqual([]);
    expect(parseReplies('[{"id":1}]')).toEqual([]);
  });
});

describe('gerbang kode atas draf model', () => {
  const ok = (t) => checkDraft(t, { row: row(), facts: videoFacts(row(), [{ content: 'EDU-449', caption: CAP }]) });
  it('balasan ramah dan singkat lolos', () => {
    expect(ok('Bisa jadi sih, emang banyak yang beda pendapat soal ini. Menurutmu gimana? 😄')).toEqual({ ok: true, reasons: [] });
  });
  it('menolak: tautan, hashtag, @mention, janji/ajakan, frasa kaku, menyebut diri AI, terlalu panjang, emoji kebanyakan', () => {
    const bad = [
      ['cek https://x.co ya', 'tautan'], ['seru #AI', 'hashtag'], ['halo @kak', '@mention'], ['DM aja ya kak', 'janji'], ['nanti kita bahas tutorialnya', 'janji'],
      ['Sangat menarik pendapat kamu', 'kaku'], ['Sebagai AI saya setuju', 'AI'], ['ya ' + 'a'.repeat(230), '160'], ['Hal ini tidak benar', 'baku'], ['Namun menurut saya begitu', 'baku'], ['mantap 😄😄😄', 'emoji'],
    ];
    for (const [t, key] of bad) { const r = ok(t); expect(r.ok, t).toBe(false); expect(r.reasons.join(' ')).toMatch(new RegExp(key, 'i')); }
  });
  it('balasan yang rapi tapi tanpa nuansa gaul ditolak (tes native)', () => {
    expect(ok('Itu pendapat yang cukup masuk akal, menurutmu bagaimana?').reasons.join()).toMatch(/belum terdengar santai|terlalu baku/);
    expect(ok('Nah itu dia, emang bikin mikir yaa').ok).toBe(true);
  });
  it('variasi: pembuka yang sama dengan balasan terakhir ditolak, dan pembuka terlarang disebut di prompt', () => {
    const facts = videoFacts(row(), [{ content: 'EDU-449', caption: CAP }]);
    expect(openerOf('Wkwk, iya sih!')).toBe('wkwk iya');
    const r = checkDraft('wkwk iya sih, emang gitu', { row: row(), facts, recentOpeners: ['wkwk iya'] });
    expect(r.ok).toBe(false); expect(r.reasons.join()).toMatch(/pembuka/);
    expect(checkDraft('nah itu dia, emang gitu', { row: row(), facts, recentOpeners: ['wkwk iya'] }).ok).toBe(true);
    expect(buildReplyPrompt([{ row: row(), facts }], { avoidOpeners: ['wkwk iya'] })).toContain('JANGAN membuka balasan dengan: "wkwk iya"');
  });
  it('angka yang tidak ada di caption atau komentar ditolak (tidak mengarang fakta)', () => {
    const r = ok('Katanya kerugiannya 40 persen lho'); expect(r.ok).toBe(false); expect(r.reasons.join()).toMatch(/angka tidak ada di sumber: 40/);
    expect(ok('Di K-12 itu emang kebijakan baru ya').ok).toBe(true);
  });
  it('menyalin komentar mentah-mentah ditolak', () => {
    expect(ok('bukannya ai google itu malah rugi besar ya ?').reasons.join()).toMatch(/menyalin/);
  });
});

describe('ajakan follow: hanya bila konteks komentar membuka peluang (bukan jadwal acak)', () => {
  const w = (text, kind = 'pujian', recent = []) => wantsPromo(row({ text, kind }), recent);
  it('peluang: komentator menghargai info atau tertarik info/tren berikutnya', () => {
    expect(w('makasih infonya kak, bermanfaat banget')).toBe(true);
    expect(w('wah baru tau, kapan ada bahasan lagi?', 'pertanyaan')).toBe(true);
    expect(w('keren, nungguin update tren AI berikutnya')).toBe(true);
  });
  it('bukan peluang: debat/skeptis, komentar biasa tanpa minat, atau jenis lain', () => {
    expect(w('bukannya ai google itu malah rugi besar ya ?', 'pertanyaan')).toBe(false);
    expect(w('emang bener ini terbaru? masa sih', 'pertanyaan')).toBe(false);
    expect(w('wkwk lucu')).toBe(false);
    expect(wantsPromo(row({ text: 'update dong', kind: 'keluhan', needsOwner: true }))).toBe(false);
  });
  it('batas: tidak lebih dari satu ajakan dalam tiga draf terakhir, walau peluangnya ada', () => {
    expect(w('makasih infonya kak, bermanfaat', 'pujian', [false, true, false])).toBe(false);
    expect(w('makasih infonya kak, bermanfaat', 'pujian', [true, false, false, false])).toBe(true);
  });
  it('prompt menandai BOLEH/TIDAK; gerbang: follow saat TIDAK ditolak, jualan selalu ditolak, BOLEH tidak wajib dipakai', () => {
    const p = buildReplyPrompt([{ row: row(), facts: '', promo: true }, { row: row({ id: 'bbbbbbbbbbbbbbbb' }), facts: '', promo: false }]);
    expect(p).toContain('Ajakan follow: BOLEH'); expect(p).toContain('Ajakan follow: TIDAK');
    const base = { row: row(), facts: '' };
    expect(checkDraft('follow aja lah biar nggak ketinggalan tren AI-nya', { ...base, promo: true }).ok).toBe(true);
    expect(checkDraft('sama-sama yaa, seneng kalau kepake', { ...base, promo: true }).ok).toBe(true);
    expect(checkDraft('follow dong biar tau kabarnya, emang seru', { ...base, promo: false }).reasons.join()).toMatch(/follow padahal tidak/);
    expect(checkDraft('follow aja, nanti ada diskon kelas lho', { ...base, promo: true }).ok).toBe(false);
    expect(checkDraft('mau beli produknya? emang keren sih', { ...base }).reasons.join()).toMatch(/jualan/);
  });
});

describe('draftReplies (model palsu)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rd-'));
  const commentFile = path.join(dir, 'comments.jsonl'); const draftFile = path.join(dir, 'drafts.jsonl');
  const rows = [row(), row({ id: 'bbbbbbbbbbbbbbbb', kind: 'minat', needsOwner: true, text: 'link kelasnya mana' }), row({ id: 'cccccccccccccccc', own: true })];
  writeFileSync(commentFile, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const index = [{ content: 'EDU-449', caption: CAP }];

  it('satu panggilan untuk komentar layak saja; minat dan akun sendiri dilewati; draf lolos gerbang disimpan', async () => {
    let prompts = 0;
    const call = async (p) => { prompts++; expect(p).not.toContain('link kelasnya'); return { text: '[{"id":"aaaaaaaaaaaaaaaa","reply":"Bisa jadi sih, menurutmu sisi mana yang lebih kuat?"}]', costUsd: 0.0003, tokens: 1700 }; };
    const r = await draftReplies({ call, commentFile, draftFile, index });
    expect(prompts).toBe(1); expect(r.called).toBe(true);
    expect(r.drafts).toHaveLength(1); expect(r.drafts[0]).toMatchObject({ status: 'draf', commentId: 'aaaaaaaaaaaaaaaa', model: 'haiku' });
    expect(r.skipped.map((s) => s.id).sort()).toEqual(['bbbbbbbbbbbbbbbb', 'cccccccccccccccc']);
    expect(readDrafts(draftFile)).toHaveLength(1);
  });
  it('dijalankan ulang: sudah ada draf -> tidak ada panggilan model sama sekali (biaya 0)', async () => {
    const call = async () => { throw new Error('tidak boleh dipanggil'); };
    const r = await draftReplies({ call, commentFile, draftFile, index });
    expect(r.called).toBe(false); expect(readDrafts(draftFile)).toHaveLength(1);
  });
  it('draf yang melanggar gerbang disimpan sebagai ditolak-gerbang dengan alasan, dan boleh dicoba lagi', async () => {
    const d2 = path.join(dir, 'drafts2.jsonl');
    const bad = async () => ({ text: '[{"id":"aaaaaaaaaaaaaaaa","reply":"Cek link di bio ya"}]', costUsd: 0, tokens: 1 });
    const r = await draftReplies({ call: bad, commentFile, draftFile: d2, index });
    expect(r.drafts[0]).toMatchObject({ status: 'ditolak-gerbang' }); expect(r.drafts[0].reasons.join()).toMatch(/janji/);
    const good = async () => ({ text: '[{"id":"aaaaaaaaaaaaaaaa","reply":"Bisa jadi sih, banyak yang mikir gitu juga."}]', costUsd: 0, tokens: 1 });
    expect((await draftReplies({ call: good, commentFile, draftFile: d2, index })).drafts[0].status).toBe('draf');
  });
  it('--dry tidak menulis berkas', async () => {
    const d3 = path.join(dir, 'drafts3.jsonl');
    await draftReplies({ dry: true, call: async () => ({ text: '[]', costUsd: 0, tokens: 1 }), commentFile, draftFile: d3, index });
    expect(readDrafts(d3)).toEqual([]);
  });
});
