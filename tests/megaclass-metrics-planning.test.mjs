import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateMetricRow, recordMetrics, readMetrics, latestMetrics, combinedMetrics, tiktokToRows, diagnose, contentIndex } from '../scripts/megaclass/metrics.mjs';
import { isoWeek, nextIds, targetWeek, needsPlanning, mergeDraft, experimentReport, renderManagerContext, planningDescription } from '../scripts/megaclass/planning.mjs';
import { validatePlan, DEFAULT_RULES } from '../scripts/megaclass/plan-core.mjs';
const R4 = { ...DEFAULT_RULES, maxPerWeek: 4 }; // logika gabung diuji dengan 4 butir per minggu

let n = 0;
const item = (o = {}) => ({ id: `MC-${String(++n).padStart(3, '0')}`, week: '2026-W46', platforms: ['tiktok'], funnel: 'tofu', segment: 'umum', angle: 'biaya-sebenarnya', format: 'video-faceless', talent: 'cowok', style: 'edukasi', sistem: 'landing page', cta: 'follow', hypothesis: 'Kami yakin cerita biaya website sebenarnya menghasilkan simpan lebih banyak karena pemilik usaha takut harga tersembunyi.', ...o });
const week = (w) => [item({ week: w }), item({ week: w }), item({ week: w, funnel: 'mofu', style: 'bukti', cta: 'simpan' }), item({ week: w, funnel: 'bofu', style: 'lead', cta: 'wa' })];
const row = (content, platform, views, likes = 0, comments = 0, at = '2026-11-01T00:00:00.000Z') => ({ content, platform, source: 'collector', capturedAt: at, metrics: { views, likes, comments, shares: null, saves: null } });

describe('metrik', () => {
  it('menolak angka tak sah; null tetap null', () => {
    expect(validateMetricRow({ content: 'EDU-1', platform: 'tiktok', source: 'collector', capturedAt: 'x', metrics: { views: -1 } }).length).toBeGreaterThan(2);
    const f = path.join(mkdtempSync(path.join(tmpdir(), 'mc-m-')), 'm.jsonl');
    const r = recordMetrics(row('MC-001', 'tiktok', 100, 5, 1), { file: f }); expect(r.metrics.shares).toBeNull();
    recordMetrics(row('MC-001', 'tiktok', 250, 9, 2, '2026-11-02T00:00:00.000Z'), { file: f });
    expect(readMetrics(f)).toHaveLength(2); expect(latestMetrics(readMetrics(f))[0].metrics.views).toBe(250);
  });
  it('gabung lintas platform dan pemetaan caption TikTok ke MC-n', () => {
    const rows = [row('MC-001', 'tiktok', 100, 5), row('MC-001', 'instagram', 50, 8)];
    expect(combinedMetrics(rows, 'MC-001')).toMatchObject({ views: 150, likes: 13 }); expect(combinedMetrics(rows, 'MC-009')).toBeNull();
    const idx = contentIndex([{ content: 'MC-001', status: 'diposting', caption: 'Biaya website sebenarnya jarang dibahas di awal #website', at: '2026-11-01' }, { content: 'MC-002', status: 'gagal', caption: 'abaikan' }]);
    expect(idx).toHaveLength(1);
    const { rows: out, unmatched } = tiktokToRows([{ title: 'Biaya website sebenarnya jarang dibahas di awal #website #umkm', views: 900, likes: 40, comments: 3 }, { title: 'video lain yang bukan milik kita sama sekali', views: 1, likes: 0, comments: 0 }], idx);
    expect(out).toHaveLength(1); expect(out[0]).toMatchObject({ content: 'MC-001', platform: 'tiktok' }); expect(out[0].metrics.views).toBe(900); expect(unmatched).toHaveLength(1);
  });
  it('diagnosis: data kurang dikatakan; penurunan terdeteksi dengan bukti', () => {
    const items = [...week('2026-W44'), ...week('2026-W45')]; // 8 butir
    expect(diagnose(items, [row(items[0].id, 'tiktok', 100)], {}).notes[0]).toMatch(/belum cukup data/);
    const rows = items.map((it, i) => row(it.id, 'tiktok', i < 4 ? 2000 : 400, i < 4 ? 200 : 10, 5, `2026-11-0${i + 1}T00:00:00.000Z`));
    const d = diagnose(items, rows, {}); expect(d.enoughData).toBe(true); expect(d.platforms.tiktok.trend).toBe('turun'); expect(d.notes.join()).toMatch(/tiktok: turun/);
    const up = diagnose(items, items.map((it, i) => row(it.id, 'tiktok', 100 + i * 500, 10 + i * 50, 5, `2026-11-0${i + 1}T00:00:00.000Z`)), {}); expect(up.platforms.tiktok.trend).toBe('naik');
  });
});

describe('perencanaan', () => {
  it('minggu ISO dan target minggu', () => {
    expect(isoWeek(new Date('2026-11-08T00:00:00Z'))).toBe('2026-W45'); expect(isoWeek(new Date('2026-11-09T00:00:00Z'))).toBe('2026-W46'); expect(isoWeek(new Date('2027-01-01T00:00:00Z'))).toBe('2026-W53');
    const now = new Date('2026-11-09T00:00:00Z');
    expect(targetWeek([], now)).toBe('2026-W46'); expect(targetWeek(week('2026-W46'), now)).toBe('2026-W47');
    expect(targetWeek([...week('2026-W46'), ...week('2026-W47'), ...week('2026-W48')], now)).toBeNull();
  });
  it('needsPlanning: antrean menipis dan ada minggu kosong', () => {
    const now = new Date('2026-11-09T00:00:00Z');
    expect(needsPlanning([], now)).toMatchObject({ needed: true, week: '2026-W46' });
    expect(needsPlanning(week('2026-W46'), now).needed).toBe(false); // 4 antre
    expect(needsPlanning(week('2026-W46').map((i) => ({ ...i, status: 'tayang' })), now)).toMatchObject({ needed: true, week: '2026-W47' });
  });
  it('nextIds berurutan dari yang terbesar', () => { expect(nextIds([{ id: 'MC-007' }, { id: 'MC-003' }], 2)).toEqual(['MC-008', 'MC-009']); expect(nextIds([], 1)).toEqual(['MC-001']); });
  it('mergeDraft: sah → digabung berstatus rencana; id ganda, status, aturan mingguan ditolak', () => {
    const existing = week('2026-W46').map((i) => ({ ...i, status: 'tayang' }));
    const NOW = Date.parse('2026-11-12T12:00:00Z');
    const draft = week('2026-W47').map((d, k) => ({ ...d, sumber: [{ judul: 'Berita', url: 'https://a.example/' + k, terbit: '2026-11-12T06:00:00Z' }] })); const ok = mergeDraft(existing, draft, R4, NOW);
    expect(mergeDraft(existing, week('2026-W47'), R4, NOW).errors.join()).toMatch(/wajib mengisi "sumber"/);
    expect(ok.ok).toBe(true); expect(ok.items).toHaveLength(8); expect(ok.items.at(-1).status).toBe('rencana');
    expect(mergeDraft(existing, [{ ...draft[0], id: existing[0].id }], R4, NOW).errors.join()).toMatch(/sudah dipakai/);
    expect(mergeDraft(existing, [{ ...draft[0], status: 'tayang' }], R4, NOW).errors.join()).toMatch(/status diatur kode/);
    expect(mergeDraft(existing, [...draft, item({ week: '2026-W47', sumber: [{ judul: 'B', url: 'https://a.example/z', terbit: '2026-11-12T06:00:00Z' }] })], R4, NOW).errors.join()).toMatch(/melebihi 4 slot/);
    expect(mergeDraft(existing, []).ok).toBe(false);
  });
  it('video-faceless di Instagram kini diterima (render MP4 lewat HyperFrames)', () => {
    const r = validatePlan([item({ platforms: ['instagram'], week: '2026-W50' }), item({ week: '2026-W50', funnel: 'bofu', cta: 'wa', style: 'lead' })]);
    expect(r.errors.join()).not.toMatch(/video-faceless hanya untuk tiktok/);
  });
  it('laporan eksperimen dan konteks Manager memuat angka dari data', () => {
    const base = { week: '2026-W45', funnel: 'tofu', cta: 'follow', experiment: { id: 'uji-segmen', variable: 'segment' } };
    const items = [...['kontraktor', 'kontraktor', 'kontraktor', 'dealer', 'dealer', 'dealer'].map((s) => item({ ...base, segment: s })), item({ week: '2026-W45', funnel: 'bofu', cta: 'wa', style: 'lead' })];
    const rows = items.slice(0, 6).map((it, i) => row(it.id, 'tiktok', 2000, i < 3 ? 300 : 20, 5));
    const rep = experimentReport(items, rows, {}); expect(rep[0].decided).toBe(true); expect(rep[0].cells.find((c) => c.value === 'kontraktor').verdict).toBe('lanjut'); expect(rep[0].cells.find((c) => c.value === 'dealer').verdict).toBe('hentikan');
    const ctx = renderManagerContext({ items, metricRows: rows, leads: [{ id: 'a', at: 'x', platform: 'tiktok', content: items[0].id, outcome: 'baru' }], now: new Date('2026-11-09T00:00:00Z'), config: { platforms: ['instagram', 'tiktok'] } });
    expect(ctx).toMatch(/Lead: 1 tercatat/); expect(ctx).toMatch(/uji-segmen/); expect(ctx).toMatch(/kontraktor=lanjut/); expect(ctx).toMatch(/ketiganya sekaligus/);
    const d = planningDescription({ context: ctx, week: '2026-W46', ids: ['MC-010'], files: { draft: 'd.json', schema: 's.json' } }); expect(d).toMatch(/MC-010/); expect(d).toMatch(/=== DATA/);
  });
});

import { decidePlanning, PLANNING } from '../scripts/megaclass/planning.mjs';
describe('mesin status perencanaan', () => {
  const T = 5_000_000;
  it('idle→meminta Manager hanya bila perlu', () => {
    expect(decidePlanning({}, { nowMs: T, needed: false }).actions).toEqual([]);
    const r = decidePlanning({}, { nowMs: T, needed: true, week: '2026-W46' }); expect(r.pl.phase).toBe('running'); expect(r.actions[0]).toMatchObject({ type: 'createPlanning', week: '2026-W46' });
  });
  it('draf sah → savePlan; tidak sah → ulang berumpan balik, lalu blokir, lalu coba lagi setelah jeda', () => {
    const run = { phase: 'running', startedMs: T, attempts: 0, issueId: 'i1' };
    expect(decidePlanning(run, { nowMs: T, stage: { status: 'in_review' }, draft: { ok: true } }).actions[0].type).toBe('savePlan');
    let r = decidePlanning(run, { nowMs: T, week: 'W', stage: { status: 'in_review' }, draft: { ok: false, errors: ['id ganda'] } });
    expect(r.actions[0].feedback).toMatch(/id ganda/); expect(r.pl.attempts).toBe(1);
    r = decidePlanning({ ...run, attempts: PLANNING.maxAttempts - 1 }, { nowMs: T, stage: { status: 'in_review' }, draft: { ok: false, errors: ['x'] } }); expect(r.pl.phase).toBe('blocked');
    expect(decidePlanning(r.pl, { nowMs: T + 1000, needed: true, week: 'W' }).actions).toEqual([]);
    expect(decidePlanning(r.pl, { nowMs: T + PLANNING.retryAfterBlockMs + 1, needed: true, week: 'W' }).actions[0].type).toBe('createPlanning');
  });
  it('Manager gagal / melewati waktu', () => {
    const run = { phase: 'running', startedMs: T, attempts: 0 };
    expect(decidePlanning(run, { nowMs: T, stage: { status: 'in_progress', failed: true, error: 'x' } }).actions[0].type).toBe('createPlanning');
    expect(decidePlanning(run, { nowMs: T + PLANNING.timeoutMs + 1, stage: { status: 'in_progress' } }).pl.phase).toBe('blocked');
  });
});

import { parseCountText, parseIgMetrics } from '../scripts/megaclass/metrics.mjs';
describe('parser angka dan halaman Instagram', () => {
  it('parseCountText', () => {
    expect(parseCountText('1.234')).toBe(1234); expect(parseCountText('1,234')).toBe(1234); expect(parseCountText('1.2K')).toBe(1200); expect(parseCountText('3,4 rb')).toBe(3400); expect(parseCountText('2M')).toBe(2000000); expect(parseCountText('87')).toBe(87);
    expect(parseCountText('abc')).toBeNull(); expect(parseCountText('')).toBeNull();
  });
  it('parseIgMetrics: likes, views; tidak terbaca = null (tidak ditebak)', () => {
    expect(parseIgMetrics('akun\n2d\n1,234 likes\nRevisi', 3)).toEqual({ likes: 1234, comments: 3, views: null });
    expect(parseIgMetrics('Liked by satu and 41 others', 0).likes).toBe(42);
    expect(parseIgMetrics('12K views\n55 likes').views).toBe(12000);
    expect(parseIgMetrics('tidak ada angka', null)).toEqual({ likes: null, comments: null, views: null });
  });
});

describe('sumber riset segar maksimal 7 hari (Mega; EdukasiAI Researcher EdukasiAI)', async () => {
  const { checkSumber } = await import('../scripts/megaclass/plan-core.mjs');
  const now = Date.parse('2026-11-12T12:00:00Z');
  const ok = (h, url = 'https://a.example/x') => ({ id: 'MC-9', sumber: [{ judul: 'Berita', url, terbit: new Date(now - h * 3600_000).toISOString() }] });
  it('berita 10 jam lalu lolos', () => expect(checkSumber([ok(10)], now)).toEqual([]));
  it('berita 200 jam lalu ditolak', () => expect(checkSumber([ok(200)], now)[0]).toMatch(/batas 168 jam/));
  it('tanpa sumber ditolak', () => expect(checkSumber([{ id: 'MC-9' }], now)[0]).toMatch(/wajib mengisi "sumber"/));
  it('tanggal tak terbaca dan masa depan ditolak', () => {
    expect(checkSumber([{ id: 'MC-9', sumber: [{ judul: 'x', url: 'https://a.example', terbit: 'kemarin' }] }], now)[0]).toMatch(/tidak terbaca/);
    expect(checkSumber([ok(-30)], now)[0]).toMatch(/masa depan/);
  });
  it('URL ganda antar butir ditolak', () => expect(checkSumber([ok(5), { ...ok(5), id: 'MC-10' }], now).join()).toMatch(/dipakai dua kali/));
});

describe('mergeDraft: konten lama tidak menahan perencanaan baru', async () => {
  const { mergeDraft } = await import('../scripts/megaclass/planning.mjs');
  it('butir lama berstatus tayang tanpa "sistem" tidak membuat draf baru ditolak', () => {
    const old = [{ id: 'MC-002', week: '2026-W46', platforms: ['instagram'], funnel: 'tofu', segment: 'umkm', angle: 'a', format: 'carousel', style: 'edukasi', cta: 'wa', status: 'tayang' }];
    const r = mergeDraft(old, [{ id: 'MC-011', week: '2026-W48' }], undefined, Date.now());
    expect(r.errors.join('|')).not.toMatch(/MC-002/); expect(r.errors.join('|')).not.toMatch(/W47/);
  });
});
