import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appendSnapshot, readSnapshots, latestSnapshots, snapshotKey } from '../scripts/engagement/store.mjs';

const snap = (over = {}) => ({
  content: 'EDU-281', platform: 'tiktok', window: '24h', postedAt: '2026-11-04T07:52:07.000Z', capturedAt: '2026-11-05T07:55:00.000Z',
  source: 'tiktok-studio', status: 'ok', metrics: { views: 1200, likes: 34, comments: 2, shares: 1, saves: 5 }, ...over,
});

let file;
beforeEach(() => { file = path.join(mkdtempSync(path.join(tmpdir(), 'eng-')), 'snapshots.jsonl'); });

describe('penyimpanan snapshot engagement', () => {
  it('menulis satu baris JSON per snapshot dan membacanya kembali', () => {
    const r = appendSnapshot(snap(), { file });
    expect(r.written).toBe(true);
    expect(readSnapshots(file)).toEqual([snap()]);
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('idempoten: snapshot ok untuk kunci yang sama (content, platform, window) tidak menggandakan baris', () => {
    appendSnapshot(snap(), { file });
    const again = appendSnapshot(snap({ capturedAt: '2026-11-05T09:00:00.000Z', metrics: { views: 9999, likes: 1, comments: 1, shares: 1, saves: 1 } }), { file });
    expect(again).toMatchObject({ written: false, reason: expect.stringContaining('sudah ada') });
    expect(readSnapshots(file)).toHaveLength(1);
    expect(readSnapshots(file)[0].metrics.views).toBe(1200);
  });

  it('perlu_manual boleh diganti oleh ok yang datang kemudian; latestSnapshots memilih yang ok', () => {
    appendSnapshot(snap({ status: 'perlu_manual', metrics: { views: null, likes: null, comments: null, shares: null, saves: null } }), { file });
    expect(appendSnapshot(snap(), { file }).written).toBe(true);
    const all = readSnapshots(file);
    expect(all).toHaveLength(2);
    const latest = latestSnapshots(all);
    expect(latest.size).toBe(1);
    expect(latest.get(snapshotKey(snap())).status).toBe('ok');
  });

  it('perlu_manual kedua untuk kunci yang sama tidak menambah baris', () => {
    const pm = snap({ status: 'perlu_manual', metrics: { views: null, likes: null, comments: null, shares: null, saves: null } });
    appendSnapshot(pm, { file });
    expect(appendSnapshot(pm, { file }).written).toBe(false);
    expect(readSnapshots(file)).toHaveLength(1);
  });

  it('menolak snapshot yang melanggar skema (angka tidak boleh ditebak saat status ok)', () => {
    const bad = snap({ metrics: { views: null, likes: 1, comments: 1, shares: 1, saves: 1 } });
    expect(() => appendSnapshot(bad, { file })).toThrow(/views/);
    expect(existsSync(file)).toBe(false);
  });

  it('jendela dan platform berbeda adalah kunci berbeda', () => {
    appendSnapshot(snap(), { file });
    expect(appendSnapshot(snap({ window: '72h' }), { file }).written).toBe(true);
    expect(appendSnapshot(snap({ platform: 'instagram', source: 'ig-web' }), { file }).written).toBe(true);
    expect(readSnapshots(file)).toHaveLength(3);
  });

  it('membaca berkas yang tidak ada = daftar kosong; baris rusak dilewati, bukan melempar', () => {
    expect(readSnapshots(file)).toEqual([]);
    writeFileSync(file, JSON.stringify(snap()) + '\n{bukan json\n');
    expect(readSnapshots(file)).toHaveLength(1);
  });
});
