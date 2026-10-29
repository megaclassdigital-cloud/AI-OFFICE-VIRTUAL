import { describe, it, expect } from 'vitest';
import { runRow, aggregate, findWaste } from '../scripts/usage-core.mjs';

const mk = (agentId, status, i, o, extra = {}) => ({ id: Math.random().toString(36), agentId, status, startedAt: '2026-10-05T03:00:00Z', finishedAt: '2026-10-05T03:02:00Z', usageJson: { inputTokens: i, outputTokens: o, model: 'm1', ...extra }, contextSnapshot: {} });
const names = { a: 'Researcher', b: 'Copywriter' };

describe('runRow', () => {
  it('menghitung token dan tahan terhadap usage kosong', () => {
    expect(runRow(mk('a', 'succeeded', 100, 20), names)).toMatchObject({ agent: 'Researcher', input: 100, output: 20, total: 120 });
    expect(runRow({ agentId: 'a', status: 'failed' }, names).total).toBe(0);
  });
  it('mengenali limit dari pesan galat', () => {
    expect(runRow({ ...mk('a', 'failed', 1, 1), error: "You've hit your weekly limit" }, names).limitHit).toBe(true);
    expect(runRow({ ...mk('a', 'failed', 1, 1), error: 'schema invalid' }, names).limitHit).toBe(false);
  });
  it('mengambil EDU dari konteks bila ada', () => {
    expect(runRow({ ...mk('a', 'succeeded', 1, 1), contextSnapshot: { taskKey: 'EDU-281' } }, names).contentId).toBe('EDU-281');
  });
});

describe('aggregate + findWaste', () => {
  const rows = [
    ...Array.from({ length: 6 }, () => mk('a', 'failed', 900_000, 10_000)),
    ...Array.from({ length: 6 }, () => mk('a', 'succeeded', 900_000, 10_000)),
    ...Array.from({ length: 6 }, () => mk('b', 'succeeded', 10_000, 1_000)),
  ].map((r) => runRow(r, names));
  const agg = aggregate(rows);
  it('menjumlah total, per agent, dan token terbuang', () => {
    expect(agg.total.runs).toBe(18);
    expect(agg.byAgent[0]).toMatchObject({ key: 'Researcher', runs: 12, failed: 6, wastedTokens: 6 * 910_000 });
    expect(agg.byModel[0].key).toBe('m1');
  });
  it('menandai agent boros dan run gagal', () => {
    const f = findWaste(agg);
    expect(f.some((x) => x.agent === 'Researcher' && /terbuang/.test(x.finding))).toBe(true);
    expect(f.some((x) => x.agent === 'Researcher' && /median/.test(x.finding))).toBe(true);
    expect(f.some((x) => x.agent === 'Copywriter')).toBe(false);
  });
  it('data kosong tidak error', () => {
    expect(findWaste(aggregate([]))).toEqual([]);
  });
});
