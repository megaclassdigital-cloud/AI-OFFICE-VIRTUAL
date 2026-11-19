// plan-store.mjs — penyimpan rencana konten Mega Class (workspace/agent/megaclass/plan.json) + ringkasan. Manager menulis rencana; KODE memvalidasi sebelum disimpan.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MEGACLASS_DIR } from './leads.mjs';
import { DEFAULT_RULES, validatePlan } from './plan-core.mjs';
import { validate } from '../../schemas/validate.mjs';

export const PLAN_FILE = path.join(MEGACLASS_DIR, 'plan.json');

export function readPlan(file = PLAN_FILE) {
  if (!existsSync(file)) return [];
  try { const j = JSON.parse(readFileSync(file, 'utf8')); return Array.isArray(j.items) ? j.items : []; } catch { return []; }
}

/** Validasi lalu simpan seluruh rencana (atomik). Rencana yang melanggar aturan TIDAK disimpan; galat dikembalikan. */
export function savePlan(items, { file = PLAN_FILE, rules = DEFAULT_RULES, now = new Date(), prevalidated = false } = {}) {
  const r = prevalidated ? { ok: true, errors: [], warnings: [] } : validatePlan(items, rules); // prevalidated: mergeDraft sudah memvalidasi draf; butir lama (tayang/disetujui) dibuat sebelum aturan baru
  if (!r.ok) return { saved: false, ...r };
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify({ updatedAt: now.toISOString(), items }, null, 2) + '\n');
  // Windows: rename bisa gagal EPERM/EBUSY bila proses lain (Office View, antivirus) sedang membaca berkas. Coba ulang, lalu tulis langsung.
  // Galat di sini dulu membatalkan tick orkestrator SETELAH tahap dibuat sehingga tahap yang sama dibuat berulang.
  let done = false;
  for (let i = 0; i < 6 && !done; i++) {
    try { renameSync(tmp, file); done = true; } catch (e) { if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * (i + 1)); }
  }
  if (!done) writeFileSync(file, JSON.stringify({ updatedAt: now.toISOString(), items }, null, 2) + '\n');
  return { saved: true, ...r };
}

/** Ringkasan satu baris per minggu: jumlah, komposisi funnel, butir berstatus. */
export function summarizePlan(items) {
  const weeks = {};
  for (const it of items) { const w = (weeks[it.week] ??= { total: 0, tofu: 0, mofu: 0, bofu: 0, status: {} }); w.total++; w[it.funnel]++; const s = it.status ?? 'rencana'; w.status[s] = (w.status[s] ?? 0) + 1; }
  return weeks;
}

/** Ubah status satu butir (atomik, divalidasi). Status diatur KODE; tidak ada tool agent yang memanggil ini. */
export function setPlanStatus(id, status, opts = {}) {
  const items = readPlan(opts.file ?? PLAN_FILE); const it = items.find((x) => x.id === id); if (!it) return false;
  it.status = status;
  // Mengganti status SATU butir tidak boleh diblokir galat butir lain (status 'ditunda' di MC-002 pernah membuat semua status macet): validasi hanya butir ini.
  if (!validate('megaclass-plan', it).ok) return false;
  const file = opts.file ?? PLAN_FILE; mkdirSync(path.dirname(file), { recursive: true });
  const body = JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2) + '\n'; const tmp = `${file}.tmp`;
  writeFileSync(tmp, body);
  try { renameSync(tmp, file); } catch { writeFileSync(file, body); }
  return true;
}
