// turn.mjs — pembaca/penulis I/O tipis untuk turn-core: apakah divisi lain sedang memproduksi + penanda giliran bersama (workspace/division-turn.json).
// Tidak pernah melempar galat: bila berkas tak terbaca, giliran diizinkan (pemantau rusak tidak boleh menghentikan produksi).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideTurn } from './turn-core.mjs';
import { gate } from './ram-governor-core.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJ = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const SHARED = (root) => path.join(root, 'workspace', 'division-turn.json');

/** Mega sibuk bila ada job queued/running/rendering; EdukasiAI sibuk bila ada job aktif atau pengikut/antrean yang TIDAK sedang menunggu owner. */
export function divisionBusy({ root = ROOT, megaDir = process.env.AAO_MEGACLASS_DIR ?? path.join(root, 'workspace', 'agent', 'megaclass') } = {}) {
  const mega = readJ(path.join(megaDir, 'pipeline-state.json'), { jobs: [] });
  const edu = readJ(path.join(root, 'workspace', 'orchestrator-state.json'), {});
  return {
    mega: (mega?.jobs ?? []).some((j) => ['queued', 'running', 'rendering'].includes(j.phase)) || mega?.research?.phase === 'running' || mega?.planning?.phase === 'running', // riset/perencanaan Mega juga memakai agen (RAM)
    edukasiai: !!edu?.job || (edu?.followers ?? []).length > 0 || (edu?.pending ?? []).some((p) => !p.hold),
  };
}

export function checkTurn(me, { root = ROOT, nowMs = Date.now(), megaDir } = {}) {
  // Pengatur RAM berprioritas (marketing > mega > edukasiai) menggantikan giliran bergantian selama prosesnya hidup (berkas segar).
  try { const g = gate(readJ(path.join(root, 'workspace', 'ram-governor.json'), null), me, nowMs); if (g.known) return g.allow ? { allow: true, code: 'ram-lega' } : { allow: false, code: g.code, reason: g.reason }; } catch { /* kembali ke aturan lama */ }
  try { return decideTurn({ me, busy: divisionBusy({ root, megaDir }), shared: readJ(SHARED(root), {}) ?? {}, nowMs, freeMemMB: os.freemem() / 1048576, concurrentMinFreeMB: Number(process.env.AAO_CONCURRENT_MIN_FREE_MB) || undefined }); } catch { return { allow: true }; }
}
function update(root, fn) {
  try {
    const f = SHARED(root); mkdirSync(path.dirname(f), { recursive: true });
    const cur = readJ(f, {}) ?? {}; const next = fn({ lastStart: {}, waiting: {}, ...cur });
    const tmp = f + '.tmp'; writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n'); try { renameSync(tmp, f); } catch { writeFileSync(f, JSON.stringify(next, null, 2) + '\n'); }
  } catch { /* penanda giliran hanya bantu keadilan; gagal tulis tidak boleh mengganggu */ }
}
export const noteStart = (me, { root = ROOT, nowMs = Date.now() } = {}) => update(root, (s) => ({ ...s, lastStart: { ...s.lastStart, [me]: nowMs }, waiting: { ...s.waiting, [me]: null } }));
export const markWaiting = (me, { root = ROOT, nowMs = Date.now() } = {}) => update(root, (s) => ({ ...s, waiting: { ...s.waiting, [me]: nowMs } }));
export const turnFileExists = (root = ROOT) => existsSync(SHARED(root));
