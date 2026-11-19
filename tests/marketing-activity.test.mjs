import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setActivity, clearActivity, withActivity, readActivity, marketingOverlayFor, ACTIVITY_MAX_MS } from '../scripts/marketing/activity.mjs';

describe('activity (pekerjaan kode tampil di meja agen Office View)', () => {
  it('set, baca overlay, bersihkan', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'act-')); const t = 1_000_000;
    setActivity(root, 'Leads Analyst', 'Membaca Google Search Console', t);
    expect(marketingOverlayFor('Leads Analyst', readActivity(root), t + 1000)).toMatchObject({ identifier: 'KODE', title: 'Membaca Google Search Console' });
    expect(marketingOverlayFor('Marketing Manager', readActivity(root), t + 1000)).toBeNull();
    expect(marketingOverlayFor('Leads Analyst', readActivity(root), t + ACTIVITY_MAX_MS + 1)).toBeNull(); // sisa proses mati tidak tampil
    clearActivity(root, 'Leads Analyst'); expect(readActivity(root)).toEqual({});
  });
  it('withActivity membersihkan walau galat, dan mengembalikan hasil', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'act-'));
    expect(withActivity(root, 'Konsolidator Prospek', 'x', () => { expect(Object.keys(readActivity(root))).toEqual(['Konsolidator Prospek']); return 7; })).toBe(7);
    expect(() => withActivity(root, 'Konsolidator Prospek', 'x', () => { throw new Error('boom'); })).toThrow('boom'); expect(readActivity(root)).toEqual({});
  });
});
