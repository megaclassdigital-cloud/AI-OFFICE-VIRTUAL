import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agoToMs, classifyComment, groupByVideo, matchContent, parseInstagramPost, parseTikTokComments, toCommentRows, commentId } from '../scripts/engagement/comments-core.mjs';
import { appendComments, readComments } from '../scripts/engagement/comments-store.mjs';

const NOW = Date.parse('2026-11-05T08:00:00Z');
const CAP = 'Google mengumumkan bahwa sekolah K-12 yang menolak alat AI akan kehilangan akses Google Search. Ini adalah pilihan all-or-nothing yang mengubah lanskap pendidikan digital. Sumber: ABC News. #GoogleK12 #AI #Pendidikan #Kebijakan #Sekolah #EdukasiAI';
const ROBOT = 'Trend pertarungan robot humanoid berkembang pesat di China dan dunia. Sumber: Reuters.';

// Teks nyata TikTok Studio > Komentar (5 Nov 2026) untuk komentar pertama; dua komentar berikutnya sintetis dengan struktur yang sama.
const TT = `All comments
Posted by all
Follower count
Comment date
blackzero0702
·
44m ago
bukannya ai google itu malah rugi besar ya ? 😏😏😏 bagus dong siswa search aja 😁😁😁
0
Reply
Delete
${CAP}
andi_pelajar
·
2h ago
link kelasnya dimana kak?
3
Reply
Delete
${ROBOT}
edukasiai.co.id
·
1h ago
Terima kasih sudah mampir!
0
Reply
Delete
${ROBOT}`;

const INDEX = [
  { content: 'EDU-449', caption: CAP },
  { content: 'EDU-281', caption: ROBOT },
];
const toRaw = (comments) => comments.map((c) => ({ ...c, post: { key: 'tt:' + c.videoCaption.slice(0, 60).toLowerCase(), title: c.videoCaption } }));

describe('parser komentar TikTok Studio', () => {
  const r = parseTikTokComments(TT);
  it('membaca nickname, isi, like, dan video yang dikomentari untuk tiap komentar', () => {
    expect(r.unparsed).toBe(0);
    expect(r.comments).toHaveLength(3);
    expect(r.comments[0]).toMatchObject({ nickname: 'blackzero0702', ago: '44m ago', likes: 0, videoCaption: CAP });
    expect(r.comments[0].text).toMatch(/^bukannya ai google/);
    expect(r.comments[1]).toMatchObject({ nickname: 'andi_pelajar', text: 'link kelasnya dimana kak?', likes: 3 });
    expect(r.comments[1].videoCaption).toMatch(/^Trend pertarungan robot/);
  });
  it('halaman tanpa komentar -> kosong (tidak mengarang)', () => {
    expect(parseTikTokComments('All comments\nPosted by all\nNo comments yet')).toEqual({ comments: [], unparsed: 0 });
  });
  it('blok tanpa tombol Reply dihitung tak terurai, bukan ditebak', () => {
    const r2 = parseTikTokComments('x_user\n·\n1h ago\nhalo tanpa kontrol');
    expect(r2.comments).toHaveLength(0); expect(r2.unparsed).toBe(1);
  });
});

describe('parser posting Instagram', () => {
  it('posting nyata tanpa komentar: caption terbaca, noComments true, tidak ada komentar karangan', () => {
    const t = 'edukasiai.co.id\nedukasiai.co.id\n \n5h\nGoogle mengumumkan bahwa sekolah K-12.\n\n#GoogleK12 #AI\nNo comments yet.\nStart the conversation.\nView insights\nBoost post\n1\n5 hours ago';
    const p = parseInstagramPost(t);
    expect(p.noComments).toBe(true); expect(p.comments).toEqual([]);
    expect(p.caption).toBe('Google mengumumkan bahwa sekolah K-12. #GoogleK12 #AI');
  });
  it('komentar (format dugaan, belum diverifikasi dengan komentar nyata): nick, umur, isi, like; berhenti di View insights', () => {
    const t = 'edukasiai.co.id\nedukasiai.co.id\n5h\nCaption saja\nrina.ai\n3h\nmantap infonya\n2 likes\nReply\nbudi_99\n1h\nkelasnya ada?\nReply\nView insights\nBoost post';
    const p = parseInstagramPost(t);
    expect(p.caption).toBe('Caption saja');
    expect(p.comments.map((c) => [c.nickname, c.text, c.likes])).toEqual([['rina.ai', 'mantap infonya', 2], ['budi_99', 'kelasnya ada?', null]]);
  });
});

describe('klasifikasi komentar (aturan kode)', () => {
  const k = (t) => classifyComment(t).kind;
  it('jenis utama', () => {
    expect(k('link kelasnya dimana kak?')).toBe('minat');
    expect(k('ini hoax, menyesatkan')).toBe('keluhan');
    expect(k('apakah ini berlaku di Indonesia?')).toBe('pertanyaan');
    expect(k('mantap infonya 🔥')).toBe('pujian');
    expect(k('cek bio ya https://wa.me/123')).toBe('spam');
    expect(k('😮')).toBe('lain');
  });
  it('komentar skeptis campuran (tanya + "bagus") jatuh ke pertanyaan; minat dan keluhan wajib ke owner', () => {
    expect(k('bukannya ai google itu malah rugi besar ya ? 😏 bagus dong siswa search aja')).toBe('pertanyaan');
    expect(classifyComment('harga kelasnya berapa').needsOwner).toBe(true);
    expect(classifyComment('ini salah').needsOwner).toBe(true);
    expect(classifyComment('keren').needsOwner).toBe(false);
  });
});

describe('pemetaan video -> konten dan baris komentar', () => {
  const rows = toCommentRows({ platform: 'tiktok', nowMs: NOW, index: INDEX, raw: toRaw(parseTikTokComments(TT).comments) });
  it('caption video cocok dengan paket yang diposting -> kode EDU; waktu komentar diperkirakan dari umur relatif', () => {
    expect(rows[0].content).toBe('EDU-449'); expect(rows[1].content).toBe('EDU-281');
    expect(rows[0].commentedAt).toBe(new Date(NOW - 44 * 60_000).toISOString());
    expect(agoToMs('2 days ago')).toBe(2 * 86_400_000); expect(agoToMs('10-28')).toBeNull();
  });
  it('video di luar sistem -> content null (tidak ditebak); caption kosong -> "(video tidak terbaca)"', () => {
    expect(matchContent('Judul video lama yang sama sekali berbeda dari semua konten', INDEX)).toBeNull();
    const r = toCommentRows({ platform: 'tiktok', nowMs: NOW, index: INDEX, raw: [{ nickname: 'x', ago: '1h ago', text: 'halo', likes: 0, post: { key: 'tt:', title: '' } }] });
    expect(r[0]).toMatchObject({ content: null, post: { title: '(video tidak terbaca)' } });
  });
  it('komentar akun sendiri ditandai own dan tidak ikut hitungan per video', () => {
    expect(rows[2]).toMatchObject({ nickname: 'edukasiai.co.id', own: true, needsOwner: false });
    const g = groupByVideo(rows);
    expect(g).toHaveLength(2);
    expect(g.find((v) => v.content === 'EDU-281')).toMatchObject({ total: 1, needsOwner: 1, byKind: { minat: 1 } });
    expect(g.find((v) => v.content === 'EDU-449').comments[0].nickname).toBe('blackzero0702');
  });
});

describe('penyimpanan komentar', () => {
  const rows = toCommentRows({ platform: 'tiktok', nowMs: NOW, index: INDEX, raw: toRaw(parseTikTokComments(TT).comments) });
  it('idempoten: menjalankan ulang tidak menggandakan baris; id stabil terhadap huruf besar dan spasi', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'cm-')), 'comments.jsonl');
    expect(appendComments(rows, { file }).written).toHaveLength(3);
    const again = appendComments(rows, { file });
    expect(again.written).toHaveLength(0); expect(again.skipped).toBe(3);
    expect(readComments(file)).toHaveLength(3);
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(3);
    expect(commentId('tiktok', 'a', 'Nick', 'Halo  dunia')).toBe(commentId('tiktok', 'a', 'nick', 'halo dunia'));
  });
  it('baris tidak valid ditolak seluruhnya (tidak ada tulis sebagian)', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'cm-')), 'comments.jsonl');
    expect(() => appendComments([rows[0], { ...rows[1], kind: 'ngawur' }], { file })).toThrow(/skema/i);
    expect(readComments(file)).toHaveLength(0);
  });
});
