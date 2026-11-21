import { test } from 'vitest';
import assert from 'node:assert/strict';
import { proposeSchedule, twinSchedule } from '../scripts/marketing/schedule.mjs';

// Slot WIB: 09:00 (02:00Z), 15:00 (08:00Z), 21:00 (14:00Z). Keputusan owner 20 Nov 2026: terbit di hari yang sama.
const now = new Date('2026-11-17T03:00:00Z'); // Selasa 10:00 WIB

test('hari yang sama: 10:00 WIB mendapat slot 15:00 WIB hari itu', () => {
  assert.equal(proposeSchedule([], now).scheduled_at, '2026-11-17T08:00:00.000Z');
});

test('tenggat persetujuan 30 menit sebelum slot', () => {
  const r = proposeSchedule([], now);
  assert.equal(new Date(r.scheduled_at) - new Date(r.approval_deadline), 30 * 60 * 1000);
});

test('jeda terbit minimal 6 jam: slot 15:00 terpakai, jadi 21:00 hari itu', () => {
  assert.equal(proposeSchedule(['2026-11-17T08:00:00.000Z'], now).scheduled_at, '2026-11-17T14:00:00.000Z');
});

test('slot 21:00 dan 15:00 terpakai: hari berikutnya 09:00', () => {
  const r = proposeSchedule(['2026-11-17T08:00:00.000Z', '2026-11-17T14:00:00.000Z'], now);
  assert.equal(r.scheduled_at, '2026-11-18T02:00:00.000Z');
});

test('kurang dari 45 menit ke slot berikutnya: slot itu dilewati', () => {
  // 14:30 WIB = 07:30Z; slot 15:00 hanya 30 menit lagi, jadi 21:00 WIB
  assert.equal(proposeSchedule([], new Date('2026-11-17T07:30:00Z')).scheduled_at, '2026-11-17T14:00:00.000Z');
});

test('pasangan terjemahan memakai jadwal aslinya', () => {
  const t = twinSchedule({ scheduled_at: '2026-11-17T08:00:00.000Z' });
  assert.equal(t.scheduled_at, '2026-11-17T08:00:00.000Z');
  assert.equal(twinSchedule({}), null);
});
