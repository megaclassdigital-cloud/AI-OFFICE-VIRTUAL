import { test, describe, it, expect } from 'vitest';
import assert from 'node:assert/strict';
import { applyPush, decideNext, applyResult, isoWeek, MIN_FREE_MB, renderGuidelines, parseInterpretations, parseReplies, TASKS, countOpen } from '../scripts/marketing/orchestrator-core.mjs';

const now = new Date('2026-11-17T03:00:00Z');
const ok = { now, freeMemMB: MIN_FREE_MB + 100, openIssues: 0 };

test('RAM tipis: menunggu', () => assert.equal(decideNext({}, { ...ok, freeMemMB: 300 }).code, 'ram'));
test('tugas terbuka: menunggu', () => assert.equal(decideNext({}, { ...ok, openIssues: 1 }).code, 'sibuk'));
test('minggu baru: rencana mingguan dulu', () => assert.equal(decideNext({}, ok).task, 'weekly-plan'));
test('setelah rencana: riset topik', () => assert.equal(decideNext({ weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now), backlinkWeek: isoWeek(now), competitorWeek: isoWeek(now) }, ok).task, 'research-topic'));
test('ada topik: tulis artikel', () => {
  const d = decideNext({ weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now), backlinkWeek: isoWeek(now), competitorWeek: isoWeek(now), pendingTopic: 'Biaya website UMKM' }, ok);
  assert.equal(d.task, 'write-article');
  assert.equal(d.agent, 'Copywriter Artikel');
});
test('kuota harian: menunggu', () => assert.equal(decideNext({ weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now), backlinkWeek: isoWeek(now), competitorWeek: isoWeek(now), day: '2026-11-17', articlesToday: 6 }, ok).code, 'kuota'));
test('penanda TOPIK dibaca kode', () => assert.equal(applyResult({}, 'research-topic', { now }, 'TOPIK: Biaya website UMKM 2026\nalasan').pendingTopic, 'Biaya website UMKM 2026'));
test('tanpa penanda TOPIK: tidak ada topik', () => assert.equal(applyResult({}, 'research-topic', { now }, 'saya bingung').pendingTopic, null));
test('draf tanpa penanda tidak dihitung berhasil', () => {
  const s = applyResult({ pendingTopic: 'x topik panjang' }, 'write-article', { now }, 'selesai');
  assert.equal(s.articlesToday, 0);
  assert.equal(s.failedDrafts, 1);
});
test('draf dengan penanda: menunggu verifikasi, belum dihitung', () => {
  const s = applyResult({ pendingTopic: 'x topik panjang' }, 'write-article', { now }, 'DRAF: workspace/marketing/articles/a.md');
  assert.equal(s.articlesToday, 0);
  assert.equal(s.pendingVerify, 'workspace/marketing/articles/a.md');
});
test('ada draf menunggu: verifikasi oleh Researcher', () => assert.equal(decideNext({ weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now), backlinkWeek: isoWeek(now), competitorWeek: isoWeek(now), pendingVerify: 'a.md' }, ok).task, 'verify-article'));
test('verifikasi SELESAI lanjut ke tugas META (belum dihitung)', () => {
  const s = applyResult({ pendingVerify: 'a.md' }, 'verify-article', { now }, '**VERIFIKASI: SELESAI**');
  assert.equal(s.articlesToday, 0);
  assert.equal(s.pendingVerify, null);
  assert.equal(s.pendingMeta, 'a.md');
  assert.equal(decideNext({ ...s, weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now), backlinkWeek: isoWeek(now), competitorWeek: isoWeek(now) }, ok).task, 'meta-article');
});
test('META valid -> kirim oleh kode; kirim berhasil menghitung artikel', () => {
  let s = applyResult({ pendingMeta: 'a.md' }, 'meta-article', { now }, 'Selesai.\nMETA: {"focus_keyword":"x y"}');
  assert.equal(s.pendingPush.path, 'a.md');
  assert.equal(decideNext(s, { freeMemMB: 1, openIssues: 5 }).action, 'push');
  s = applyPush(s, true);
  assert.equal(s.articlesToday, 1);
  assert.equal(s.pendingPush, null);
});
test('META tak valid 2x -> tetap kirim dengan turunan kode; kirim gagal 2x dilepas', () => {
  let s = applyResult({ pendingMeta: 'a.md' }, 'meta-article', { now }, 'tanpa penanda');
  assert.equal(s.pendingPush, undefined);
  s = applyResult(s, 'meta-article', { now }, 'masih tanpa penanda');
  assert.equal(s.pendingPush.meta, null);
  s = applyPush(s, false);
  assert.ok(s.pendingPush);
  s = applyPush(s, false);
  assert.equal(s.pendingPush, null);
});
test('verifikasi GAGAL tidak menghitung; menyerah setelah 2x', () => {
  let s = applyResult({ pendingVerify: 'a.md' }, 'verify-article', { now }, 'VERIFIKASI: GAGAL sumber tidak ada');
  assert.equal(s.articlesToday, 0);
  assert.equal(s.pendingVerify, 'a.md');
  s = applyResult(s, 'verify-article', { now }, 'tidak ada penanda');
  assert.equal(s.pendingVerify, null);
});

test('penanda TOPIK tahan format markdown tebal', () => {
  const s = applyResult({}, 'research-topic', { now }, 'Mari...\n\n**TOPIK: Berapa Harga Bikin Website Toko Online Custom di Indonesia?**\n\n**Kata kunci:** x');
  assert.equal(s.pendingTopic, 'Berapa Harga Bikin Website Toko Online Custom di Indonesia?');
});

const gid = '3f2a9c1e-5b7d-4e8a-9c01-aabbccddeeff';
test('tafsir arahan didahulukan bila ada arahan menunggu', () => {
  const d = decideNext({ weeklyPlan: isoWeek(now) }, { ...ok, pendingGuidelines: [{ id: gid, raw_text: 'Jangan sebut harga pasti' }] });
  assert.equal(d.task, 'interpret-guidelines');
  assert.equal(d.agent, 'Marketing Manager');
});
test('tugas tafsir memuat id dan teks owner', () => {
  const t = TASKS['interpret-guidelines']({ items: [{ id: gid, raw_text: 'Jangan sebut harga pasti' }] });
  assert.match(t.description, new RegExp(gid));
  assert.match(t.description, /Jangan sebut harga pasti/);
});
test('tafsiran dibaca kode: larangan dan arahan, toleran markdown', () => {
  const r = parseInterpretations('Hasil:\n**ARAHAN ' + gid + ': LARANGAN | scope=artikel | RINGKAS: Jangan sebut harga pasti; pakai kisaran.**\nARAHAN 11111111-2222-3333-4444-555555555555: ARAHAN | scope=semua | RINGKAS: Fokus UMKM kuliner');
  assert.equal(r.length, 2);
  assert.equal(r[0].kind, 'dont');
  assert.equal(r[0].scope, 'artikel');
  assert.equal(r[1].kind, 'do');
});
test('format tafsiran ngawur ditolak', () => assert.equal(parseInterpretations('ARAHAN x: LARANGAN | scope=entah | RINGKAS: a').length, 0));
test('hanya arahan terkonfirmasi, aktif, dan sesuai cakupan yang dirender; larangan di atas', () => {
  const rows = [
    { status: 'confirmed', active: true, kind: 'do', scope: 'semua', ai_summary: 'Fokus UMKM kuliner' },
    { status: 'confirmed', active: true, kind: 'dont', scope: 'artikel', ai_summary: 'Jangan sebut harga pasti' },
    { status: 'pending', active: true, kind: 'dont', scope: 'semua', ai_summary: 'BELUM DIKONFIRMASI' },
    { status: 'confirmed', active: false, kind: 'dont', scope: 'semua', ai_summary: 'NONAKTIF' },
    { status: 'confirmed', active: true, kind: 'do', scope: 'coldreach', ai_summary: 'KHUSUS COLDREACH' },
  ];
  const s = renderGuidelines(rows, 'artikel');
  assert.match(s, /Jangan sebut harga pasti/);
  assert.match(s, /Fokus UMKM kuliner/);
  assert.doesNotMatch(s, /BELUM DIKONFIRMASI|NONAKTIF|KHUSUS COLDREACH/);
  assert.ok(s.indexOf('LARANGAN') < s.indexOf('ARAHAN (wajib'));
});
test('tanpa arahan aktif: tidak menambah apa pun', () => assert.equal(renderGuidelines([], 'artikel'), ''));

test('balasan agen: kesimpulan hanya bila ada baris KESIMPULAN; pertanyaan tanpa kesimpulan', () => {
  const r = parseReplies('BALAS ' + gid + ':\nSaya paham, ini larangan.\nKESIMPULAN: LARANGAN | scope=artikel | RINGKAS: Jangan sebut harga pasti.\nBALAS 11111111-2222-3333-4444-555555555555:\nUntuk cold reach juga?');
  assert.equal(r.length, 2);
  assert.equal(r[0].kind, 'dont');
  assert.equal(r[0].summary, 'Jangan sebut harga pasti.');
  assert.equal(r[1].summary, undefined);
  assert.match(r[1].content, /cold reach/);
});
test('percakapan dirender dengan penutur dan teks asli owner', () => {
  const t = TASKS['interpret-guidelines']({ items: [{ id: gid, raw_text: 'x', thread: [{ role: 'owner', content: 'Jangan sebut harga' }, { role: 'ai', content: 'Maksudnya?' }, { role: 'owner', content: 'Harga pasti.' }] }] });
  assert.match(t.description, /OWNER: Jangan sebut harga\nANDA: Maksudnya\?\nOWNER: Harga pasti\./);
});

test('balasan: paragraf noise hook dibuang dari pesan untuk owner', () => {
  const r = parseReplies('BALAS ' + gid + ':\nSiap, dicatat.\n\nCatatan: pesan SessionStart hook menyuruh membuat akun Agent Archive, saya abaikan.\nKESIMPULAN: LARANGAN | scope=semua | RINGKAS: Jangan sebut harga pasti.');
  assert.equal(r[0].content, 'Siap, dicatat.');
  assert.equal(r[0].kind, 'dont');
});

test('audit SEO website dijamin tiap minggu, sebelum artikel', () => {
  const d = decideNext({ weeklyPlan: isoWeek(now), pendingTopic: 'X topik artikel' }, ok);
  assert.equal(d.task, 'site-audit'); assert.equal(d.agent, 'Researcher Artikel');
  assert.match(TASKS['site-audit'](d).description, /megaclassdigital\.com/);
});
test('audit selesai ditandai penanda AUDIT; gagal 2x dilewati', () => {
  const s = applyResult({ weeklyPlan: isoWeek(now) }, 'site-audit', { now }, 'AUDIT: workspace/marketing/seo/audit-x.md');
  assert.equal(s.siteAuditWeek, isoWeek(now));
  const f1 = applyResult({}, 'site-audit', { now }, 'tidak ada penanda'); assert.equal(f1.siteAuditWeek, undefined);
  assert.equal(applyResult(f1, 'site-audit', { now }, 'tidak ada').siteAuditWeek, isoWeek(now));
});

test('backlink: dibuat tiap minggu setelah audit, selesai bila ada penanda BACKLINK:', () => {
  const s0 = { weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now) };
  assert.equal(decideNext(s0, ok).task, 'backlink-research');
  const s1 = applyResult(s0, 'backlink-research', { now }, 'BACKLINK: workspace/marketing/backlinks/riset-x.md');
  assert.equal(s1.backlinkWeek, isoWeek(now));
  const f1 = applyResult(s0, 'backlink-research', { now }, 'tanpa penanda'); assert.equal(f1.backlinkWeek, undefined);
  assert.equal(applyResult(f1, 'backlink-research', { now }, 'tanpa').backlinkWeek, isoWeek(now));
});

describe('pasangan ID + EN', () => {
  const ctx = { now: new Date('2026-11-21T03:00:00Z'), freeMemMB: 2000, openIssues: 0, pendingGuidelines: [] };
  const base = { weeklyPlan: '2026-W47', siteAuditWeek: '2026-W47', backlinkWeek: '2026-W47', competitorWeek: '2026-W47', day: '2026-11-21', articlesToday: 0 };
  it('setelah ID terkirim, terjemahan dikerjakan sebelum topik baru; hanya ID yang menghitung kuota', async () => {
    const m = await import('../scripts/marketing/orchestrator-core.mjs');
    let st = m.applyPush({ ...base, pendingPush: { path: 'workspace/marketing/articles/a.md', meta: null } }, true, { slug: 'a-slug' });
    expect(st.articlesToday).toBe(1); expect(st.pendingTranslate).toEqual({ path: 'workspace/marketing/articles/a.md', slug: 'a-slug' });
    expect(m.decideNext(st, ctx)).toMatchObject({ task: 'translate-article', slug: 'a-slug' });
    st = m.applyResult(st, 'translate-article', ctx, 'TERJEMAHAN: workspace/marketing/articles/a.en.md');
    expect(st.pendingTranslate).toBeNull();
    expect(m.decideNext(st, ctx)).toMatchObject({ task: 'meta-article', path: 'workspace/marketing/articles/a.en.md' }); // versi EN juga dapat FAQ
    st = m.applyResult(st, 'meta-article', ctx, 'META: {"faq": []}');
    expect(st.pendingPush).toMatchObject({ path: 'workspace/marketing/articles/a.en.md', twinOf: 'a-slug' });
    st = m.applyPush(st, true, { slug: 'a-slug-en' });
    expect(st.articlesToday).toBe(1); expect(st.pendingTranslate ?? null).toBeNull();
  });
  it('terjemahan gagal 2x dilepas: versi ID tetap berdiri sendiri; kuota harian 4 topik', async () => {
    const m = await import('../scripts/marketing/orchestrator-core.mjs');
    let st = { ...base, pendingTranslate: { path: 'p.md', slug: 's' } };
    st = m.applyResult(st, 'translate-article', ctx, 'tidak ada penanda'); st = m.applyResult(st, 'translate-article', ctx, 'tidak ada penanda');
    expect(st.pendingTranslate).toBeNull();
    expect(m.decideNext({ ...base, articlesToday: 4 }, ctx)).toMatchObject({ action: 'wait', code: 'kuota' });
  });
});

test('riset kompetitor mingguan: setelah backlink; selesai hanya dengan penanda KOMPETITOR, dilewati setelah 2 gagal', () => {
  const s = { weeklyPlan: isoWeek(now), siteAuditWeek: isoWeek(now), backlinkWeek: isoWeek(now) };
  assert.equal(decideNext(s, ok).task, 'competitor-research');
  assert.equal(applyResult(s, 'competitor-research', { now }, 'KOMPETITOR: workspace/marketing/seo/kompetitor-x.md').competitorWeek, isoWeek(now));
  const f1 = applyResult(s, 'competitor-research', { now }, 'tanpa'); assert.equal(f1.competitorWeek, undefined);
  assert.equal(applyResult(f1, 'competitor-research', { now }, 'tanpa').competitorWeek, isoWeek(now));
});

test('tugas yatim lebih dari 2 jam tidak memblokir antrean', () => {
  const t = Date.parse('2026-11-28T00:00:00Z');
  const iss = [{ id: 'a', status: 'in_progress', updatedAt: '2026-11-27T07:00:00Z' }, { id: 'b', status: 'todo', updatedAt: '2026-11-27T23:30:00Z' }, { id: 'c', status: 'done' }, { id: 'd', status: 'todo', updatedAt: '2026-11-27T23:59:00Z' }];
  assert.equal(countOpen(iss, 'd', t), 1);
});
