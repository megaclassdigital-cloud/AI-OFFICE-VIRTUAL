import { describe, it, expect } from 'vitest';
import { verificationTargets, citedCandidateIds, reconcileVerification } from '../scripts/finalize-production.mjs';

const ok = (u) => ({ ok: true, httpStatus: 200, finalUrl: u });
const mkVerification = () => ({ windowDays: 2, results: [
  { candidateId: 'c01', url: 'https://a.example/1', status: 'rejected', reason: 'lama', checks: { urlReachable: ok('x'), dateWithinWindow: { ok: false, publishedAt: '2026-10-12' } } },
  { candidateId: 'c04', url: 'https://b.example/4', status: 'verified', checks: { urlReachable: ok('https://b.example/4'), dateWithinWindow: { ok: true, publishedAt: '2026-10-15' }, claimFound: { ok: true } } },
  { candidateId: 'c05', url: 'https://c.example/5', status: 'verified', checks: { urlReachable: ok('https://c.example/5'), dateWithinWindow: { ok: true, publishedAt: '2026-10-16' }, claimFound: { ok: true } } },
] });

describe('finalisasi: sumber yang tidak dipakai tidak boleh menggagalkan paket', () => {
  it('SEMUA kandidat verified tetap diperiksa (plugin QA menuntut catatan verify_candidate untuk semuanya)', () => {
    expect(verificationTargets(mkVerification(), { candidates: [] }).map((t) => t.candidateId)).toEqual(['c04', 'c05']);
  });
  it('citedCandidateIds: id yang dikutip carousel di mana pun; tanpa carousel kosong', () => {
    expect([...citedCandidateIds({ sources: [{ candidateId: 'c05' }], slides: [{ x: { candidateId: 'c01' } }] })].sort()).toEqual(['c01', 'c05']);
    expect(citedCandidateIds(null).size).toBe(0);
  });
  it('kandidat TIDAK dikutip yang kini gagal cek langsung diturunkan jadi rejected dengan status cek sebenarnya (EDU-138: c04)', () => {
    const r = reconcileVerification(mkVerification(), { c04: { urlOk: false, dateOk: true }, c05: { urlOk: true, dateOk: true } }, new Set(['c05']));
    expect(r.demoted).toEqual(['c04']);
    const c04 = r.verification.results.find((x) => x.candidateId === 'c04');
    expect(c04.status).toBe('rejected'); expect(c04.reason).toMatch(/URL tidak terjangkau/); expect(c04.checks.urlReachable.ok).toBe(false); expect(c04.checks.dateWithinWindow.ok).toBe(true);
    expect(r.verification.results.find((x) => x.candidateId === 'c05').status).toBe('verified');
  });
  it('kandidat yang DIKUTIP tidak pernah diturunkan (sumber yang dipakai harus benar-benar valid)', () => {
    const r = reconcileVerification(mkVerification(), { c04: { urlOk: false, dateOk: true }, c05: { urlOk: true, dateOk: true } }, new Set(['c04', 'c05']));
    expect(r.demoted).toEqual([]); expect(r.verification.results.find((x) => x.candidateId === 'c04').status).toBe('verified');
  });
  it('yang cek langsungnya sama dan lolos, atau tanpa hasil cek langsung, tidak disentuh', () => {
    expect(reconcileVerification(mkVerification(), { c04: { urlOk: true, dateOk: true } }, new Set()).demoted).toEqual([]);
    expect(reconcileVerification(mkVerification(), {}, new Set()).demoted).toEqual([]);
  });
  it('masukan tidak dimutasi', () => {
    const v = mkVerification(); const snap = JSON.stringify(v); reconcileVerification(v, { c04: { urlOk: false, dateOk: false } }, new Set()); expect(JSON.stringify(v)).toBe(snap);
  });
});
