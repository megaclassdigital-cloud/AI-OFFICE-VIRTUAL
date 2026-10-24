import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packageContentHash } from '../plugins/aao-approval-gate/src/content-hash.js';
import { guardApproved } from '../scripts/approved-guard.mjs';

function setup({ tamper }) {
  const root = mkdtempSync(path.join(tmpdir(), 'guard-'));
  const outputs = path.join(root, 'agent'); const approvalsDir = path.join(root, 'approvals');
  const dir = path.join(outputs, 'runs', 'EDU-9'); mkdirSync(path.join(dir, 'render'), { recursive: true });
  const carousel = { topic: 't', slides: [{ index: 1, heading: 'a' }] }; const design = { slides: [{ index: 1, colorVariant: 'teknologi' }] };
  const hashes = { 'slide-01.png': 'abc' };
  const j = (f, o) => writeFileSync(path.join(dir, f), JSON.stringify(o));
  j('carousel.json', carousel); j('carousel.json.accepted', carousel); j('carousel-design.json.accepted', design);
  j('carousel-design.json', tamper ? { slides: [{ index: 1, colorVariant: 'tegas' }] } : design); j('render/hashes.json', hashes);
  const combined = packageContentHash({ carousel, design }, hashes).combined;
  mkdirSync(path.join(approvalsDir, 'issue-1'), { recursive: true });
  writeFileSync(path.join(approvalsDir, 'issue-1', 'a.json'), JSON.stringify({ decision: 'approved', decided_at: '2026-10-23T15:00:00Z', issue_identifier: 'EDU-9', content_hash: { combined } }));
  return { outputs, approvalsDir, dir };
}

describe('approved-guard', () => {
  it('berkas desain berubah setelah approval => dipulihkan dari .accepted, yang berubah disimpan', () => {
    const s = setup({ tamper: true });
    const r = guardApproved(s);
    expect(r).toEqual([{ content: 'EDU-9', files: ['carousel-design.json'] }]);
    expect(JSON.parse(readFileSync(path.join(s.dir, 'carousel-design.json'), 'utf8')).slides[0].colorVariant).toBe('teknologi');
    expect(existsSync(path.join(s.dir, 'carousel-design.json.setelah-approval'))).toBe(true);
    expect(guardApproved(s)).toEqual([]);
  });
  it('hash sudah cocok => tidak menyentuh apa pun', () => { expect(guardApproved(setup({ tamper: false }))).toEqual([]); });
  it('konten yang sedang dikerjakan dilewati', () => { const s = setup({ tamper: true }); expect(guardApproved({ ...s, skipContents: new Set(['EDU-9']) })).toEqual([]); });
  it('.accepted tidak cocok dengan hash yang disetujui => tidak memulihkan', () => {
    const s = setup({ tamper: true });
    writeFileSync(path.join(s.dir, 'carousel-design.json.accepted'), JSON.stringify({ slides: [{ index: 1, colorVariant: 'lain' }] }));
    expect(guardApproved(s)).toEqual([]);
  });
});

import { restoreStageOutputs } from '../scripts/approved-guard.mjs';
import { mkdtempSync as mk2, writeFileSync as wf2, readFileSync as rf2, existsSync as ex2 } from 'node:fs';
import { tmpdir as td2 } from 'node:os';
import path from 'node:path';
describe('restoreStageOutputs', () => {
  it('desain yang berubah setelah lolos gerbang dipulihkan dari .accepted; yang berubah disimpan', () => {
    const d = mk2(path.join(td2(), 'rso-'));
    wf2(path.join(d, 'carousel-design.json.accepted'), '{"a":1}'); wf2(path.join(d, 'carousel-design.json'), '{"a":2}');
    wf2(path.join(d, 'carousel.json.accepted'), '{"b":1}'); wf2(path.join(d, 'carousel.json'), '{"b":1}');
    expect(restoreStageOutputs(d)).toEqual(['carousel-design.json']);
    expect(rf2(path.join(d, 'carousel-design.json'), 'utf8')).toBe('{"a":1}');
    expect(rf2(path.join(d, 'carousel-design.json.setelah-tahap'), 'utf8')).toBe('{"a":2}');
    expect(ex2(path.join(d, 'carousel.json.setelah-tahap'))).toBe(false);
    expect(restoreStageOutputs(d)).toEqual([]);
  });
  it('salinan .accepted rusak: tidak menimpa', () => {
    const d = mk2(path.join(td2(), 'rso-'));
    wf2(path.join(d, 'carousel.json.accepted'), 'bukan json'); wf2(path.join(d, 'carousel.json'), '{"b":2}');
    expect(restoreStageOutputs(d)).toEqual([]);
  });
});
