// capacity.mjs — pembaca I/O tipis untuk capacity-core: rantai model divisi (divisions/<slug>/agent-models.json) + state failover
// (workspace/failover-state[-<slug>].json) -> tingkat kapasitas. Tidak pernah melempar galat: bila berkas hilang/rusak, kapasitas dianggap normal
// (gerbang tidak boleh menghentikan produksi hanya karena berkas pemantau tidak terbaca).
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capacityLevel } from './capacity-core.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJ = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** @param {string} division slug (edukasiai | megaclassdigital) @param {{nowMs?:number, needed?:string[], root?:string}} o */
export function loadCapacity(division, { nowMs = Date.now(), needed = null, root = ROOT } = {}) {
  try {
    const cfg = readJ(path.join(root, 'divisions', division, 'agent-models.json'));
    if (!cfg?.agents) return { ...capacityLevel({ agents: {}, nowMs }), reason: 'rantai model tidak terbaca (dianggap normal)' };
    const stFile = path.join(root, 'workspace', division === 'edukasiai' ? 'failover-state.json' : `failover-state-${division}.json`);
    const st = (existsSync(stFile) ? readJ(stFile) : null) ?? {};
    const agents = {}; for (const [name, chain] of Object.entries(cfg.agents)) agents[name] = { chain, blocked: st[name]?.blocked ?? {} };
    return capacityLevel({ agents, needed, nowMs });
  } catch (e) {
    return { ...capacityLevel({ agents: {}, nowMs }), reason: 'kapasitas tak terbaca: ' + String(e?.message ?? e).slice(0, 80) };
  }
}
