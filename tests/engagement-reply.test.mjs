import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReplyPrompt, buildSystemPrompt, checkDraft, compactBrief, eligibleForDraft, followCapReached, openerOf, parseReplies, videoFacts } from '../scripts/engagement/reply-core.mjs';
import { draftReplies, loadPersona, readDrafts } from '../scripts/engagement/reply-draft.mjs';

const CAP = 'Google mengumumkan bahwa sekolah K-12 yang menolak alat AI akan kehilangan akses Google Search. Sumber: ABC News. #GoogleK12 #AI';
const CAROUSEL = { topic: 'Google K-12 policy', angle: 'Pilihan all-or-nothing bagi sekolah', slides: [{ heading: 'Google buat pilihan sulit', body: 'Sekolah K-12 yang menolak alat AI Google kehilangan akses Search. Diumumkan 3 Nov 2026.' }], sources: [{ source_name: 'ABC News', url: 'https://x' }] };
const BRIEF = compactBrief(CAROUSEL);
const row = (o = {}) => ({ id: 'aaaaaaaaaaaaaaaa', platform: 'tiktok', content: 'EDU-449', post: { key: 'k', title: CAP.slice(0, 60) }, nickname: 'blackzero0702', text: 'bukannya ai google itu malah rugi besar ya ?', kind: 'pertanyaan', needsOwner: false, own: false, ...o });

describe('gerbang kelayakan: siapa yang boleh dibuatkan draf', () => {
  it('pertanyaan, pujian, lain, dan keluhan/hinaan boleh (semua tetap menunggu persetujuan owner)', () => {
    for (const kind of ['pertanyaan', 'pujian', 'lain', 'keluhan']) expect(eligibleForDraft(row({ kind })).ok).toBe(true);
  });
  it('minat produk/kelas (ke owner), spam, dan akun sendiri tidak', () => {
    expect(eligibleForDraft(row({ kind: 'minat', needsOwner: true })).ok).toBe(false);
    expect(eligibleForDraft(row({ kind: 'spam' })).ok).toBe(false);
    expect(eligibleForDraft(row({ own: true })).ok).toBe(false);
  });
});

describe('JSON konten dan urutan baca', () => {
  it('compactBrief: topik, sudut, isi slide, nama sumber (tanpa URL); bentuk tak dikenal -> null', () => {
    const b = JSON.parse(BRIEF);
    expect(b).toMatchObject({ topik: 'Google K-12 policy', sudut: expect.stringContaining('all-or-nothing'), sumber: ['ABC News'] });
    expect(b.slide[0]).toEqual({ judul: 'Google buat pilihan sulit', isi: expect.stringContaining('3 Nov 2026') });
    expect(BRIEF).not.toContain('https://');
    expect(compactBrief({})).toBeNull(); expect(compactBrief(null)).toBeNull();
  });
  it('prompt pengguna: tiap komentar berurutan [1] KOMENTAR lalu [2] JSON KONTEN lalu [3] simpulkan', () => {
    const p = buildReplyPrompt([{ row: row(), facts: BRIEF }]);
    const a = p.indexOf('[1] KOMENTAR'); const b = p.indexOf('[2] JSON KONTEN'); const c = p.indexOf('[3] Simpulkan');
    expect(a).toBeGreaterThan(-1); expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b);
    expect(p).toContain('id: aaaaaaaaaaaaaaaa'); expect(p).toContain('bukannya ai google'); expect(p).toContain('Google K-12 policy');
  });
  it('prompt sistem: persona dulu, lalu aturan keras dan format keluaran; persona asli memuat karakter dan urutan kerja', () => {
    const persona = loadPersona();
    expect(persona).toMatch(/^## Siapa kamu/); expect(persona).toContain('sarkas'); expect(persona).toMatch(/"gue" dan "lo"/);
    expect(checkDraft('lo bisa cek sendiri sumbernya, gue taruh di slide terakhir', { row: row(), facts: BRIEF }).ok).toBe(true); // gue/lo dikenali sebagai bahasa santai expect(persona).toMatch(/Urutan kerja/);
    const sys = buildSystemPrompt(persona);
    expect(sys.indexOf('## Siapa kamu')).toBeLessThan(sys.indexOf('ATURAN KERAS')); expect(sys.indexOf('ATURAN KERAS')).toBeLessThan(sys.indexOf('KELUARAN'));
    expect(sys).toContain('jualan'); // pagar jualan tidak bisa hilang lewat persona
  });
  it('videoFacts: cadangan bila JSON konten tak ada (caption tanpa hashtag/tautan)', () => {
    expect(videoFacts(row(), [{ content: 'EDU-449', caption: CAP }])).toBe('Google mengumumkan bahwa sekolah K-12 yang menolak alat AI akan kehilangan akses Google Search. Sumber: ABC News.');
  });
  it('parseReplies membaca id, reply, tone, follow; tone asing -> null; sampah -> []', () => {
    expect(parseReplies('```json\n[{"id":"a","reply":" halo ","tone":"sarkas","follow":true}]\n```')).toEqual([{ id: 'a', reply: 'halo', tone: 'sarkas', follow: true }]);
    expect(parseReplies('[{"id":"a","reply":"x","tone":"galak"}]')[0]).toMatchObject({ tone: null, follow: false });
    expect(parseReplies('maaf tidak bisa')).toEqual([]); expect(parseReplies('[{"id":1}]')).toEqual([]);
  });
});

describe('gerbang kode atas draf model', () => {
  const ok = (t, extra = {}) => checkDraft(t, { row: row(), facts: BRIEF, ...extra });
  it('balasan santai lolos; sarkas ringan lolos', () => {
    expect(ok('Bisa jadi sih, emang banyak yang beda pendapat soal ini. Menurutmu gimana? 😄')).toEqual({ ok: true, reasons: [] });
    expect(ok('wah iya, sekolah tinggal milih: AI atau Search. pilihan yang bikin senyum kecut sih').ok).toBe(true);
  });
  it('menolak: tautan, hashtag, @mention, janji/ajakan DM, frasa kaku, menyebut diri AI, terlalu panjang, emoji kebanyakan, baku', () => {
    const bad = [
      ['cek https://x.co ya', 'tautan'], ['seru #AI', 'hashtag'], ['halo @kak', '@mention'], ['DM aja ya kak', 'janji'], ['nanti kita bahas tutorialnya', 'janji'],
      ['Sangat menarik pendapat kamu', 'kaku'], ['Sebagai AI saya setuju', 'AI'], ['ya ' + 'a'.repeat(230), '150'], ['mantap 😄😄😄', 'emoji'],
      ['Hal ini tidak benar', 'baku'], ['Namun menurut saya begitu', 'baku'],
    ];
    for (const [t, key] of bad) { const r = ok(t); expect(r.ok, t).toBe(false); expect(r.reasons.join(' ')).toMatch(new RegExp(key, 'i')); }
  });
  it('balasan rapi tapi tanpa nuansa gaul ditolak (tes native), kecuali mode serius', () => {
    expect(ok('Itu pendapat yang cukup masuk akal, menurutmu begitu?').reasons.join()).toMatch(/belum terdengar santai/);
    expect(ok('Itu pendapat yang cukup masuk akal, silakan cek sumber di slide terakhir.', { tone: 'serius' }).ok).toBe(true);
    expect(checkDraft('Silakan cek sumbernya di slide terakhir, kalau ada yang keliru kasih tahu bagian mananya.', { row: row({ kind: 'keluhan' }), facts: BRIEF }).ok).toBe(true);
  });
  it('hinaan dibalas hinaan ditolak, juga dalam mode serius; jualan/produk selalu ditolak', () => {
    expect(ok('dasar bodoh, baca dulu dong', { tone: 'serius' }).reasons.join()).toMatch(/hinaan/);
    expect(ok('mau beli produknya? emang keren sih').reasons.join()).toMatch(/jualan/);
    expect(ok('follow aja, nanti ada diskon kelas lho').ok).toBe(false);
  });
  it('angka yang tidak ada di JSON konten atau komentar ditolak; angka dari JSON konten boleh', () => {
    expect(ok('Katanya kerugiannya 40 persen lho, emang parah').reasons.join()).toMatch(/angka tidak ada di sumber: 40/);
    expect(ok('Diumumkan 3 Nov kemarin sih, emang bikin mikir').ok).toBe(true);
  });
  it('menyalin komentar ditolak; reply kosong = model memilih melewati (ok, skipped)', () => {
    expect(ok('bukannya ai google itu malah rugi besar ya ?').reasons.join()).toMatch(/menyalin/);
    expect(ok('', { tone: 'serius' })).toEqual({ ok: true, reasons: [], skipped: true });
  });
  it('variasi: pembuka sama dengan balasan terakhir ditolak', () => {
    expect(openerOf('Wkwk, iya sih!')).toBe('wkwk iya');
    expect(ok('wkwk iya sih, emang gitu', { recentOpeners: ['wkwk iya'] }).reasons.join()).toMatch(/pembuka/);
    expect(ok('nah itu dia, emang gitu', { recentOpeners: ['wkwk iya'] }).ok).toBe(true);
  });
});

describe('ajakan follow: Haiku yang menilai, kode hanya membatasi frekuensi', () => {
  it('batas: maks 1 ajakan dalam 3 draf terakhir', () => {
    expect(followCapReached([false, true, false])).toBe(true);
    expect(followCapReached([true, false, false, false])).toBe(false);
    expect(followCapReached([])).toBe(false);
  });
  it('ajakan follow lolos bila batas belum tercapai, ditolak bila baru dipakai; tanpa ajakan selalu boleh', () => {
    const t = 'follow aja lah biar nggak ketinggalan tren AI-nya';
    expect(checkDraft(t, { row: row({ kind: 'pujian' }), facts: BRIEF, recentFollow: [false, false] }).ok).toBe(true);
    expect(checkDraft(t, { row: row({ kind: 'pujian' }), facts: BRIEF, recentFollow: [false, true] }).reasons.join()).toMatch(/terlalu sering/);
    expect(checkDraft('nah itu dia, emang bikin mikir yaa', { row: row(), facts: BRIEF, recentFollow: [true] }).ok).toBe(true);
  });
  it('prompt memberi tahu model bila ajakan baru saja dipakai', () => {
    expect(buildReplyPrompt([{ row: row(), facts: BRIEF }], { followRecentlyUsed: true })).toMatch(/JANGAN mengajak follow/);
    expect(buildReplyPrompt([{ row: row(), facts: BRIEF }])).not.toMatch(/JANGAN mengajak follow/);
  });
});

describe('draftReplies (model palsu)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rd-'));
  const commentFile = path.join(dir, 'comments.jsonl');
  const rows = [row(), row({ id: 'bbbbbbbbbbbbbbbb', kind: 'minat', needsOwner: true, text: 'link kelasnya mana' }), row({ id: 'cccccccccccccccc', own: true })];
  writeFileSync(commentFile, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const common = { commentFile, index: [{ content: 'EDU-449', caption: CAP }], briefOf: () => BRIEF, persona: '## Siapa kamu\nasik' };
  const reply = (o) => JSON.stringify([{ id: 'aaaaaaaaaaaaaaaa', reply: 'Bisa jadi sih, menurutmu sisi mana yang lebih kuat?', tone: 'santai', follow: false, ...o }]);

  it('satu panggilan untuk komentar layak; minat dan akun sendiri dilewati; prompt memuat JSON konten dan persona; draf disimpan', async () => {
    const draftFile = path.join(dir, 'd1.jsonl'); let calls = 0;
    const call = async (p, { system }) => { calls++; expect(p).not.toContain('link kelasnya'); expect(p).toContain('Google K-12 policy'); expect(system).toContain('## Siapa kamu\nasik'); return { text: reply({}), costUsd: 0.0003, tokens: 1700 }; };
    const r = await draftReplies({ ...common, call, draftFile });
    expect(calls).toBe(1); expect(r.called).toBe(true);
    expect(r.drafts[0]).toMatchObject({ status: 'draf', commentId: 'aaaaaaaaaaaaaaaa', model: 'haiku', tone: 'santai', follow: false, kind: 'pertanyaan' });
    expect(r.skipped.map((s) => s.id).sort()).toEqual(['bbbbbbbbbbbbbbbb', 'cccccccccccccccc']);
    expect(readDrafts(draftFile)).toHaveLength(1);
  });
  it('dijalankan ulang: sudah ada draf -> tanpa panggilan model (biaya 0)', async () => {
    const draftFile = path.join(dir, 'd2.jsonl');
    await draftReplies({ ...common, call: async () => ({ text: reply({}), costUsd: 0, tokens: 1 }), draftFile });
    const r = await draftReplies({ ...common, call: async () => { throw new Error('tidak boleh dipanggil'); }, draftFile });
    expect(r.called).toBe(false); expect(readDrafts(draftFile)).toHaveLength(1);
  });
  it('draf melanggar gerbang -> ditolak-gerbang beserta alasan, boleh dicoba lagi', async () => {
    const draftFile = path.join(dir, 'd3.jsonl');
    const r = await draftReplies({ ...common, draftFile, call: async () => ({ text: reply({ reply: 'Cek link di bio ya' }), costUsd: 0, tokens: 1 }) });
    expect(r.drafts[0]).toMatchObject({ status: 'ditolak-gerbang' }); expect(r.drafts[0].reasons.join()).toMatch(/janji/);
    expect((await draftReplies({ ...common, draftFile, call: async () => ({ text: reply({}), costUsd: 0, tokens: 1 }) })).drafts[0].status).toBe('draf');
  });
  it('model memilih melewati (reply kosong) -> status lewati; ajakan follow terdeteksi dari isi balasan', async () => {
    const f1 = path.join(dir, 'd4.jsonl');
    expect((await draftReplies({ ...common, draftFile: f1, call: async () => ({ text: reply({ reply: '', tone: 'serius' }), costUsd: 0, tokens: 1 }) })).drafts[0]).toMatchObject({ status: 'lewati', draft: '' });
    const f2 = path.join(dir, 'd5.jsonl');
    expect((await draftReplies({ ...common, draftFile: f2, call: async () => ({ text: reply({ reply: 'seru kan, follow aja lah biar nggak ketinggalan', follow: true }), costUsd: 0, tokens: 1 }) })).drafts[0]).toMatchObject({ status: 'draf', follow: true });
  });
  it('batas follow lintas draf: ajakan kedua langsung setelah ajakan pertama ditolak gerbang', async () => {
    const draftFile = path.join(dir, 'd6.jsonl');
    writeFileSync(draftFile, JSON.stringify({ commentId: 'zzzz', status: 'draf', draft: 'follow dong biar tau kabarnya', follow: true, createdAt: 'x' }) + '\n');
    const r = await draftReplies({ ...common, draftFile, call: async (p) => { expect(p).toMatch(/JANGAN mengajak follow/); return { text: reply({ reply: 'follow aja lah, emang seru', follow: true }), costUsd: 0, tokens: 1 }; } });
    expect(r.drafts[0].status).toBe('ditolak-gerbang'); expect(r.drafts[0].reasons.join()).toMatch(/terlalu sering/);
  });
  it('--dry tidak menulis berkas', async () => {
    const draftFile = path.join(dir, 'd7.jsonl');
    await draftReplies({ ...common, dry: true, draftFile, call: async () => ({ text: '[]', costUsd: 0, tokens: 1 }) });
    expect(readDrafts(draftFile)).toEqual([]);
  });
});
