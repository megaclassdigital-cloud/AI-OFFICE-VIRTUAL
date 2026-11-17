import { test } from 'vitest';
import assert from 'node:assert/strict';
import { decideTurn, CONCURRENT_MIN_FREE_MB } from '../scripts/turn-core.mjs';

const busyOther = { edukasiai: false, mega: true };
const now = 1_000_000;

test('RAM tipis: bergantian, divisi lain sibuk menahan', () => {
  const r = decideTurn({ me: 'edukasiai', busy: busyOther, nowMs: now, freeMemMB: 500 });
  assert.equal(r.allow, false);
  assert.equal(r.code, 'giliran');
});

test('RAM cukup: kedua divisi berjalan paralel', () => {
  const r = decideTurn({ me: 'edukasiai', busy: busyOther, nowMs: now, freeMemMB: CONCURRENT_MIN_FREE_MB + 1 });
  assert.equal(r.allow, true);
  assert.equal(r.code, 'paralel');
});

test('RAM tidak diketahui: tetap bergantian (aman)', () => {
  assert.equal(decideTurn({ me: 'mega', busy: { edukasiai: true, mega: false }, nowMs: now }).allow, false);
});

test('batas paralel bisa diatur', () => {
  assert.equal(decideTurn({ me: 'mega', busy: { edukasiai: true, mega: false }, nowMs: now, freeMemMB: 900, concurrentMinFreeMB: 800 }).allow, true);
});

test('tidak ada yang sibuk: boleh', () => {
  assert.equal(decideTurn({ me: 'mega', busy: { edukasiai: false, mega: false }, nowMs: now, freeMemMB: 100 }).allow, true);
});
