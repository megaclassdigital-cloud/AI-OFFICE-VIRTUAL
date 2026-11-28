import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DEFAULT_RULES, evaluateExperiment, scoreContent, validatePlan } from '../scripts/megaclass/plan-core.mjs';
import { extractCode, readLeads, recordLead, summarizeLeads, waLink } from '../scripts/megaclass/leads.mjs';

const vp = (items) => validatePlan(items, { ...DEFAULT_RULES, maxPerWeek: 99 }); // uji aturan lain tanpa batas slot mingguan
const H = 'Kami yakin cerita biaya website sebenarnya menghasilkan simpan lebih banyak karena pemilik usaha takut harga tersembunyi.';
let n = 0;
const item = (o = {}) => ({ id: `MC-${String(++n).padStart(3, '0')}`, week: '2026-W46', platforms: ['tiktok'], funnel: 'tofu', segment: 'umum', angle: 'biaya-sebenarnya', format: 'video-faceless', style: 'edukasi', sistem: 'landing page', cta: 'follow', hypothesis: H, ...o });
const week = (w, extra = []) => [item({ week: w }), item({ week: w }), item({ week: w, funnel: 'mofu', style: 'bukti', cta: 'simpan' }), item({ week: w, funnel: 'bofu', style: 'lead', cta: 'wa' }), ...extra];

describe('validasi rencana konten', () => {
  it('rencana sehat: lolos, komposisi dihitung', () => {
    const r = vp(week('2026-W46'));
    expect(r.errors).toEqual([]); expect(r.ok).toBe(true);
    expect(r.weeks['2026-W46']).toMatchObject({ total: 4, bofu: 1 });
    expect(r.mix.tofu).toBeCloseTo(0.5);
  });

  it('lebih dari 4 konten dalam satu minggu = galat (posting tiap 2 hari, tidak menumpuk)', () => {
    const r = validatePlan([...week('2026-W46'), item({ week: '2026-W46', funnel: 'mofu', cta: 'simpan' })], { ...DEFAULT_RULES, maxPerWeek: 4 });
    expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/2026-W46: 5 konten melebihi 4 slot posting/);
    expect(validatePlan(week('2026-W46'), { ...DEFAULT_RULES, maxPerWeek: 4 }).ok).toBe(true);
    expect(DEFAULT_RULES.maxPerWeek).toBe(2);
  });

  it('tanpa BOFU di sebuah minggu = galat (slot BOFU dijaga kode)', () => {
    const r = vp([...week('2026-W46'), item({ week: '2026-W47' }), item({ week: '2026-W47', funnel: 'mofu', cta: 'simpan' })]);
    expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/2026-W47: butuh minimal 1 konten BOFU/);
  });

  it('BOFU wajib CTA wa/web; TOFU menjual langsung hanya peringatan; kode ganda dan butir cacat ditolak', () => {
    const bad = item({ funnel: 'bofu', cta: 'follow', style: 'lead' });
    const r = vp([...week('2026-W46'), bad]);
    expect(r.errors.join()).toMatch(new RegExp(`${bad.id}: konten BOFU harus punya CTA`));
    const t = vp([...week('2026-W46'), item({ cta: 'wa' })]);
    expect(t.ok).toBe(true); expect(t.warnings.join()).toMatch(/TOFU sebaiknya tidak menjual langsung/);
    const dup = week('2026-W46'); dup.push({ ...dup[0] });
    expect(vp(dup).errors.join()).toMatch(/kode ganda/);
    expect(vp([...week('2026-W46'), item({ hypothesis: 'bagus' })]).errors.join()).toMatch(/hypothesis/);
    expect(vp([]).ok).toBe(false);
  });

  it('komposisi jauh dari target hanya memberi peringatan', () => {
    const r = vp([item({ funnel: 'bofu', cta: 'wa', style: 'lead' }), item({ funnel: 'bofu', cta: 'web', style: 'lead' })]);
    expect(r.ok).toBe(true); expect(r.warnings.join()).toMatch(/komposisi tofu/);
  });

  it('satu variabel per eksperimen: variabel lain ikut berbeda = galat; kurang dari 2 nilai = galat', () => {
    const e = (o) => item({ experiment: { id: 'uji-segmen-01', variable: 'segment' }, ...o });
    const ok = [e({ segment: 'kontraktor' }), e({ segment: 'dealer' })];
    expect(vp([...week('2026-W46'), ...ok]).errors).toEqual([]);
    const campur = [e({ segment: 'kontraktor' }), e({ segment: 'dealer', angle: 'tantangan-24-jam' })];
    expect(vp([...week('2026-W46'), ...campur]).errors.join()).toMatch(/menguji segment tetapi angle ikut berbeda/);
    expect(vp([...week('2026-W46'), e({ segment: 'kontraktor' }), e({ segment: 'kontraktor' })]).errors.join()).toMatch(/minimal 2 nilai segment/);
    const beda = [e({ segment: 'a1' }), e({ segment: 'b1', experiment: { id: 'uji-segmen-01', variable: 'angle' } })];
    expect(vp([...week('2026-W46'), ...beda]).errors.join()).toMatch(/variabel uji harus sama/);
  });

  it('sel yang belum cukup konten memberi peringatan', () => {
    const e = (o) => item({ experiment: { id: 'uji-segmen-01', variable: 'segment' }, ...o });
    const r = vp([...week('2026-W46'), e({ segment: 'kontraktor' }), e({ segment: 'dealer' })]);
    expect(r.warnings.join()).toMatch(/segment=kontraktor baru 1 konten \(butuh 3/);
  });
});

describe('penilaian eksperimen', () => {
  const cellRows = (segment, k, { views, leads = 0, likes = 0, saves = 0 }) => Array.from({ length: k }, () => ({ item: item({ segment, experiment: { id: 'uji-segmen-01', variable: 'segment' } }), metrics: { views, likes, saves }, leads }));

  it('skor: lead per 1000 views dan keterlibatan berbobot; data null dihitung 0', () => {
    expect(scoreContent({ views: 2000, likes: 20, comments: 5, saves: 5, shares: 0 }, 2)).toMatchObject({ leadsPerK: 1, engagement: (20 + 15 + 20) / 2000 });
    expect(scoreContent({ views: null }, 0)).toMatchObject({ views: 0, leadsPerK: 0 });
  });

  it('belum cukup konten atau views = belum-cukup-data; tanpa data = tidak diputuskan', () => {
    const r = evaluateExperiment([...cellRows('a', 2, { views: 5000 }), ...cellRows('b', 3, { views: 5000 })]);
    expect(r.decided).toBe(false); expect(r.cells.every((c) => c.verdict === 'belum-cukup-data')).toBe(true);
    expect(evaluateExperiment([]).decided).toBe(false);
    expect(evaluateExperiment([...cellRows('a', 3, { views: 100 }), ...cellRows('b', 3, { views: 100 })]).decided).toBe(false);
  });

  it('dengan lead: terbaik lanjut, < 50% terbaik dihentikan, di antaranya uji ulang', () => {
    const r = evaluateExperiment([...cellRows('a', 3, { views: 3000, leads: 3 }), ...cellRows('b', 3, { views: 3000, leads: 1 }), ...cellRows('c', 3, { views: 3000, leads: 2 })]);
    expect(r.decided).toBe(true); expect(r.basis).toMatch(/leads/);
    const v = Object.fromEntries(r.cells.map((c) => [c.value, c.verdict]));
    expect(v).toEqual({ a: 'lanjut', b: 'hentikan', c: 'uji-lagi' });
  });

  it('semua 0 lead: pakai keterlibatan sebagai dasar dan menyebutnya', () => {
    const r = evaluateExperiment([...cellRows('a', 3, { views: 2000, likes: 100, saves: 20 }), ...cellRows('b', 3, { views: 2000, likes: 10 })]);
    expect(r.basis).toMatch(/belum ada lead/);
    expect(r.cells.find((c) => c.value === 'a').verdict).toBe('lanjut');
    expect(r.cells.find((c) => c.value === 'b').verdict).toBe('hentikan');
  });

  it('semua nol: tidak ada pemenang yang diumumkan', () => {
    const r = evaluateExperiment([...cellRows('a', 3, { views: 2000 }), ...cellRows('b', 3, { views: 2000 })]);
    expect(r.cells.every((c) => c.verdict === 'uji-lagi')).toBe(true);
  });
});

describe('buku lead dan tautan WhatsApp', () => {
  it('tautan memuat kode konten di pesan; kode dan nomor yang rusak ditolak', () => {
    const u = new URL(waLink({ phone: '628987633469', code: 'MC-014' }));
    expect(u.hostname).toBe('wa.me'); expect(u.pathname).toBe('/628987633469');
    expect(u.searchParams.get('text')).toContain('[MC-014]');
    expect(() => waLink({ phone: '+62 898', code: 'MC-014' })).toThrow(/nomor/);
    expect(() => waLink({ phone: '628987633469', code: 'X-1' })).toThrow(/kode/);
    expect(extractCode('Halo, saya dari [MC-014]. Bisnis saya')).toBe('MC-014');
    expect(extractCode('tanpa kode')).toBeNull();
  });

  it('catat lead, ubah hasil (terbaru berlaku), ringkas; tidak-cocok tidak dihitung ke konten', () => {
    const f = path.join(mkdtempSync(path.join(tmpdir(), 'mc-')), 'leads.jsonl');
    const a = recordLead({ platform: 'tiktok', content: 'MC-001', segment: 'kontraktor', note: 'minta contoh' }, { file: f, now: new Date('2026-11-06T03:00:00Z') });
    recordLead({ ...a, outcome: 'penawaran' }, { file: f });
    const b = recordLead({ platform: 'instagram', content: 'MC-002', note: 'spam' , outcome: 'tidak-cocok' }, { file: f, now: new Date('2026-11-06T04:00:00Z') });
    const leads = readLeads(f);
    expect(leads).toHaveLength(2); expect(leads.find((l) => l.id === a.id).outcome).toBe('penawaran');
    expect(summarizeLeads(leads)).toMatchObject({ total: 2, qualified: 1, byContent: { 'MC-001': 1 }, bySegment: { kontraktor: 1 } });
    expect(b.outcome).toBe('tidak-cocok');
    expect(() => recordLead({ platform: 'tiktok', outcome: 'kaya-raya' }, { file: f })).toThrow();
    expect(DEFAULT_RULES.minBofuPerWeek).toBe(1);
  });
});

describe('penyimpan rencana', () => {
  it('rencana sah disimpan dan diringkas; yang melanggar aturan tidak menyentuh berkas', async () => {
    const { savePlan, readPlan, summarizePlan } = await import('../scripts/megaclass/plan-store.mjs');
    const f = path.join(mkdtempSync(path.join(tmpdir(), 'mc-plan-')), 'plan.json');
    const rules = { ...DEFAULT_RULES, maxPerWeek: 4 };
    const ok = savePlan(week('2026-W47'), { file: f, rules });
    expect(ok.saved).toBe(true); expect(readPlan(f)).toHaveLength(4);
    expect(summarizePlan(readPlan(f))['2026-W47']).toMatchObject({ total: 4, bofu: 1 });
    const bad = savePlan([...week('2026-W48'), item({ week: '2026-W48' })], { file: f, rules });
    expect(bad.saved).toBe(false); expect(bad.errors.join()).toMatch(/melebihi 4 slot/);
    expect(readPlan(f).every((x) => x.week === '2026-W47')).toBe(true); // berkas lama utuh
  });
});
