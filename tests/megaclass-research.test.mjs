import { describe, it, expect } from 'vitest';
import { validateResearch, researchReady, bindSumberToPool, decideResearch, renderPool, RESEARCH } from '../scripts/megaclass/research-core.mjs';

const NOW = Date.parse('2026-11-12T12:00:00Z');
const cand = (n, hoursAgo = 6, host = `situs${n}.example`) => ({ judul: `Berita ${n}`, url: `https://${host}/b${n}`, terbit: new Date(NOW - hoursAgo * 3_600_000).toISOString(), sumberNama: host, ringkasan: 'Ringkasan dari isi halaman yang cukup panjang untuk lolos batas empat puluh karakter.', relevansi: 'Lead hilang karena tidak ada follow-up.', sistem: 'CRM' });
const good = () => [1, 2, 3, 4, 5].map((n) => cand(n));

describe('validateResearch (aturan 7 hari, sama seperti Researcher EdukasiAI)', () => {
  it('draf sah diterima, id r01.. dan tanggal ISO', () => {
    const r = validateResearch({ candidates: good() }, NOW);
    expect(r.ok).toBe(true); expect(r.candidates.map((c) => c.id)).toEqual(['r01', 'r02', 'r03', 'r04', 'r05']);
  });
  it('kandidat basi (>168 jam) dibuang; sisa kurang dari minimal → ditolak', () => {
    const r = validateResearch({ candidates: [...good().slice(0, 2), cand(6, 200), cand(7, 300)] }, NOW);
    expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/batas 168 jam/); expect(r.errors.join()).toMatch(/minimal 3/);
  });
  it('satu kandidat basi tetap diterima bila sisanya cukup, basi dicatat', () => {
    const r = validateResearch({ candidates: [...good(), cand(6, 200)] }, NOW);
    expect(r.ok).toBe(true); expect(r.candidates).toHaveLength(5); expect(r.errors.join()).toMatch(/200 jam/);
  });
  it('tanpa tanggal, URL ganda, domain berlebih, ringkasan pendek ditolak', () => {
    const base = good();
    expect(validateResearch([...base, { ...cand(8), terbit: '' }], NOW).errors.join()).toMatch(/tanggal terbit tidak terbaca/);
    expect(validateResearch([...base, { ...base[0] }], NOW).errors.join()).toMatch(/URL ganda/);
    const same = [1, 2, 3].map((n) => cand(n, 5, 'satu.example'));
    expect(validateResearch([...same, cand(4), cand(5), cand(6), cand(7)], NOW).errors.join()).toMatch(/maks 2 per domain/);
    expect(validateResearch([...base, { ...cand(9), ringkasan: 'pendek' }], NOW).errors.join()).toMatch(/ringkasan/);
  });
  it('minimal 2 domain berbeda; niche EdukasiAI (berita AI) ditolak', () => {
    expect(validateResearch([cand(1, 5, 'a.example'), cand(2, 5, 'a.example'), cand(3, 5, 'b.example')], NOW).ok).toBe(true);
    expect(validateResearch([cand(1, 5, 'a.example'), cand(2, 5, 'a.example')], NOW).ok).toBe(false);
    const ai = validateResearch([...good(), { ...cand(8), judul: 'OpenAI merilis model baru untuk pengembang', url: 'https://openai.com/index/x' }, { ...cand(9), judul: 'Gemini 4 hadir untuk bisnis', url: 'https://tekno.example/g' }], NOW);
    expect(ai.errors.join()).toMatch(/niche EdukasiAI/); expect(ai.candidates).toHaveLength(5);
  });
});

describe('kolam riset', () => {
  const pool = { generatedAt: new Date(NOW - 2 * 3_600_000).toISOString(), candidates: validateResearch(good(), NOW).candidates };
  it('researchReady: segar → ya; terlalu lama atau kandidat basi → tidak', () => {
    expect(researchReady(pool, NOW)).toBe(true);
    expect(researchReady({ ...pool, generatedAt: new Date(NOW - 30 * 3_600_000).toISOString() }, NOW)).toBe(false);
    expect(researchReady(pool, NOW + 60 * 3_600_000)).toBe(false);
    expect(researchReady(null, NOW)).toBe(false);
  });
  it('bindSumberToPool: URL harus dari kolam; judul/terbit/ringkasan diisi kode', () => {
    const ok = bindSumberToPool([{ id: 'MC-9', sumber: [{ judul: 'ngarang', url: pool.candidates[0].url, terbit: '2020-01-01' }] }], pool);
    expect(ok.errors).toEqual([]); expect(ok.items[0].sumber[0]).toMatchObject({ judul: 'Berita 1', terbit: pool.candidates[0].terbit }); expect(ok.items[0].sumber[0].ringkasan).toMatch(/Ringkasan/);
    expect(bindSumberToPool([{ id: 'MC-9', sumber: [{ judul: 'x', url: 'https://palsu.example/x', terbit: 'x' }] }], pool).errors.join()).toMatch(/tidak ada di kolam riset/);
  });
  it('renderPool memuat URL dan ringkasan untuk Manager', () => { expect(renderPool(pool)).toMatch(/URL: https:\/\/situs1\.example\/b1/); expect(renderPool(null)).toBe(''); });
});

describe('decideResearch (mesin status)', () => {
  it('idle + dibutuhkan → buat issue riset', () => {
    const { rs, actions } = decideResearch({}, { nowMs: NOW, needed: true });
    expect(rs.phase).toBe('running'); expect(actions).toEqual([{ type: 'createResearch' }]);
  });
  it('draf sah → simpan; draf buruk → umpan balik; 3x buruk → blokir', () => {
    const run = { phase: 'running', attempts: 0, startedMs: NOW, issueId: 'i1' };
    expect(decideResearch(run, { nowMs: NOW, stage: { status: 'in_review' }, draft: { ok: true } }).actions).toEqual([{ type: 'saveResearch' }]);
    const bad = decideResearch(run, { nowMs: NOW, stage: { status: 'in_review' }, draft: { ok: false, errors: ['x'] } });
    expect(bad.actions[0].type).toBe('createResearch'); expect(bad.actions[0].feedback).toMatch(/168 jam/);
    const last = decideResearch({ ...run, attempts: RESEARCH.maxAttempts - 1 }, { nowMs: NOW, stage: { status: 'in_review' }, draft: { ok: false, errors: ['x'] } });
    expect(last.rs.phase).toBe('blocked');
  });
  it('batas waktu → blokir; blokir lepas setelah jeda', () => {
    const run = { phase: 'running', attempts: 0, startedMs: NOW - RESEARCH.timeoutMs - 1, issueId: 'i1' };
    expect(decideResearch(run, { nowMs: NOW, stage: { status: 'in_progress' } }).rs.phase).toBe('blocked');
    expect(decideResearch({ phase: 'blocked', blockedMs: NOW - RESEARCH.retryAfterBlockMs - 1 }, { nowMs: NOW, needed: false }).rs.phase).toBe('idle');
  });
});
