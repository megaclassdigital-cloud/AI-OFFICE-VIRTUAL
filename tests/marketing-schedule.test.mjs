import { test } from 'vitest';
import assert from 'node:assert/strict';
import { proposeSchedule, twinSchedule } from '../scripts/marketing/schedule.mjs';

// Slot WIB: 08 (01Z), 11 (04Z), 14 (07Z), 17 (10Z), 20 (13Z); jeda minimal 3 jam. Owner 27 Nov 2026: 4 topik per hari.
const now = new Date('2026-11-17T03:00:00Z'); // Selasa 10:00 WIB

test('hari yang sama: 10:00 WIB mendapat slot 11:00 WIB hari itu', () => {
  assert.equal(proposeSchedule([], now).scheduled_at, '2026-11-17T04:00:00.000Z');
});

test('tenggat persetujuan 30 menit sebelum slot', () => {
  const r = proposeSchedule([], now);
  assert.equal(new Date(r.scheduled_at) - new Date(r.approval_deadline), 30 * 60 * 1000);
});

test('jeda terbit minimal 3 jam: slot 11:00 terpakai, jadi 14:00 hari itu', () => {
  assert.equal(proposeSchedule(['2026-11-17T04:00:00.000Z'], now).scheduled_at, '2026-11-17T07:00:00.000Z');
});

test('semua slot sisa hari terpakai: hari berikutnya 08:00', () => {
  const taken = ['04', '07', '10', '13'].map((h) => `2026-11-17T${h}:00:00.000Z`);
  assert.equal(proposeSchedule(taken, now).scheduled_at, '2026-11-18T01:00:00.000Z');
});

test('kurang dari 45 menit ke slot berikutnya: slot itu dilewati', () => {
  // 13:30 WIB = 06:30Z; slot 14:00 hanya 30 menit lagi, jadi 17:00 WIB
  assert.equal(proposeSchedule([], new Date('2026-11-17T06:30:00Z')).scheduled_at, '2026-11-17T10:00:00.000Z');
});

test('pasangan terjemahan memakai jadwal aslinya', () => {
  const t = twinSchedule({ scheduled_at: '2026-11-17T08:00:00.000Z' });
  assert.equal(t.scheduled_at, '2026-11-17T08:00:00.000Z');
  assert.equal(twinSchedule({}), null);
});
