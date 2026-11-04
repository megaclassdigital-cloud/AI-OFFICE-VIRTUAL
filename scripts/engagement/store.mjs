// store.mjs — penyimpanan snapshot engagement (ADR-0006, E5.1). KODE MURNI: tanpa LLM, tanpa jaringan.
// Satu baris JSON per snapshot di workspace/agent/engagement/snapshots.jsonl (append-only). Skema: schemas/engagement-snapshot.json.
// Idempoten per kunci (content, platform, window): snapshot "ok" yang sudah ada tidak ditimpa atau digandakan; "perlu_manual" boleh digantikan "ok" kemudian.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertValid } from '../../schemas/validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ENGAGEMENT_DIR = path.join(ROOT, 'workspace', 'agent', 'engagement');
export const SNAPSHOT_FILE = path.join(ENGAGEMENT_DIR, 'snapshots.jsonl');

export const snapshotKey = (s) => `${s.content}|${s.platform}|${s.window}`;

/** Semua snapshot di berkas (urutan tulis). Berkas tidak ada = []; baris rusak dilewati. */
export function readSnapshots(file = SNAPSHOT_FILE) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* baris rusak: lewati */ }
  }
  return out;
}

/** Map kunci -> snapshot terbaik: "ok" menang atas "perlu_manual"; di antara yang setara, yang terakhir ditulis. */
export function latestSnapshots(list) {
  const best = new Map();
  for (const s of list) {
    const k = snapshotKey(s);
    const cur = best.get(k);
    if (!cur || cur.status !== 'ok' || s.status === 'ok') best.set(k, s);
  }
  return best;
}

/**
 * Tulis snapshot bila valid dan belum ada untuk kuncinya. Mengembalikan { written, reason? }.
 * Melempar SchemaError bila melanggar skema (angka tidak boleh ditebak: status ok mewajibkan views/likes/comments bilangan bulat).
 */
export function appendSnapshot(snapshot, { file = SNAPSHOT_FILE } = {}) {
  assertValid('engagement-snapshot', snapshot);
  const existing = readSnapshots(file).filter((s) => snapshotKey(s) === snapshotKey(snapshot));
  if (existing.some((s) => s.status === 'ok')) return { written: false, reason: 'snapshot ok sudah ada untuk kunci ini' };
  if (snapshot.status === 'perlu_manual' && existing.length) return { written: false, reason: 'catatan perlu_manual sudah ada untuk kunci ini' };
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(snapshot) + '\n', 'utf8');
  return { written: true };
}
