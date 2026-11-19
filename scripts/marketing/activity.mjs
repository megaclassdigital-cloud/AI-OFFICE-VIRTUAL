// activity.mjs — pekerjaan Marketing yang dijalankan KODE (GSC, Maps, pengirim email, sinkron admin) dicatat di workspace/marketing/activity.json
// supaya Office View menampilkan agen yang bersangkutan sedang bekerja di mejanya (agen idle di Hub karena tidak ada run LLM). Murni catatan, tanpa LLM.
import fs from 'node:fs';
import path from 'node:path';

export const ACTIVITY_MAX_MS = 15 * 60_000; // entri yang lebih tua dianggap sisa proses mati (tidak ditampilkan)
const FILE = (root) => path.join(root, 'workspace/marketing/activity.json');
const read = (root) => { try { return JSON.parse(fs.readFileSync(FILE(root), 'utf8')); } catch { return {}; } };
const write = (root, o) => { const f = FILE(root); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); };

export function setActivity(root, agent, title, nowMs = Date.now()) { const o = read(root); o[agent] = { title, startedMs: nowMs }; write(root, o); }
export function clearActivity(root, agent) { const o = read(root); if (agent in o) { delete o[agent]; write(root, o); } }
/** Menjalankan fn sambil mencatat aktivitas; selalu dibersihkan walau fn melempar galat. */
export function withActivity(root, agent, title, fn) { try { setActivity(root, agent, title); return fn(); } finally { try { clearActivity(root, agent); } catch { /* catatan opsional */ } } }

/** Murni: overlay Office View untuk satu agen Marketing dari isi activity.json. */
export function marketingOverlayFor(agentName, activity, nowMs = Date.now()) {
  const a = activity?.[agentName]; if (!a) return null;
  const age = nowMs - (a.startedMs ?? 0); if (!(age >= 0 && age < ACTIVITY_MAX_MS)) return null;
  return { id: `code:${agentName}`, identifier: 'KODE', title: a.title };
}
export const readActivity = read;
