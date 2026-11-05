// comments-store.mjs — penyimpanan komentar audiens (append-only JSONL, idempoten per id). KODE MURNI. Skema: schemas/engagement-comment.json.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { assertValid } from '../../schemas/validate.mjs';
import { ENGAGEMENT_DIR } from './store.mjs';

export const COMMENT_FILE = path.join(ENGAGEMENT_DIR, 'comments.jsonl');

export function readComments(file = COMMENT_FILE) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* baris rusak: lewati */ }
  }
  return out;
}

/** Tulis baris yang id-nya belum ada. Mengembalikan { written:[baris], skipped:n }. Melempar SchemaError bila ada baris tidak valid (tidak ada yang ditulis). */
export function appendComments(rows, { file = COMMENT_FILE } = {}) {
  for (const r of rows) assertValid('engagement-comment', r);
  const seen = new Set(readComments(file).map((r) => r.id));
  const fresh = [];
  for (const r of rows) if (!seen.has(r.id)) { seen.add(r.id); fresh.push(r); }
  if (fresh.length) { mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, fresh.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8'); }
  return { written: fresh, skipped: rows.length - fresh.length };
}
