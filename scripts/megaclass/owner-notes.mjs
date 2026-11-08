// owner-notes.mjs — arahan bebas owner untuk Manager Mega Class (append-only JSONL). Dibaca saat perencanaan; tidak pernah mengubah status/approval.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MEGACLASS_DIR } from './leads.mjs';

export const NOTES_FILE = path.join(MEGACLASS_DIR, 'owner-notes.jsonl');
export function readOwnerNotes(file = NOTES_FILE, limit = 8) {
  if (!existsSync(file)) return [];
  const out = []; for (const l of readFileSync(file, 'utf8').split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* lewati */ } }
  return out.slice(-limit);
}
export const addOwnerNote = (text, { file = NOTES_FILE, now = new Date() } = {}) => { mkdirSync(path.dirname(file), { recursive: true }); const r = { at: now.toISOString(), text: String(text).slice(0, 1000) }; appendFileSync(file, JSON.stringify(r) + '\n', 'utf8'); return r; };
export const notesContext = (notes) => (notes.length ? 'Arahan owner terbaru (pertimbangkan; tidak mengubah aturan kode):\n' + notes.map((n) => `- ${String(n.at).slice(0, 10)}: ${n.text}`).join('\n') : '');
