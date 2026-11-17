// Memutus ketergantungan pada ~/.paperclip: menyalin bundel instruksi tiap agen ke repo (divisions/_instructions/<agentId>/) dan mengarahkan adapterConfig Hub ke sana.
// Idempoten. Pakai: node scripts/hub/detach-instructions.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
const API = process.env.PAPERCLIP_API || 'http://127.0.0.1:3177/api';
const ROOT = path.resolve(import.meta.dirname, '../..');
const DRY = process.argv.includes('--dry');
const j = async (p, init) => { const r = await fetch(API + p, { ...init, headers: { 'content-type': 'application/json' }, body: init?.body ? Buffer.from(JSON.stringify(init.body)) : undefined }); if (!r.ok) throw new Error(`HTTP ${r.status} ${p}`); return r.json(); };
for (const c of await j('/companies')) for (const a of await j(`/companies/${c.id}/agents`)) {
  const cfg = a.adapterConfig ?? {}; const src = cfg.instructionsRootPath;
  if (!src) { console.log('lewati (tanpa instruksi):', c.name, a.name); continue; }
  if (path.resolve(src).startsWith(ROOT)) { console.log('sudah di repo:', a.name); continue; }
  const dst = path.join(ROOT, 'divisions', '_instructions', a.id);
  if (!fs.existsSync(src)) { console.log('SUMBER HILANG:', a.name, src); continue; }
  const entry = cfg.instructionsEntryFile ?? 'AGENTS.md';
  console.log(DRY ? 'akan salin' : 'salin', c.name, '/', a.name, '->', path.relative(ROOT, dst));
  if (DRY) continue;
  fs.cpSync(src, dst, { recursive: true });
  await j(`/agents/${a.id}`, { method: 'PATCH', body: { adapterConfig: { instructionsRootPath: dst, instructionsFilePath: path.join(dst, entry) } } });
}
