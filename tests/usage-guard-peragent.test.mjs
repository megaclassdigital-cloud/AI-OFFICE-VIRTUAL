import { describe, it, expect } from 'vitest';
import { normalizeLimits, enforce } from '../plugins/aao-approval-gate/src/usage-guard.js';

const NOW = Date.parse('2026-10-09T08:00:00Z');
const runsFor = (agentId, n) => Array.from({ length: n }, (_, i) => ({ agentId, startedAt: `2026-10-09T0${i % 8}:00:00Z`, finishedAt: `2026-10-09T0${i % 8}:01:00Z` }));
const mk = (runs, names) => {
  const log = { paused: [] };
  return {
    log,
    deps: {
      listRuns: async () => runs,
      getAgent: async (id) => ({ id, name: names[id], status: 'idle' }),
      pauseAgent: async (id) => log.paused.push(id),
      audit: async () => {},
    },
  };
};

describe('batas per agent (perAgent)', () => {
  const limitsRaw = { maxRunsPerAgentPerDay: 6, perAgent: { Manager: { maxRunsPerAgentPerDay: 40 } } };

  it('Manager boleh melewati batas umum, agent lain tetap di-pause', async () => {
    const { log, deps } = mk([...runsFor('m', 10), ...runsFor('r', 7)], { m: 'Manager', r: 'Researcher' });
    const r = await enforce({ companyId: 'c', limitsRaw, nowMs: NOW, deps });
    expect(r.paused).toEqual(['r']);
    expect(log.paused).toEqual(['r']);
  });

  it('Manager tetap di-pause saat melewati batas khususnya', async () => {
    const { deps } = mk(runsFor('m', 40), { m: 'Manager' });
    expect((await enforce({ companyId: 'c', limitsRaw, nowMs: NOW, deps })).paused).toEqual(['m']);
  });

  it('tanpa perAgent perilaku lama tidak berubah', async () => {
    const { deps } = mk(runsFor('m', 6), { m: 'Manager' });
    expect((await enforce({ companyId: 'c', limitsRaw: { maxRunsPerAgentPerDay: 6 }, nowMs: NOW, deps })).paused).toEqual(['m']);
  });

  it('validasi perAgent ketat: kunci tak dikenal, angka salah, bukan objek', () => {
    expect(() => normalizeLimits({ perAgent: { Manager: { maxRunsPerAgentPerDay: 0 } } })).toThrow();
    expect(() => normalizeLimits({ perAgent: { Manager: { bebas: 5 } } })).toThrow();
    expect(() => normalizeLimits({ perAgent: [] })).toThrow();
    expect(() => normalizeLimits({ perAgent: { Manager: { maxMinutesPerAgentPerDay: 120 } } })).not.toThrow();
  });

  it('run dibatalkan tidak dihitung (tidak memakai kuota), run lain tetap dihitung', async () => {
    const runs = [...runsFor('r', 5), ...runsFor('r', 4).map((x) => ({ ...x, status: 'cancelled' })), { agentId: 'r', startedAt: '2026-10-09T01:00:00Z', finishedAt: '2026-10-09T01:01:00Z', status: 'failed' }];
    const { deps } = mk(runs, { r: 'Researcher' });
    expect((await enforce({ companyId: 'c', limitsRaw: { maxRunsPerAgentPerDay: 7 }, nowMs: NOW, deps })).paused).toEqual([]);
    const { deps: d2 } = mk(runs, { r: 'Researcher' });
    expect((await enforce({ companyId: 'c', limitsRaw: { maxRunsPerAgentPerDay: 6 }, nowMs: NOW, deps: d2 })).paused).toEqual(['r']);
  });
});

describe('run gagal tanpa token tidak dihitung', () => {
  it('failed tanpa input/output token diabaikan; failed yang memakai token tetap dihitung', async () => {
    const base = { agentId: 'd', startedAt: '2026-10-09T01:00:00Z', finishedAt: '2026-10-09T01:01:00Z' };
    const runs = [
      ...Array.from({ length: 5 }, () => ({ ...base, status: 'failed', usageJson: { model: 'x' } })),
      ...Array.from({ length: 5 }, () => ({ ...base, status: 'failed', usageJson: { inputTokens: null } })),
      { ...base, status: 'failed', usageJson: { inputTokens: 1000, outputTokens: 5 } },
    ];
    const { deps, log } = mk(runs, { d: 'Designer' });
    await enforce({ companyId: 'c', limitsRaw: { maxRunsPerAgentPerDay: 3, timezoneOffsetMinutes: 0 }, deps, nowMs: NOW });
    expect(log.paused).toEqual([]);
  });
});
