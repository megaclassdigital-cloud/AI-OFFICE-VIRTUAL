import { describe, it, expect } from 'vitest';
import { isInfraBlock, decideAutoRetry, decideAutoResume, agentsToHeal, holdFallbackDecision, fallbackFeedback } from '../scripts/sustain-core.mjs';
import { decideAutoBrief } from '../scripts/autonomy-core.mjs';

const MIN = 60_000; const NOW = 1_800_000_000_000;
const blocked = (over = {}) => ({ phase: 'blocked', stageIndex: 2, blockReason: 'tahap Copywriter gagal: Process lost -- child pid 21388 is no longer running', endedMs: NOW - 10 * MIN, ...over });
const ok = { paperclipOk: true, anotherActive: false, nowMs: NOW };

describe('pemulihan mandiri: coba ulang tahap terblokir', () => {
  it('gangguan infrastruktur dikenali; penolakan mutu tidak', () => {
    for (const r of ['Process lost -- child pid 1', 'fetch failed', 'claude_auth_required', 'ECONNRESET', 'run timed out', 'plugin approval-gate belum siap', 'Adapter failed', 'HTTP 503']) expect(isInfraBlock(r), r).toBe(true);
    for (const r of ['QA menolak: font salah', 'work order tidak valid', 'jatah revisi habis', '', null, undefined]) expect(isInfraBlock(r), String(r)).toBe(false);
  });
  it('mencoba ulang bila infra + Paperclip sehat + tidak ada job aktif + cukup lama + jatah ada', () => {
    expect(decideAutoRetry({ job: blocked(), ...ok })).toMatchObject({ retry: true, attempt: 1 });
    expect(decideAutoRetry({ job: blocked({ autoRetries: 1 }), ...ok })).toMatchObject({ retry: true, attempt: 2 });
  });
  it('tidak mencoba ulang: jatah habis, bukan infra, Paperclip belum sehat, ada job aktif, belum ada tahap, terlalu lama, terlalu baru', () => {
    expect(decideAutoRetry({ job: blocked({ autoRetries: 2 }), ...ok }).code).toBe('jatah-habis');
    expect(decideAutoRetry({ job: blocked({ blockReason: 'QA menolak' }), ...ok }).code).toBe('bukan-infrastruktur');
    expect(decideAutoRetry({ job: blocked(), ...ok, paperclipOk: false }).code).toBe('paperclip-belum-sehat');
    expect(decideAutoRetry({ job: blocked(), ...ok, anotherActive: true }).code).toBe('ada-job-aktif');
    expect(decideAutoRetry({ job: blocked({ stageIndex: -1 }), ...ok }).code).toBe('belum-ada-tahap');
    expect(decideAutoRetry({ job: blocked({ endedMs: NOW - 7 * 3_600_000 }), ...ok }).code).toBe('terlalu-lama');
    expect(decideAutoRetry({ job: blocked({ endedMs: NOW - MIN }), ...ok })).toMatchObject({ retry: false, code: 'tunggu-pulih' });
    expect(decideAutoRetry({ job: { phase: 'done' }, ...ok }).code).toBe('bukan-terblokir');
    expect(decideAutoRetry({ job: undefined, ...ok }).retry).toBe(false);
  });
});

describe('pemulihan mandiri: status error agen', () => {
  const agents = [{ id: 'a', name: 'Researcher', status: 'error', lastHeartbeatAt: new Date(NOW - 30 * MIN).toISOString() }, { id: 'b', name: 'Manager', status: 'error', lastHeartbeatAt: new Date(NOW - MIN).toISOString() },
    { id: 'c', name: 'QA', status: 'idle' }, { id: 'd', name: 'Designer', status: 'paused' }, { id: 'e', name: 'Verifier', status: 'error' }];
  it('hanya error yang sudah lama (agen tahap aktif butuh error lebih tua, 15 menit); tidak menyentuh yang idle atau yang DIJEDA owner', () => {
    expect(agentsToHeal({ agents, activeAgentName: null, nowMs: NOW }).map((a) => a.id)).toEqual(['a', 'e']);
    expect(agentsToHeal({ agents, activeAgentName: 'Researcher', nowMs: NOW }).map((a) => a.id)).toEqual(['a', 'e']);
    expect(agentsToHeal({ agents: [{ ...agents[0], lastHeartbeatAt: new Date(NOW - 5 * MIN).toISOString() }], activeAgentName: 'Researcher', nowMs: NOW })).toEqual([]);
    expect(agentsToHeal({ agents: undefined, nowMs: NOW })).toEqual([]);
  });
});

describe('gambar asli tak kunjung tersedia', () => {
  const since = NOW - 40 * MIN;
  it('hanya konten otomatis, setelah 30 menit, dengan jatah 2 putaran', () => {
    expect(holdFallbackDecision({ auto: true, sinceMs: since, nowMs: NOW }).fallback).toBe(true);
    expect(holdFallbackDecision({ auto: false, sinceMs: since, nowMs: NOW }).code).toBe('bukan-otomatis'); // brief owner: owner yang memutuskan
    expect(holdFallbackDecision({ auto: true, sinceMs: NOW - 10 * MIN, nowMs: NOW }).code).toBe('belum-waktunya');
    expect(holdFallbackDecision({ auto: true, sinceMs: since, nowMs: NOW, rounds: 2 }).code).toBe('jatah-habis');
    expect(holdFallbackDecision({ auto: true, sinceMs: 0, nowMs: NOW }).fallback).toBe(false);
  });
  it('umpan balik menyebut berkas dan melarang gambar pengganti tak terverifikasi', () => {
    const t = fallbackFeedback([{ file: 'securebio-accenture.png', reason: 'google: blocked' }], 41);
    expect(t).toMatch(/securebio-accenture\.png/); expect(t).toMatch(/TANPA gambar itu/); expect(t).toMatch(/placeholder/);
  });
});

describe('kantor otonom menahan diri saat RAM menipis', () => {
  it('lowMemory => tidak membuat brief', () => {
    const ctx = { settings: {}, nowMs: Date.parse('2026-10-17T03:00:00Z'), paused: false, offline: false, idle: { job: false, followers: 0, pending: 0, inbox: 0 }, awaitingOwner: 0, briefLog: [], recentAutoOutcomes: [] };
    expect(decideAutoBrief(ctx).act).toBe(true);
    expect(decideAutoBrief({ ...ctx, lowMemory: true })).toMatchObject({ act: false, code: 'ram-menipis' });
  });
});

import { needsSessionReset } from '../scripts/sustain-core.mjs';
describe('sesi lama yang tak bisa dilanjutkan', () => {
  it('dikenali sebagai perlu reset sesi dan tetap tergolong gangguan infrastruktur (layak dicoba ulang)', () => {
    for (const r of ['Requests ending with a model turn are not supported.', 'cannot resume session', 'Session not found']) { expect(needsSessionReset(r), r).toBe(true); expect(isInfraBlock(r), r).toBe(true); }
    expect(needsSessionReset('QA menolak: font salah')).toBe(false);
  });
});

import { decideAutoRecheck, decideAutoHandoff } from '../scripts/sustain-core.mjs';
describe('pemulihan mandiri: nilai ulang blokir gerbang dan serah ke owner', () => {
  const gate = (over = {}) => ({ phase: 'blocked', stageIndex: 3, blockReason: 'keluaran tahap Designer tetap tidak lolos: render gagal: tanpa keluaran', endedMs: NOW - 5 * MIN, ...over });
  it('blokir gerbang dinilai ulang otomatis maks 2x; infrastruktur/lama/ada job aktif tidak', () => {
    expect(decideAutoRecheck({ job: gate(), nowMs: NOW })).toMatchObject({ recheck: true, attempt: 1 });
    expect(decideAutoRecheck({ job: gate({ autoRechecks: 1 }), nowMs: NOW })).toMatchObject({ recheck: true, attempt: 2 });
    expect(decideAutoRecheck({ job: gate({ autoRechecks: 2 }), nowMs: NOW }).code).toBe('jatah-habis');
    expect(decideAutoRecheck({ job: gate({ blockReason: 'tahap Copywriter gagal: quota' }), nowMs: NOW }).code).toBe('bukan-gerbang');
    expect(decideAutoRecheck({ job: gate(), nowMs: NOW, anotherActive: true }).code).toBe('ada-job-aktif');
    expect(decideAutoRecheck({ job: gate({ endedMs: NOW - 7 * 3_600_000 }), nowMs: NOW }).code).toBe('terlalu-lama');
    expect(decideAutoRecheck({ job: gate({ endedMs: NOW - 30_000 }), nowMs: NOW }).code).toBe('tunggu');
  });
  const qa = (over = {}) => ({ phase: 'blocked', stageIndex: 4, blockReason: 'QA masih menolak setelah 2 putaran revisi (x); butuh keputusan owner', endedMs: NOW - 5 * MIN, ...over });
  it('serah ke owner: hanya konten OTOMATIS yang berhenti di QA (jatah habis), sekali, dan dapat dimatikan', () => {
    expect(decideAutoHandoff({ job: qa(), nowMs: NOW })).toMatchObject({ handoff: true });
    expect(decideAutoHandoff({ job: qa(), nowMs: NOW }).handoff).toBe(true); // brief owner juga: tidak boleh menggantung di 'perlu keputusan'
    expect(decideAutoHandoff({ job: qa({ blockReason: 'finalisasi QA gagal: {"ok":false}' }), nowMs: NOW }).handoff).toBe(true);
    expect(decideAutoHandoff({ job: qa({ endedMs: NOW - 13 * 3_600_000 }), nowMs: NOW }).handoff).toBe(true);
    expect(decideAutoHandoff({ job: qa({ autoHandoffs: 3 }), nowMs: NOW }).code).toBe('sudah');
    expect(decideAutoHandoff({ job: qa({ autoHandoff: true, autoHandoffs: 1 }), nowMs: NOW }).handoff).toBe(true);
    expect(decideAutoHandoff({ job: qa({ stageIndex: 3 }), nowMs: NOW }).code).toBe('bukan-qa');
    expect(decideAutoHandoff({ job: qa({ blockReason: 'tahap QA gagal: fetch failed' }), nowMs: NOW }).code).toBe('bukan-jatah-qa');
    expect(decideAutoHandoff({ job: qa(), nowMs: NOW, settings: { autoHandoffToOwner: false } }).code).toBe('dimatikan');
    expect(decideAutoHandoff({ job: qa(), nowMs: NOW, anotherActive: true }).code).toBe('ada-job-aktif');
  });
});

describe('tanpa klik owner: jatah coba ulang diisi ulang dan jeda pemutus dilanjutkan sendiri', () => {
  const MINUTE = 60_000; const T0 = Date.parse('2026-11-01T03:00:00Z');
  const blk = (o = {}) => ({ phase: 'blocked', stageIndex: 3, blockReason: 'tahap Designer terhalang', endedMs: T0 - 60 * MINUTE, autoRetries: 2, ...o });
  const base = { nowMs: T0, paperclipOk: true, anotherActive: false };
  it('jatah habis diisi ulang sesudah 45 menit (maks 4 kali), selain blokir kuota', () => {
    expect(decideAutoRetry({ job: blk({ endedMs: T0 - 10 * MINUTE }), ...base }).code).toBe('jatah-habis');
    const d = decideAutoRetry({ job: blk(), ...base });
    expect(d).toMatchObject({ retry: true, rearm: true, attempt: 1 });
    expect(decideAutoRetry({ job: blk({ autoRearms: 4 }), ...base }).code).toBe('jatah-habis');
  });
  it('blokir kuota hanya diisi ulang bila model agen sudah berganti', () => {
    const q = blk({ blockReason: 'You exceeded your current quota', blockAgentEntry: 'g35lite' });
    expect(decideAutoRetry({ job: q, ...base, agentEntryNow: 'g35lite' }).retry).toBe(false);
    expect(decideAutoRetry({ job: q, ...base, agentEntryNow: 'haiku' })).toMatchObject({ retry: true, rearm: true });
  });
  it('decideAutoResume: hanya jeda buatan pemutus, sesudah 20 menit, maks 3x per 24 jam, jeda owner tak disentuh', () => {
    const ap = { at: T0 - 30 * MINUTE };
    expect(decideAutoResume({ autoPause: ap, settingsMtimeMs: ap.at - 1000, nowMs: T0 }).resume).toBe(true);
    expect(decideAutoResume({ autoPause: { at: T0 - 5 * MINUTE }, settingsMtimeMs: T0 - 5 * MINUTE, nowMs: T0 }).code).toBe('tunggu');
    expect(decideAutoResume({ autoPause: ap, settingsMtimeMs: T0 - 2 * MINUTE, nowMs: T0 }).code).toBe('jeda-owner');
    expect(decideAutoResume({ autoPause: null, settingsMtimeMs: 0, nowMs: T0 }).code).toBe('bukan-jeda-otomatis');
    expect(decideAutoResume({ autoPause: ap, settingsMtimeMs: ap.at, nowMs: T0, resumes: [T0 - 1, T0 - 2, T0 - 3] }).code).toBe('jatah-habis');
  });
});
