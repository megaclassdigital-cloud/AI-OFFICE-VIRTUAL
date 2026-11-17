import { test } from 'vitest';
import assert from 'node:assert/strict';
import { proposeSchedule } from '../scripts/marketing/schedule.mjs';

// 17 Nov 2026 = Selasa. 09:00 WIB = 02:00Z.
const now = new Date('2026-11-17T03:00:00Z'); // Selasa 10:00 WIB

test('slot pertama minimal 24 jam ke depan: Selasa ini lewat, jadi Kamis 09:00 WIB', () => {
  const r = proposeSchedule([], now);
  assert.equal(r.scheduled_at, '2026-11-19T02:00:00.000Z'); // Kamis
});

test('tenggat persetujuan 12 jam sebelum slot', () => {
  const r = proposeSchedule([], now);
  assert.equal(new Date(r.scheduled_at) - new Date(r.approval_deadline), 12 * 3600 * 1000);
});

test('slot yang sudah dipakai dilewati: Kamis terpakai, jadi Sabtu', () => {
  const r = proposeSchedule(['2026-11-19T02:00:00.000Z'], now);
  assert.equal(r.scheduled_at, '2026-11-21T02:00:00.000Z'); // Sabtu
});

test('Rabu malam: Kamis pagi kurang dari 24 jam, jadi Sabtu', () => {
  const r = proposeSchedule([], new Date('2026-11-18T16:00:00Z')); // Kamis 23:00 WIB? bukan: Rabu 23:00 WIB
  assert.equal(r.scheduled_at, '2026-11-21T02:00:00.000Z');
});
