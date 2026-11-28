import { describe, it, expect } from 'vitest';
import { isWeak, agentCapacity, capacityLevel, capacityGate, stageHold, MAX_HOLD_MS } from '../scripts/capacity-core.mjs';
import { decideStart, DEFAULTS } from '../scripts/megaclass/autonomy-core.mjs';
import { decideAutoBrief } from '../scripts/autonomy-core.mjs';
import { step, newJob } from '../scripts/megaclass/pipeline-core.mjs';

const NOW = Date.parse('2026-11-14T14:00:00Z'); const H = 3_600_000;
const chain = [
  { id: 'haiku', provider: 'claude' },
  { id: 'g35', adapterConfig: { model: 'google/gemini-3.5-flash' } },
  { id: 'chatgpt', provider: 'chatgpt' },
  { id: 'deepseek', label: 'opencode deepseek-v4.1-flash (gratis)', adapterConfig: { model: 'opencode/deepseek-v4.1-flash-free' } },
];
const ag = (blocked) => ({ Scriptwriter: { chain, blocked }, 'Video Editor': { chain, blocked }, QA: { chain, blocked } });
const needed = ['Scriptwriter', 'Video Editor', 'QA'];
const ALL = (t) => ({ haiku: t, g35: t, chatgpt: t });

describe('isWeak', () => {
  it('model gratis lemah; Claude/Gemini/ChatGPT kuat; tier eksplisit menang', () => {
    expect(isWeak({ id: 'deepseek', adapterConfig: { model: 'opencode/deepseek-v4.1-flash-free' } })).toBe(true);
    expect(isWeak({ id: 'nemotron-vl' })).toBe(true);
    expect(isWeak({ id: 'mimo' })).toBe(true);
    expect(isWeak({ id: 'glm' })).toBe(true);
    expect(isWeak({ id: 'haiku', provider: 'claude' })).toBe(false);
    expect(isWeak({ id: 'g35', adapterConfig: { model: 'google/gemini-3.5-flash' } })).toBe(false);
    expect(isWeak({ id: 'chatgpt' })).toBe(false);
    expect(isWeak({ id: 'x', tier: 'lemah' })).toBe(true);
    expect(isWeak({ id: 'glm', tier: 'kuat' })).toBe(false);
  });
});

describe('capacityLevel', () => {
  it('normal bila model utama bebas', () => { expect(capacityLevel({ agents: ag({}), needed, nowMs: NOW }).level).toBe('normal'); });
  it('hemat bila utama terblokir tetapi cadangan kuat ada', () => {
    const c = capacityLevel({ agents: ag({ haiku: NOW + 2 * H }), needed, nowMs: NOW });
    expect(c.level).toBe('hemat');
    expect(c.degraded).toEqual(needed);
  });
  it('darurat bila semua model kuat terblokir; pulih = yang PERTAMA pulih', () => {
    const c = capacityLevel({ agents: ag({ haiku: NOW + 2 * H, g35: NOW + 5 * H, chatgpt: NOW + 3 * H }), needed, nowMs: NOW });
    expect(c.level).toBe('darurat');
    expect(c.retryAtMs).toBe(NOW + 2 * H);
    expect(c.exhausted).toEqual(needed);
  });
  it('blokir kedaluwarsa tidak dihitung; Manager tidak dihitung bila needed kosong', () => {
    expect(capacityLevel({ agents: ag({ haiku: NOW - 1 }), needed, nowMs: NOW }).level).toBe('normal');
    expect(capacityLevel({ agents: { Manager: { chain, blocked: ALL(NOW + H) } }, nowMs: NOW }).level).toBe('normal');
  });
  it('agent yang hanya punya model lemah tak pernah dianggap kuat', () => {
    expect(agentCapacity({ chain: [chain[3]], blocked: {}, nowMs: NOW }).strongAvailable).toBe(false);
  });
});

describe('capacityGate + gerbang Mega', () => {
  const base = { settings: {}, nowMs: NOW, bootMs: NOW - 3_600_000, freeMemMB: 4000 };
  it('normal: perilaku lama (maxPerDay 3)', () => {
    const d = decideStart({ ...base, capacity: capacityLevel({ agents: ag({}), needed, nowMs: NOW }) });
    expect(d.allow).toBe(true);
    expect(d.limit).toBe(3);
  });
  it('hemat: 1 per hari dan paralel 1', () => {
    const cap = capacityLevel({ agents: ag({ haiku: NOW + H }), needed, nowMs: NOW });
    const d = decideStart({ ...base, capacity: cap });
    expect(d.allow).toBe(true);
    expect(d.limit).toBe(1);
    expect(d.maxActive).toBe(1);
    expect(d.code).toBe('hemat-limit');
    expect(decideStart({ ...base, capacity: cap, startedToday: 1 }).allow).toBe(false);
  });
  it('darurat: konten baru ditahan dengan waktu coba ulang', () => {
    const cap = capacityLevel({ agents: ag(ALL(NOW + H)), needed, nowMs: NOW });
    const d = decideStart({ ...base, capacity: cap });
    expect(d.allow).toBe(false);
    expect(d.code).toBe('limit-model');
    expect(d.retryAtMs).toBe(NOW + H);
  });
  it('tanpa capacity (null) tidak mengubah apa pun', () => {
    expect(decideStart({ ...base }).allow).toBe(true);
    expect(DEFAULTS.capacity.hematMaxPerDay).toBe(1);
  });
  it('daruratHoldsNewContent=false mengizinkan tetap mulai', () => {
    const cap = capacityLevel({ agents: ag(ALL(NOW + H)), needed, nowMs: NOW });
    expect(capacityGate(cap, { daruratHoldsNewContent: false }, {}).allow).toBe(true);
  });
});

describe('gerbang EdukasiAI', () => {
  const ctx = (capacity, extra = {}) => ({ settings: {}, nowMs: NOW, idle: { job: false, followers: 0, pending: 0, inbox: 0 }, awaitingOwner: 0, postingWaiting: 0, briefLog: [], recentAutoOutcomes: [], capacity, ...extra });
  it('darurat menahan brief otomatis; hemat memotong ke 1/hari; normal tetap aktif', () => {
    const dar = capacityLevel({ agents: ag(ALL(NOW + H)), needed, nowMs: NOW });
    expect(decideAutoBrief(ctx(dar)).code).toBe('limit-model');
    const hem = capacityLevel({ agents: ag({ haiku: NOW + H }), needed, nowMs: NOW });
    expect(decideAutoBrief(ctx(hem)).act).toBe(true);
    expect(decideAutoBrief(ctx(hem, { briefLog: [{ atMs: NOW - 60 * 60_000 }], settings: { minGapMinutes: 1 } })).code).toBe('batas-harian');
    expect(decideAutoBrief(ctx(null)).act).toBe(true);
  });
});

describe('pipeline Mega: tahap ditahan saat model kuat habis', () => {
  const dar = capacityLevel({ agents: ag({ haiku: NOW + H, g35: NOW + 4 * H, chatgpt: NOW + 3 * H }), needed, nowMs: NOW });
  const run = (over = {}) => ({ ...newJob({ id: 'MC-X', nowMs: NOW - 600_000 }), phase: 'running', stageIndex: 0, stageIssueId: 'iss', stageStartedMs: NOW - 300_000, ...over });
  it('keluaran tidak valid saat darurat: tidak menambah invalid, tidak diblokir, ditahan sampai pulih', () => {
    const r = step(run({ invalid: 2 }), { nowMs: NOW, capacity: dar, stage: { status: 'in_review', failed: false }, output: { ok: false, errors: ['x'] }, format: 'video-faceless' });
    expect(r.job.phase).toBe('running');
    expect(r.job.invalid).toBe(2);
    expect(r.job.pendingRetry).toBeTruthy();
    expect(r.job.holdUntilMs).toBe(NOW + H);
    expect(r.actions).toEqual([]);
  });
  it('batas pemakaian saat darurat tidak menghitung limitHits dan tidak memblokir', () => {
    const r = step(run({ limitHits: 8 }), { nowMs: NOW, capacity: dar, stage: { status: 'in_review', failed: true, error: 'usage limit reached' }, output: null });
    expect(r.job.phase).toBe('running');
    expect(r.job.limitHits).toBe(8);
    expect(r.job.pendingRetry).toBeTruthy();
  });
  it('tahan tidak lebih dari 1 jam sekali; pulih -> retry normal', () => {
    const far = capacityLevel({ agents: ag(ALL(NOW + 9 * H)), needed, nowMs: NOW });
    expect(stageHold(far, 'Scriptwriter', NOW).untilMs).toBe(NOW + MAX_HOLD_MS);
    const held = step(run(), { nowMs: NOW, capacity: far, stage: { status: 'in_review', failed: true, error: 'usage limit' }, output: null }).job;
    const t2 = held.holdUntilMs + 1;
    const after = step(held, { nowMs: t2, capacity: capacityLevel({ agents: ag({}), needed, nowMs: t2 }), stage: null, output: null });
    expect(after.actions[0]).toMatchObject({ type: 'retryStage', stage: 'scriptwriter' });
  });
  it('antrean baru: tahap pertama tidak dibuat saat darurat, dibuat saat normal', () => {
    const q = newJob({ id: 'MC-Y', nowMs: NOW });
    const r = step(q, { nowMs: NOW, capacity: dar, format: 'video-faceless' });
    expect(r.actions.find((a) => a.type === 'createStage')).toBeUndefined();
    expect(r.job.pendingRetry).toBeTruthy();
    expect(step(q, { nowMs: NOW, capacity: capacityLevel({ agents: ag({}), needed, nowMs: NOW }), format: 'video-faceless' }).actions[0].type).toBe('createStage');
  });
  it('tanpa capacity perilaku lama utuh (invalid ke-3 -> blocked)', () => {
    const r = step(run({ invalid: 2 }), { nowMs: NOW, stage: { status: 'in_review', failed: false }, output: { ok: false, errors: ['x'] }, format: 'video-faceless' });
    expect(r.job.phase).toBe('blocked');
  });
});

describe('Video Editor dilewati saat limit (draf mekanis kode)', () => {
  const dar = capacityLevel({ agents: ag(ALL(NOW + 3 * H)), needed, nowMs: NOW });
  const hem = capacityLevel({ agents: ag({ haiku: NOW + H }), needed, nowMs: NOW });
  const afterBrief = { ...newJob({ id: 'MC-Z', nowMs: NOW - 600_000 }), phase: 'running', stageIndex: 0, stageIssueId: 'iss', stageStartedMs: NOW - 300_000 };
  const facts = (extra) => ({ nowMs: NOW, stage: { status: 'in_review', failed: false }, output: { ok: true }, format: 'video-faceless', ...extra });
  it('darurat tanpa draf: tahap Video Editor ditahan; dengan draf: tahap tetap dibuat (orkestrator memakai draf)', () => {
    const held = step(afterBrief, facts({ capacity: dar }));
    expect(held.actions.find((a) => a.type === 'createStage')).toBeUndefined();
    expect(held.job.pendingRetry).toBeTruthy();
    const ok = step(afterBrief, facts({ capacity: dar, draftFallback: true }));
    expect(ok.actions[0]).toMatchObject({ type: 'createStage', stage: 'video-editor' });
  });
  it('umpan balik QA/owner tidak boleh memakai draf: tetap ditahan', () => {
    const j = { ...afterBrief, stageIndex: 3, stageIssueId: 'qa' };
    const r = step(j, { nowMs: NOW, capacity: dar, draftFallback: true, format: 'video-faceless', stage: { status: 'in_review', failed: false }, output: { qaReturn: { to: 'designer', notes: ['perbaiki jeda'] } } });
    expect(r.actions.find((a) => a.type === 'createStage')).toBeUndefined();
    expect(r.job.pendingRetry).toBeTruthy();
  });
  it('draftFallbackOk: hanya saat Video Editor non-normal, dapat dimatikan lewat env', async () => {
    const { draftFallbackOk, draftEligibleFeedback } = await import('../scripts/megaclass/orchestrator.mjs');
    expect(draftFallbackOk(dar)).toBe(true);
    expect(draftFallbackOk(hem)).toBe(true);
    expect(draftFallbackOk(capacityLevel({ agents: ag({}), needed, nowMs: NOW }))).toBe(false);
    expect(draftFallbackOk(null)).toBe(false);
    process.env.MEGA_DRAFT_FALLBACK = 'off'; expect(draftFallbackOk(dar)).toBe(false); delete process.env.MEGA_DRAFT_FALLBACK;
    expect(draftEligibleFeedback(null)).toBe(true);
    expect(draftEligibleFeedback('Keluaran ditolak kode (percobaan 1/2):\n- x')).toBe(true);
    expect(draftEligibleFeedback('Putaran perbaikan 1/2 dari QA')).toBe(false);
    expect(draftEligibleFeedback('Revisi dari OWNER (wajib dipenuhi)')).toBe(false);
  });
});

describe('pemutus EdukasiAI tidak menghitung kegagalan karena limit model', () => {
  it('blokir "terminal limit" diabaikan; blokir konten tetap dihitung', async () => {
    const { autoOutcomes, AUTO_MARKER } = await import('../scripts/autonomy-core.mjs');
    const mk = (phase, reason, t) => ({ brief: AUTO_MARKER + ' x', phase, blockReason: reason, endedMs: t });
    const hist = [mk('blocked', 'run Manager gagal: ACP agent reported a terminal limit failure.', 1), mk('blocked', 'Copywriter melewati batas waktu', 2), mk('done', '', 3), mk('blocked', 'You exceeded your current quota', 4)];
    expect(autoOutcomes(hist, 0)).toEqual(['blocked', 'ok']);
  });
});

describe('giliran bergantian Mega <-> EdukasiAI', () => {
  it('divisi lain sibuk: tunggu; idle: boleh; mengalah bila lawan menunggu dan saya terakhir memulai', async () => {
    const { decideTurn } = await import('../scripts/turn-core.mjs');
    expect(decideTurn({ me: 'mega', busy: { mega: false, edukasiai: true }, nowMs: NOW })).toMatchObject({ allow: false, code: 'giliran' });
    expect(decideTurn({ me: 'edukasiai', busy: { mega: true, edukasiai: false }, nowMs: NOW }).allow).toBe(false);
    expect(decideTurn({ me: 'mega', busy: { mega: false, edukasiai: false }, nowMs: NOW }).allow).toBe(true);
    const shared = { lastStart: { mega: NOW - 1000, edukasiai: NOW - 600_000 }, waiting: { edukasiai: NOW - 30_000 } };
    expect(decideTurn({ me: 'mega', busy: { mega: false, edukasiai: false }, shared, nowMs: NOW }).allow).toBe(false);
    expect(decideTurn({ me: 'edukasiai', busy: { mega: false, edukasiai: false }, shared: { ...shared, waiting: { mega: NOW - 30_000 } }, nowMs: NOW }).allow).toBe(true);
    expect(decideTurn({ me: 'mega', busy: { mega: false, edukasiai: false }, shared: { ...shared, waiting: { edukasiai: NOW - 10 * 60_000 } }, nowMs: NOW }).allow).toBe(true); // penanda basi
    expect(decideTurn({ me: 'mega', nowMs: NOW }).allow).toBe(true);
  });
  it('gerbang Mega dan EdukasiAI menghormati giliran, lantai RAM 250 MB, dan batas RAM yang dilonggarkan', () => {
    const base = { settings: { minFreeMemMB: 300 }, nowMs: NOW, bootMs: NOW - 3_600_000 };
    expect(decideStart({ ...base, freeMemMB: 320 }).allow).toBe(true);
    expect(decideStart({ ...base, freeMemMB: 280 }).code).toBe('ram-sesak');
    expect(decideStart({ settings: { minFreeMemMB: 100 }, nowMs: NOW, bootMs: NOW - 3_600_000, freeMemMB: 200 }).code).toBe('ram-sesak'); // lantai keras 250
    expect(decideStart({ ...base, freeMemMB: 4000, turn: { allow: false, reason: 'EdukasiAI sibuk' } })).toMatchObject({ allow: false, code: 'giliran' });
    const ctx = { settings: {}, nowMs: NOW, idle: { job: false, followers: 0, pending: 0, inbox: 0 }, awaitingOwner: 0, postingWaiting: 0, briefLog: [], recentAutoOutcomes: [] };
    expect(decideAutoBrief({ ...ctx, turn: { allow: false, reason: 'Mega sibuk' } })).toMatchObject({ act: false, code: 'giliran' });
    expect(decideAutoBrief({ ...ctx, turn: { allow: true } }).act).toBe(true);
  });
  it('divisionBusy: job menunggu owner/ditahan tidak dihitung sibuk', async () => {
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const { divisionBusy, checkTurn, markWaiting, noteStart } = await import('../scripts/turn.mjs');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-')); fs.mkdirSync(path.join(root, 'workspace', 'agent', 'megaclass'), { recursive: true });
    fs.writeFileSync(path.join(root, 'workspace', 'agent', 'megaclass', 'pipeline-state.json'), JSON.stringify({ jobs: [{ id: 'A', phase: 'awaiting_owner' }, { id: 'B', phase: 'approved' }] }));
    fs.writeFileSync(path.join(root, 'workspace', 'orchestrator-state.json'), JSON.stringify({ job: null, followers: [], pending: [{ hold: true }] }));
    expect(divisionBusy({ root })).toEqual({ mega: false, edukasiai: false });
    fs.writeFileSync(path.join(root, 'workspace', 'agent', 'megaclass', 'pipeline-state.json'), JSON.stringify({ jobs: [{ id: 'A', phase: 'rendering' }] }));
    expect(divisionBusy({ root }).mega).toBe(true);
    const prevMin = process.env.AAO_CONCURRENT_MIN_FREE_MB; process.env.AAO_CONCURRENT_MIN_FREE_MB = '99999999'; // deterministik: tanpa jalur 'RAM cukup, boleh bersamaan' milik mesin ini
    try { expect(checkTurn('edukasiai', { root, nowMs: NOW }).allow).toBe(false); } finally { if (prevMin === undefined) delete process.env.AAO_CONCURRENT_MIN_FREE_MB; else process.env.AAO_CONCURRENT_MIN_FREE_MB = prevMin; }
    noteStart('mega', { root, nowMs: NOW }); markWaiting('edukasiai', { root, nowMs: NOW });
    expect(JSON.parse(fs.readFileSync(path.join(root, 'workspace', 'division-turn.json'), 'utf8')).lastStart.mega).toBe(NOW);
    expect(checkTurn('mega', { root: path.join(root, 'tidak-ada') }).allow).toBe(true); // berkas hilang = boleh
  });
});
