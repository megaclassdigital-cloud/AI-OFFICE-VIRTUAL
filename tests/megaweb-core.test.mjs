import { describe, it, expect } from 'vitest';
import {
  slugify, uniqueSlug, deriveMeta, similarity, findDuplicateTopic, suggestInternalLinks,
  opportunityScore, checkSourceDate, checkUrlShape, verifyUrl, validateAgentDraft, buildAgentPayload, readingMinutes,
} from '../scripts/megaweb/core.mjs';

describe('slug (kode, bukan AI)', () => {
  it('huruf kecil, tanpa aksen/simbol, & jadi dan', () => {
    expect(slugify('Website UMKM & Toko Online: Mana yang Lebih Untung?')).toBe('website-umkm-dan-toko-online-mana-yang-lebih-untung');
    expect(slugify('Café Étoile — Panduan 2026!')).toBe('cafe-etoile-panduan-2026');
  });
  it('memotong judul panjang tanpa memutus kata dan tanpa tanda hubung di ujung', () => {
    const s = slugify('Panduan Lengkap Membuat Website Company Profile Profesional untuk Kontraktor Bangunan di Indonesia Tahun Ini', { max: 60 });
    expect(s.length).toBeLessThanOrEqual(60);
    expect(s.endsWith('-')).toBe(false);
    expect(s).toMatch(/^panduan-lengkap/);
  });
  it('uniqueSlug menambah sufiks angka', () => {
    expect(uniqueSlug('a', ['a', 'a-2'])).toBe('a-3');
    expect(uniqueSlug('b', ['a'])).toBe('b');
  });
});

describe('meta turunan', () => {
  it('meta_title <=60, ditambah merek bila terlalu pendek', () => {
    expect(deriveMeta({ title: 'Jasa Website', content: 'x' }).meta_title).toBe('Jasa Website | Mega Class Digital');
    const long = deriveMeta({ title: 'Cara Memilih Jasa Pembuatan Website Company Profile yang Tepat untuk Bisnis Anda', content: 'x' });
    expect(long.meta_title.length).toBeLessThanOrEqual(60);
  });
  it('meta_description <=155 dipotong di batas kata', () => {
    const d = deriveMeta({ title: 'T', excerpt: 'kata '.repeat(80), content: 'x' }).meta_description;
    expect(d.length).toBeLessThanOrEqual(155);
    expect(d.endsWith(' ')).toBe(false);
  });
  it('waktu baca minimal 1 menit', () => { expect(readingMinutes('halo')).toBe(1); });
});

describe('duplikasi dan tautan internal', () => {
  const existing = [
    { slug: 'biaya-website-company-profile', title: 'Biaya Website Company Profile', focus_keyword: 'biaya website company profile', cluster: 'company-profile' },
    { slug: 'seo-untuk-toko-online', title: 'SEO untuk Toko Online', focus_keyword: 'seo toko online', cluster: 'toko-online' },
  ];
  it('topik hampir sama terdeteksi, topik lain tidak', () => {
    expect(findDuplicateTopic('biaya pembuatan website company profile', existing)?.slug).toBe('biaya-website-company-profile');
    expect(findDuplicateTopic('cara kerja server cloud', existing)).toBeNull();
  });
  it('usul tautan: cluster sama diutamakan, yang sudah ditautkan dan dirinya sendiri dikeluarkan', () => {
    const art = { slug: 'x', title: 'Contoh Company Profile Kontraktor', focus_keyword: 'company profile kontraktor', cluster: 'company-profile', content: 'lihat /artikel/seo-untuk-toko-online' };
    const out = suggestInternalLinks(art, existing);
    expect(out.map((o) => o.slug)).toEqual(['biaya-website-company-profile']);
    expect(similarity('', 'a')).toBe(0);
  });
});

describe('skor peluang Search Console', () => {
  it('tayangan tinggi, klik rendah, posisi 4-20 paling tinggi', () => {
    const near = opportunityScore({ impressions: 1000, clicks: 5, position: 9 });
    const top = opportunityScore({ impressions: 1000, clicks: 300, position: 1.5 });
    const far = opportunityScore({ impressions: 1000, clicks: 0, position: 45 });
    expect(near).toBeGreaterThan(far);
    expect(near).toBeGreaterThan(top);
    expect(opportunityScore({ impressions: 0 })).toBe(0);
  });
});

describe('verifikasi sumber (kode)', () => {
  const now = new Date('2026-11-16T00:00:00Z');
  it('tanggal: valid, masa depan, terlalu lama', () => {
    expect(checkSourceDate('2026-10-01', { now }).ok).toBe(true);
    expect(checkSourceDate('2027-05-01', { now }).ok).toBe(false);
    expect(checkSourceDate('2020-01-01', { now }).ok).toBe(false);
    expect(checkSourceDate('bukan tanggal', { now }).ok).toBe(false);
  });
  it('bentuk URL: wajib https dan bukan host privat', () => {
    expect(checkUrlShape('https://example.com/a').ok).toBe(true);
    expect(checkUrlShape('http://example.com').ok).toBe(false);
    expect(checkUrlShape('https://192.168.1.5/x').ok).toBe(false);
    expect(checkUrlShape('https://localhost/x').ok).toBe(false);
    expect(checkUrlShape('bukan url').ok).toBe(false);
  });
  it('verifyUrl memakai status nyata dari fetch', async () => {
    const ok = await verifyUrl('https://example.com', { fetchImpl: async () => ({ status: 200, url: 'https://example.com/' }) });
    const gone = await verifyUrl('https://example.com/x', { fetchImpl: async () => ({ status: 404 }) });
    const boom = await verifyUrl('https://example.com/y', { fetchImpl: async () => { throw new Error('ENOTFOUND'); } });
    expect(ok.ok).toBe(true);
    expect(gone).toMatchObject({ ok: false, reason: 'HTTP 404' });
    expect(boom.ok).toBe(false);
    expect((await verifyUrl('http://x.com', { fetchImpl: async () => ({ status: 200 }) })).ok).toBe(false);
  });
});

describe('perakitan payload agen', () => {
  const draft = { title: 'Biaya Website Company Profile untuk Kontraktor', content: '## Isi\n' + 'kata '.repeat(50), excerpt: 'Ringkasan singkat.', faq: [{ q: 'a?', a: 'b' }, { q: '', a: 'x' }], sources: [{ title: 't', url: 'https://example.com' }, { url: '' }] };
  it('status review, ai_generated, run id, slug dari kode, faq/sumber kosong dibuang', () => {
    const { payload, check } = buildAgentPayload({ draft, brief: { intent: 'commercial', funnel: 'consideration', cluster: 'company-profile', keyword: 'biaya website company profile' }, runId: 'run-1', existingSlugs: [] });
    expect(check.ok).toBe(true);
    expect(payload).toMatchObject({ status: 'review', is_published: false, ai_generated: true, agent_run_id: 'run-1', slug: 'biaya-website-company-profile-untuk-kontraktor', cluster: 'company-profile' });
    expect(payload.faq).toHaveLength(1);
    expect(payload.sources).toHaveLength(1);
    expect(payload.meta_title.length).toBeLessThanOrEqual(60);
  });
  it('slug bentrok mendapat sufiks, tanpa run id ditolak gerbang', () => {
    const a = buildAgentPayload({ draft, runId: 'r', existingSlugs: ['biaya-website-company-profile-untuk-kontraktor'] });
    expect(a.payload.slug.endsWith('-2')).toBe(true);
    const b = buildAgentPayload({ draft, existingSlugs: [] });
    expect(b.check.ok).toBe(false);
  });
  it('gerbang menolak terbit oleh agen', () => {
    expect(validateAgentDraft({ title: 't', slug: 's', content: 'c', status: 'published', is_published: true, ai_generated: true, agent_run_id: 'r' }).ok).toBe(false);
  });
});
