import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ownerBacksound, OWNER_BACKSOUND_VOL } from '../scripts/megaclass/audio-mix.mjs';

const dirWith = (...names) => { const d = mkdtempSync(path.join(tmpdir(), 'owner-bs-')); for (const n of names) writeFileSync(path.join(d, n), 'x'); return d; };
const yes = () => true;

describe('backsound unggahan owner', () => {
  it('volume bawaan 15% (di dalam 10-20%)', () => { expect(OWNER_BACKSOUND_VOL).toBeGreaterThanOrEqual(0.1); expect(OWNER_BACKSOUND_VOL).toBeLessThanOrEqual(0.2); });
  it('berkas khusus ID didahulukan atas umum; umum dipakai bila tak ada yang khusus', () => {
    const d = dirWith('umum.mp3', 'MC-011.mp4', 'catatan.txt');
    expect(ownerBacksound('MC-011', d, yes).title).toBe('MC-011.mp4');
    expect(ownerBacksound('MC-099', d, yes).title).toBe('umum.mp3');
  });
  it('tanpa berkas cocok, atau folder tidak ada, hasilnya null', () => {
    expect(ownerBacksound('MC-011', dirWith('lain.mp3'), yes)).toBeNull();
    expect(ownerBacksound('MC-011', path.join(tmpdir(), 'tidak-ada-xyz'), yes)).toBeNull();
  });
  it('berkas tanpa jalur audio dilewati (ffprobe nyata)', () => {
    const d = mkdtempSync(path.join(tmpdir(), 'owner-bs-real-'));
    const ff = (args) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
    const silentVideo = path.join(d, 'MC-001.mp4'); const tone = path.join(d, 'umum.wav');
    if (ff(['-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1', silentVideo]).status !== 0) return; // ffmpeg tak tersedia di mesin ini
    ff(['-f', 'lavfi', '-i', 'sine=frequency=440:d=1', tone]);
    expect(ownerBacksound('MC-001', d)?.title).toBe('umum.wav'); // MC-001.mp4 tanpa audio dilewati, jatuh ke umum
  });
});

import { readFileSync } from 'node:fs';
describe('pengajuan ke owner', () => {
  it('satu pesan per video, tidak diulang, dan tidak dikirim bila berkas sudah ada', async () => {
    const { askOwnerBacksound } = await import('../scripts/megaclass/orchestrator.mjs');
    const d = mkdtempSync(path.join(tmpdir(), 'ask-')); const o = { chatDir: path.join(d, 'chat'), markFile: path.join(d, 'asked.json') };
    expect(askOwnerBacksound('MC-050', { ...o, has: () => null })).toBe(true);
    expect(askOwnerBacksound('MC-050', { ...o, has: () => null })).toBe(false);
    expect(askOwnerBacksound('MC-051', { ...o, has: () => ({ file: 'x' }) })).toBe(false);
    const msgs = readFileSync(path.join(o.chatDir, 'manager-outbox.jsonl'), 'utf8').trim().split(String.fromCharCode(10));
    expect(msgs).toHaveLength(1); expect(JSON.parse(msgs[0]).text).toMatch(/MC-050\.mp3/);
  });
});

import { dedupeSumber } from '../scripts/megaclass/plan-core.mjs';
describe('riwayat sumber: tidak boleh sama dengan konten sebelumnya/diblokir/dihapus', () => {
  const mk = (id, judul, url) => ({ id, sumber: [{ judul, url }] }); // bukan 'it': menimpa it() milik vitest sehingga tes tidak terdaftar
  it('membuang butir baru yang memakai sumber dari riwayat, tetapi tidak membuang butir dirinya sendiri', () => {
    const used = { 'ukraine fbi arrest ransomware gang members': 'MC-013', 'https example com berita satu': 'MC-099' };
    const r = dedupeSumber([mk('MC-013', 'Ukraine, FBI arrest ransomware gang members', ''), mk('MC-030', 'Ukraine FBI arrest ransomware gang members', ''), mk('MC-031', 'Berita lain yang benar baru', 'https://example.com/lain')], used);
    expect(r.dropped).toEqual(['MC-030']); expect(r.items.map((x) => x.id)).toEqual(['MC-013', 'MC-031']);
  });
});

import { dedupeAngle } from '../scripts/megaclass/plan-core.mjs';
describe('sudut tidak berulang', () => {
  it('membuang butir baru bersudut sama dengan 6 butir terakhir, termasuk yang sudah dihapus', () => {
    const hist = [{ id: 'MC-014', angle: 'tantangan-digital' }, { id: 'MC-015', angle: 'proses-pembuatan' }];
    const r = dedupeAngle([{ id: 'MC-015', angle: 'proses-pembuatan' }, { id: 'MC-030', angle: 'tantangan-digital' }, { id: 'MC-031', angle: 'biaya-nyata' }, { id: 'MC-032', angle: 'biaya-nyata' }], hist);
    expect(r.dropped).toEqual(['MC-030', 'MC-032']); expect(r.items.map((x) => x.id)).toEqual(['MC-015', 'MC-031']);
  });
});
