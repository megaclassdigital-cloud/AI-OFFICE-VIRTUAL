import { describe, it, expect } from 'vitest';
import { supersededBlockedStage } from '../scripts/sustain-core.mjs';

describe('supersededBlockedStage: issue tahap lama yang diblokir tidak boleh menjebak agen di Pojok Bug', () => {
  const base = { title: 'EDU-124 · QA (10:07:58): Tren AI', status: 'blocked', id: 'qa-lama', liveStageIds: new Set(['designer-baru']), runningProds: new Set(['EDU-124']) };
  it('diblokir + produksinya sedang berjalan dengan issue tahap lain => digantikan (batalkan)', () => { expect(supersededBlockedStage(base)).toBe(true); });
  it('issue tahap yang SEDANG hidup tidak pernah dianggap digantikan', () => { expect(supersededBlockedStage({ ...base, id: 'designer-baru' })).toBe(false); });
  it('produksi tidak sedang berjalan (selesai/terblokir) => tidak disentuh aturan ini', () => { expect(supersededBlockedStage({ ...base, runningProds: new Set(['EDU-171']) })).toBe(false); expect(supersededBlockedStage({ ...base, runningProds: new Set() })).toBe(false); });
  it('hanya status blocked dan hanya judul issue tahap; masukan kosong aman', () => {
    expect(supersededBlockedStage({ ...base, status: 'in_review' })).toBe(false);
    expect(supersededBlockedStage({ ...base, title: 'Produksi: Konten otomatis' })).toBe(false);
    expect(supersededBlockedStage({ title: null, status: 'blocked', id: 'x' })).toBe(false);
  });
});

describe('supersededBlockedStage: issue tahap yatim', () => {
  const orphan = { title: 'EDU-124 · Designer', status: 'blocked', id: 'yatim', liveStageIds: new Set(), runningProds: new Set(), knownStageIds: new Set(['dirujuk']) };
  it('tidak dirujuk job mana pun => dibatalkan', () => { expect(supersededBlockedStage(orphan)).toBe(true); });
  it('dirujuk job (mis. riwayat terblokir) => tidak disentuh', () => { expect(supersededBlockedStage({ ...orphan, id: 'dirujuk' })).toBe(false); });
  it('tanpa knownStageIds perilaku lama', () => { expect(supersededBlockedStage({ ...orphan, knownStageIds: undefined })).toBe(false); });
});

import { limitResetAtMs, decideLimitResume, isSessionLimit } from '../scripts/sustain-core.mjs';
describe('limit sesi Claude: lanjut otomatis setelah reset', () => {
  const REASON = "Claude run failed: subtype=success: You've hit your session limit · resets 2pm (Asia/Jakarta)";
  const t = (iso) => Date.parse(iso);
  it('mengenali pesan limit dan membaca jam reset zona Jakarta (hari ini bila belum lewat, besok bila sudah)', () => {
    expect(isSessionLimit(REASON)).toBe(true); expect(isSessionLimit('Process lost')).toBe(false);
    expect(new Date(limitResetAtMs(REASON, t('2026-10-24T06:53:00Z'))).toISOString()).toBe('2026-10-24T07:00:00.000Z');
    expect(new Date(limitResetAtMs(REASON, t('2026-10-24T08:00:00Z'))).toISOString()).toBe('2026-10-25T07:00:00.000Z');
    expect(new Date(limitResetAtMs('resets 9:30am (Asia/Jakarta)', t('2026-10-24T06:53:00Z'))).toISOString()).toBe('2026-10-25T02:30:00.000Z');
    expect(limitResetAtMs('tanpa jam', t('2026-10-24T06:53:00Z'))).toBeNull();
  });
  it('menunggu sampai reset + jeda, lalu lanjut; tidak ada tahap = tidak; maks 3x', () => {
    const job = { phase: 'blocked', stageIndex: 2, blockReason: REASON, endedMs: t('2026-10-24T06:53:00Z') };
    expect(decideLimitResume({ job, nowMs: t('2026-10-24T06:59:00Z') })).toMatchObject({ resume: false, code: 'menunggu-reset' });
    expect(decideLimitResume({ job, nowMs: t('2026-10-24T07:03:00Z') })).toMatchObject({ resume: true, attempt: 1 });
    expect(decideLimitResume({ job: { ...job, stageIndex: -1 }, nowMs: t('2026-10-24T07:03:00Z') }).resume).toBe(false);
    expect(decideLimitResume({ job: { ...job, limitResumes: 3 }, nowMs: t('2026-10-24T07:03:00Z') }).code).toBe('jatah-habis');
    expect(decideLimitResume({ job: { ...job, blockReason: 'Process lost' }, nowMs: t('2026-10-24T07:03:00Z') }).code).toBe('bukan-limit');
  });
});
