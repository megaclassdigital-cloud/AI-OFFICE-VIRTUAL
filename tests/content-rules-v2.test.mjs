import { describe, it, expect } from 'vitest';
import { contentRulesApply, angleErrors } from '../scripts/content-rules-v2.mjs';

const rules = { enforceFromIso: '2026-11-05T00:00:00Z', angleTypes: ['tribalism', 'job_threat', 'hot_take'], hookTypes: ['question', 'statement', 'contrast'], ctaTypes: ['ab_choice', 'question', 'save_share'], ctaKeywordEnabled: false };
const slide = (index, role, heading, body = 'Isi singkat.', extra = {}) => ({ index, role, heading, body, sourceRefs: ['s1'], ...extra });
const mk = (meta, slides, createdAt = '2026-11-06T01:00:00Z') => ({ createdAt, contentMeta: meta, slides });
const good = (over = {}) => mk({ angleType: 'tribalism', hookType: 'question', ctaType: 'ab_choice', topic: 'claude-vs-chatgpt' }, [
  slide(1, 'hook', 'Claude atau ChatGPT, kamu tim mana?'),
  slide(2, 'point', 'Satu kriteria yang membedakan keduanya'),
  slide(3, 'cta', 'Tim A atau Tim B?', 'Tulis A atau B di komentar.', { sourceRefs: [] }),
], over.createdAt ?? '2026-11-06T01:00:00Z');

describe('contentRulesApply', () => {
  it('berlaku untuk carousel dibuat sejak enforceFromIso, atau yang sudah membawa contentMeta', () => {
    expect(contentRulesApply({ createdAt: '2026-11-04T00:00:00Z', slides: [] }, rules)).toBe(false);
    expect(contentRulesApply({ createdAt: '2026-11-06T00:00:00Z', slides: [] }, rules)).toBe(true);
    expect(contentRulesApply({ createdAt: '2026-11-04T00:00:00Z', contentMeta: { angleType: 'hot_take' }, slides: [] }, rules)).toBe(true);
  });
});

describe('angleErrors', () => {
  it('konten v2 yang benar tidak menghasilkan galat', () => { expect(angleErrors(good(), rules)).toEqual([]); });

  it('konten lama (sebelum tanggal berlaku, tanpa meta) tidak diperiksa', () => {
    expect(angleErrors({ createdAt: '2026-10-20T00:00:00Z', slides: [slide(1, 'hook', 'Judul berita formal')] }, rules)).toEqual([]);
  });

  it('R-ANGLE: contentMeta wajib dan angleType harus salah satu dari tiga angle', () => {
    expect(angleErrors(mk(undefined, [slide(1, 'hook', 'Apa?')]), rules)[0]).toMatch(/^slide 1: \[R-ANGLE\] contentMeta/);
    const e = angleErrors(good(), { ...rules, angleTypes: ['hot_take'] });
    expect(e.some((x) => x.includes('[R-ANGLE]') && x.includes('tribalism'))).toBe(true);
  });

  it('R-ANGLE tribalism: wajib CTA ab_choice dan slide 1 memuat pembanding (atau/vs)', () => {
    const g = good(); g.contentMeta.ctaType = 'question';
    expect(angleErrors(g, rules).some((x) => x.includes('[R-ANGLE]') && x.includes('ab_choice'))).toBe(true);
    const h = good(); h.slides[0].heading = 'Claude sekarang jauh lebih pintar';
    expect(angleErrors(h, rules).some((x) => x.includes('[R-ANGLE]') && x.toLowerCase().includes('pembanding'))).toBe(true);
  });

  it('R-ANGLE job_threat: persentase tanpa sourceRefs ditolak', () => {
    const c = mk({ angleType: 'job_threat', hookType: 'question', ctaType: 'question', topic: 'x' }, [
      slide(1, 'hook', 'Masih ngerjain laporan manual?'),
      slide(2, 'point', '70% pekerja kantoran akan tergantikan', 'Menurut kami begitu.', { sourceRefs: [] }),
      slide(3, 'cta', 'Tugas apa yang masih kamu kerjakan manual?', 'Ceritakan.', { sourceRefs: [] }),
    ]);
    const e = angleErrors(c, rules);
    expect(e.some((x) => x.startsWith('slide 2: [R-ANGLE]') && x.includes('angka'))).toBe(true);
  });

  it('R-ANGLE hot_take: wajib label opini', () => {
    const c = mk({ angleType: 'hot_take', hookType: 'contrast', ctaType: 'question', topic: 'x' }, [
      slide(1, 'hook', 'Semua senang, padahal ini keliru?'),
      slide(2, 'point', 'Fitur ini bukan terobosan'),
      slide(3, 'cta', 'Setuju?', 'Tulis alasanmu.', { sourceRefs: [] }),
    ]);
    expect(angleErrors(c, rules).some((x) => x.includes('[R-ANGLE]') && x.includes('opini'))).toBe(true);
    c.slides[1].body = 'Ini opini kami, bukan fakta.';
    expect(angleErrors(c, rules).filter((x) => x.includes('opini'))).toEqual([]);
  });

  it('R-FUNNEL: funnelStage wajib valid bila aturan funnel aktif', () => {
    const fr = { ...rules, funnelStages: ['tofu', 'mofu', 'bofu'] };
    expect(angleErrors(good(), fr).some((x) => x.includes('[R-FUNNEL]'))).toBe(true);
    const g = good(); g.contentMeta.funnelStage = 'mofu';
    expect(angleErrors(g, fr).some((x) => x.includes('[R-FUNNEL]'))).toBe(false);
    const b = good(); b.contentMeta.funnelStage = 'viral';
    expect(angleErrors(b, fr).some((x) => x.startsWith('slide 1: [R-FUNNEL]'))).toBe(true);
  });

  it('R-HOOK: slide 1 tidak boleh berupa judul berita formal', () => {
    const g = good(); g.slides[0].heading = 'Berita AI: Anthropic meluncurkan model baru';
    expect(angleErrors(g, rules).some((x) => x.startsWith('slide 1: [R-HOOK]'))).toBe(true);
    const h = good(); h.slides[0].heading = 'Anthropic meluncurkan model Opus 5.5 hari ini';
    expect(angleErrors(h, rules).some((x) => x.startsWith('slide 1: [R-HOOK]'))).toBe(true);
  });

  it('R-CTA: CTA kata kunci dilarang selama ctaKeywordEnabled=false; slide akhir harus sesuai ctaType', () => {
    const g = good(); g.slides[2].body = 'Komen LINK buat dapat link-nya.';
    const e = angleErrors(g, rules);
    expect(e.some((x) => x.startsWith('slide 3: [R-CTA]') && x.includes('kata kunci'))).toBe(true);
    expect(angleErrors(g, { ...rules, ctaKeywordEnabled: true }).some((x) => x.includes('kata kunci'))).toBe(false);
    const h = good(); h.slides[2].heading = 'Terima kasih sudah membaca'; h.slides[2].body = 'Sampai jumpa.';
    expect(angleErrors(h, rules).some((x) => x.startsWith('slide 3: [R-CTA]'))).toBe(true);
  });
});
