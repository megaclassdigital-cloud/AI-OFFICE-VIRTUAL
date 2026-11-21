// Sinkron instruksi agen dari repo (divisions/<divisi>/agents/*.md + protokol bersama) ke bundel instruksi yang DIBACA agen di Hub
// (adapterConfig.instructionsRootPath/AGENTS.md). Hub tidak mendukung PUT instructions-bundle (jalur lama Paperclip), jadi installer saja tidak cukup.
// Pakai: node scripts/hub/sync-instructions.mjs [--division <key>] [--dry]. Idempoten; hanya menulis bila isi berubah.
import fs from 'node:fs';
import path from 'node:path';
const API = process.env.PAPERCLIP_API || 'http://127.0.0.1:3177/api';
const ROOT = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2); const DRY = args.includes('--dry'); const only = args.includes('--division') ? args[args.indexOf('--division') + 1] : null;
const j = async (p) => { const r = await fetch(API + p); if (!r.ok) throw new Error(`${p} -> ${r.status}`); return r.json(); };

/** Murni: isi AGENTS.md satu agen = file instruksi peran + protokol bersama divisi (sama dengan yang dibangun installer). */
export function buildInstructions(divisionDir, manifest, agent) {
  const body = fs.readFileSync(path.join(divisionDir, agent.instructionsFile), 'utf8');
  const sp = manifest.sharedProtocolFile ? '\n\n---\n\n' + fs.readFileSync(path.join(divisionDir, manifest.sharedProtocolFile), 'utf8') : '';
  return body + sp;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const byName = new Map();
  for (const d of fs.readdirSync(path.join(ROOT, 'divisions'), { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('_') || (only && d.name !== only)) continue;
    const mf = path.join(ROOT, 'divisions', d.name, 'division.json'); if (!fs.existsSync(mf)) continue;
    const manifest = JSON.parse(fs.readFileSync(mf, 'utf8'));
    for (const a of manifest.agents ?? []) byName.set(`${manifest.companyName}|${a.name}`, { divisionDir: path.join(ROOT, 'divisions', d.name), manifest, agent: a });
  }
  let changed = 0; let same = 0; let skipped = 0;
  for (const c of await j('/companies')) for (const a of await j(`/companies/${c.id}/agents`)) {
    const src = byName.get(`${c.name}|${a.name}`); if (!src) { skipped++; continue; }
    const root = a.adapterConfig?.instructionsRootPath; if (!root) { console.log('tanpa instructionsRootPath:', c.name, a.name); skipped++; continue; }
    const dst = path.join(root, a.adapterConfig?.instructionsEntryFile ?? 'AGENTS.md');
    const next = buildInstructions(src.divisionDir, src.manifest, src.agent);
    const cur = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : null;
    if (cur === next) { same++; continue; }
    console.log(DRY ? 'akan menulis' : 'menulis', c.name, '/', a.name, '->', path.relative(ROOT, dst));
    if (!DRY) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, next); }
    changed++;
  }
  console.log(JSON.stringify({ berubah: changed, sama: same, dilewati: skipped, dry: DRY }));
}
