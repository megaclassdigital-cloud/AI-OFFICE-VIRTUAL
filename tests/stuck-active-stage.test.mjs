import { describe, it, expect } from 'vitest';
import { LIMITS, newJob, step } from '../scripts/orchestrator-core.mjs';
import { agentsToHeal } from '../scripts/sustain-core.mjs';

const T0 = 1_000_000_000;
const MIN = 60_000;

describe('jam tahap tidak boleh di masa depan (EDU-276: batas waktu tidak pernah menyala)', () => {
  const running = () => ({ ...newJob({ masterIssueId: 'm', identifier: 'EDU-9', nowMs: T0 }), phase: 'running', stageIndex: 4, stageIssueId: 's', stageStartedMs: T0 + 3 * 86_400_000, lastTickMs: T0 });
  it('jam di masa depan dikunci ke sekarang, lalu batas waktu tahap berlaku normal', () => {
    let r = step(running(), { stage: { status: 'in_progress' }, nowMs: T0 + MIN });
    expect(r.job.stageStartedMs).toBe(T0 + MIN);
    r = step(r.job, { stage: { status: 'in_progress' }, nowMs: T0 + MIN + LIMITS.stageTimeoutMs + 1000 });
    expect(r.actions.map((a) => a.type)).toContain('block');
  });
  it('saat offline jam tetap digeser maju (perilaku lama tidak berubah)', () => {
    const j = { ...running(), stageStartedMs: T0 };
    expect(step(j, { offline: true, nowMs: T0 + 5 * MIN }).job.stageStartedMs).toBe(T0 + 5 * MIN);
  });
});

describe('agentsToHeal: agen aktif yang error lama dipulihkan (EDU-276: QA error, tahap menunggu selamanya)', () => {
  const now = T0;
  const ag = (name, minAgo) => ({ name, status: 'error', lastHeartbeatAt: new Date(now - minAgo * MIN).toISOString() });
  it('agen aktif yang baru gagal dibiarkan; yang error sudah lama dipulihkan', () => {
    expect(agentsToHeal({ agents: [ag('QA', 5)], activeAgentName: 'QA', nowMs: now })).toEqual([]);
    expect(agentsToHeal({ agents: [ag('QA', 40)], activeAgentName: 'QA', nowMs: now }).map((a) => a.name)).toEqual(['QA']);
  });
  it('agen non-aktif tetap memakai batas lama (4 menit)', () => {
    expect(agentsToHeal({ agents: [ag('Designer', 5)], activeAgentName: 'QA', nowMs: now }).map((a) => a.name)).toEqual(['Designer']);
  });
});
