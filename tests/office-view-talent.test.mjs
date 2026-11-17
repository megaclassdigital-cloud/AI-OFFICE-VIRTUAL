// Studio Talent di Office View (13 Nov 2026): Rafi dan Nadia sebagai karakter, syuting = video bertalent sedang dirender kode.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createWorld, applyEvent, stepWorld, roomAt, addOwner, describeEvent, thoughtOf, talentEvents } from '../apps/office-view/public/world.js';
import { repoRoot } from './helpers.mjs';

const layout = JSON.parse(readFileSync(path.join(repoRoot, 'divisions/edukasiai/office/layout.json'), 'utf8'));
const S = layout.studio;
const mkWorld = () => { const w = createWorld(layout); addOwner(w); return w; };
const run = (w, secs, dt = 0.05) => { for (let t = 0; t < secs; t += dt) stepWorld(w, dt); };
const until = (w, pred, max = 30, dt = 0.05) => { for (let t = 0; t < max; t += dt) { stepWorld(w, dt); if (pred()) return true; } return false; };
const mega = (jobs, items, stateAtMs = 1_000_000) => ({ plan: { items }, pipeline: { jobs, stateAtMs } });
const it1 = { id: 'MC-010', format: 'video-faceless', talent: 'cowok' };
const it2 = { id: 'MC-011', format: 'video-faceless', talent: 'cewek' };
const of = (evs, t) => evs.find((e) => e.talent === t);
const at = (c, p) => Math.hypot(c.x - p.x, c.y - p.y) < 1 && !c.moving;
const seatAll = (w) => { for (const e of talentEvents(null, 1)) applyEvent(w, e, { instant: true }); };

describe('studio talent: denah', () => {
  it('mark, prep, kursi tunggu, kamera, lampu ada di dalam ruang studio; studio punya TV MONITOR', () => {
    for (const p of [S.mark, S.prep, S.camera, ...Object.values(S.wait), ...S.lights]) expect(roomAt(layout, p)?.id).toBe('studio');
    const r = layout.rooms.find((x) => x.id === 'studio');
    expect(layout.tvs.some((t) => t.text === 'MONITOR' && t.x >= r.x && t.x + t.w <= r.x + r.w && t.y >= r.y && t.y + t.h <= r.y + r.h)).toBe(true);
    expect(r.x + r.w).toBeLessThanOrEqual(layout.canvas.width); expect(r.y + r.h).toBeLessThanOrEqual(layout.canvas.height);
  });
  it('studio tidak menimpa ruang lain dan tidak memotong koridor', () => {
    const r = layout.rooms.find((x) => x.id === 'studio');
    for (const o of layout.rooms.filter((x) => x.id !== 'studio')) expect(r.x >= o.x + o.w || o.x >= r.x + r.w || r.y >= o.y + o.h || o.y >= r.y + r.h, o.id).toBe(true);
    expect(r.y).toBeGreaterThan(layout.corridorY + 36);
    expect(roomAt(layout, r.door) === null || roomAt(layout, r.door).id === 'studio').toBe(true);
  });
  it('dinding dan kamera tidak menutupi tanda lantai', () => {
    expect(S.wall.y + S.wall.h).toBeLessThanOrEqual(S.mark.y - 40);
    expect(S.camera.y).toBeGreaterThan(S.mark.y + 60);
  });
});

describe('studio talent: keadaan dari pipeline (murni)', () => {
  it('tanpa job: kedua talent istirahat', () => {
    expect(talentEvents(mega([], [it1, it2]), 1_000_100).map((e) => [e.talent, e.phase, e.name])).toEqual([['cowok', 'idle', 'Rafi'], ['cewek', 'idle', 'Nadia']]);
  });
  it('job dirender = syuting hanya untuk talent butir itu; Scriptwriter/Video Editor = bersiap; QA bukan urusan talent', () => {
    const r = talentEvents(mega([{ id: 'MC-010', phase: 'rendering' }, { id: 'MC-011', phase: 'running', stage: 'video-editor' }], [it1, it2]), 1_000_100);
    expect(of(r, 'cowok').phase).toBe('shoot'); expect(of(r, 'cowok').issue.identifier).toBe('MC-010'); expect(of(r, 'cewek').phase).toBe('prep');
    expect(of(talentEvents(mega([{ id: 'MC-011', phase: 'running', stage: 'qa' }], [it2]), 1_000_100), 'cewek').phase).toBe('idle');
  });
  it('syuting menang atas bersiap; butir tanpa talent atau bukan video diabaikan', () => {
    const items = [it1, { id: 'MC-012', format: 'video-faceless' }, { id: 'MC-013', format: 'carousel', talent: 'cowok' }];
    const r = talentEvents(mega([{ id: 'MC-010', phase: 'running', stage: 'scriptwriter' }, { id: 'MC-012', phase: 'rendering' }, { id: 'MC-013', phase: 'rendering' }], items), 1_000_100);
    expect(of(r, 'cowok').phase).toBe('prep'); expect(of(r, 'cewek').phase).toBe('idle');
    expect(of(talentEvents(mega([{ id: 'MC-010', phase: 'rendering' }, { id: 'MC-010', phase: 'running', stage: 'scriptwriter' }], [it1]), 1_000_100), 'cowok').phase).toBe('shoot');
  });
  it('job rendering yang macet >40 menit bukan syuting abadi; tanpa penanda waktu percaya data', () => {
    const j = [{ id: 'MC-010', phase: 'rendering' }];
    expect(of(talentEvents(mega(j, [it1], 1_000_000), 1_000_000 + 41 * 60_000), 'cowok').phase).toBe('idle');
    expect(of(talentEvents(mega(j, [it1], 1_000_000), 1_000_000 + 10 * 60_000), 'cowok').phase).toBe('shoot');
    expect(of(talentEvents({ plan: { items: [it1] }, pipeline: { jobs: j } }, 5), 'cowok').phase).toBe('shoot');
  });
  it('data kosong atau rusak tidak melempar galat', () => {
    for (const v of [null, undefined, {}, { plan: {}, pipeline: {} }, { plan: { items: 'x' }, pipeline: { jobs: null } }]) {
      let e; expect(() => { e = talentEvents(v, 1); }).not.toThrow(); expect(e).toHaveLength(2);
    }
  });
});

describe('studio talent: gerak di dunia', () => {
  it('muncul instan di kursi tunggu studio, bukan Lounge atau meja', () => {
    const w = mkWorld(); seatAll(w);
    for (const t of ['cowok', 'cewek']) { const c = w.chars.get('talent-' + t); expect(roomAt(layout, c)?.id).toBe('studio'); expect(c.deskKey).toBeNull(); expect([c.x, c.y]).toEqual([S.wait[t].x, S.wait[t].y]); }
  });
  it('syuting: berjalan ke tanda lewat pintu studio, menghadap kamera; selesai: kembali ke kursi; Nadia tidak ikut', () => {
    const w = mkWorld(); seatAll(w);
    for (const e of talentEvents(mega([{ id: 'MC-010', phase: 'rendering' }], [it1]), 1_000_100)) applyEvent(w, e);
    const c = w.chars.get('talent-cowok');
    expect(c.state).toBe('working'); expect(c.bubble?.emoji).toBe('🎬');
    expect(until(w, () => at(c, S.mark), 25)).toBe(true);
    run(w, 0.5); expect(c.facing).toBe('down'); expect(thoughtOf(c, w.t)).toMatch(/MC-010/);
    const n = w.chars.get('talent-cewek'); expect(n.phase).toBe('idle'); expect(at(n, S.wait.cewek)).toBe(true);
    for (const e of talentEvents(mega([{ id: 'MC-010', phase: 'awaiting_owner' }], [it1]), 1_000_200)) applyEvent(w, e);
    expect(c.bubble?.emoji).toBe('☕');
    expect(until(w, () => at(c, S.wait.cowok), 25)).toBe(true);
    expect(c.state).toBe('idle');
  });
  it('bersiap: ke titik naskah di studio', () => {
    const w = mkWorld(); seatAll(w);
    for (const e of talentEvents(mega([{ id: 'MC-011', phase: 'running', stage: 'scriptwriter' }], [it2]), 1_000_100)) applyEvent(w, e);
    const c = w.chars.get('talent-cewek'); expect(until(w, () => at(c, S.prep), 25)).toBe(true);
  });
  it('selama berjalan, jalur tetap di studio atau di koridor/pintu, tidak mampir ke ruang lain', () => {
    const w = mkWorld(); seatAll(w);
    for (const e of talentEvents(mega([{ id: 'MC-010', phase: 'rendering' }], [it1]), 1_000_100)) applyEvent(w, e);
    const c = w.chars.get('talent-cowok'); const seen = new Set();
    for (let t = 0; t < 25; t += 0.05) { stepWorld(w, 0.05); seen.add(roomAt(layout, c)?.id ?? 'koridor'); }
    expect([...seen].every((r) => r === 'studio' || r === 'koridor')).toBe(true);
  });
  it('talent tidak pernah menjadi penghuni Lounge walau idle lama', () => {
    const w = mkWorld(); seatAll(w); run(w, 90);
    for (const c of w.chars.values()) if (c.talent) expect(roomAt(layout, c)?.id).toBe('studio');
  });
  it('event identik berulang tidak membuat talent berjalan atau berbicara ulang', () => {
    const w = mkWorld(); const e0 = talentEvents(null, 1); for (const e of e0) applyEvent(w, e, { instant: true });
    const c = w.chars.get('talent-cewek'); applyEvent(w, e0[1]); run(w, 1);
    expect([c.x, c.y]).toEqual([S.wait.cewek.x, S.wait.cewek.y]); expect(c.bubble).toBeNull();
  });
  it('reset dunia menghapus talent dan event instan memunculkannya lagi di tempat yang benar', () => {
    const w = mkWorld(); seatAll(w); applyEvent(w, { type: 'reset' });
    expect(w.chars.has('talent-cowok')).toBe(false);
    for (const e of talentEvents(mega([{ id: 'MC-010', phase: 'rendering' }], [it1]), 1_000_100)) applyEvent(w, e, { instant: true });
    expect([w.chars.get('talent-cowok').x, w.chars.get('talent-cowok').y]).toEqual([S.mark.x, S.mark.y]);
  });
  it('log berbahasa Indonesia untuk syuting, bersiap, dan selesai', () => {
    const w = mkWorld(); seatAll(w);
    const s = of(talentEvents(mega([{ id: 'MC-011', phase: 'rendering' }], [it2]), 1_000_100), 'cewek');
    expect(describeEvent(w, s, '10:00')).toMatch(/Nadia syuting MC-011/);
    expect(describeEvent(w, { ...s, phase: 'prep' }, '10:00')).toMatch(/bersiap/);
    expect(describeEvent(w, { ...s, phase: 'idle' }, '10:00')).toMatch(/selesai syuting/);
  });
  it('talent tidak dikenal diabaikan', () => {
    const w = mkWorld(); applyEvent(w, { type: 'talent.state', agentId: 'x', name: 'X', talent: 'robot', phase: 'shoot' });
    expect(w.chars.has('x')).toBe(false);
  });
});
