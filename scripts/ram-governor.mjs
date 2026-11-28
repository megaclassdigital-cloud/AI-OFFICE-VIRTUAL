#!/usr/bin/env node
// ram-governor.mjs — proses ringan (tanpa LLM) yang menulis workspace/ram-governor.json tiap 10 dtk: divisi mana yang boleh MEMULAI tugas baru
// menurut RAM bebas dan prioritas (marketing > edukasiai > mega). Dibaca turn.mjs (Mega/EdukasiAI) dan penggerak Marketing.
//   node scripts/ram-governor.mjs --watch   |   node scripts/ram-governor.mjs --once
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshot } from './ram-governor-core.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FILE = (root = ROOT) => path.join(root, 'workspace', 'ram-governor.json');
export const readGovernor = (root = ROOT) => { try { return JSON.parse(fs.readFileSync(FILE(root), 'utf8')); } catch { return null; } };

function tick(root = ROOT) {
  const prev = readGovernor(root); const snap = snapshot({ freeMB: os.freemem() / 1048576, prev, nowMs: Date.now() });
  fs.mkdirSync(path.dirname(FILE(root)), { recursive: true });
  const tmp = FILE(root) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(snap, null, 2) + '\n'); try { fs.renameSync(tmp, FILE(root)); } catch { fs.writeFileSync(FILE(root), JSON.stringify(snap, null, 2) + '\n'); }
  if (!prev || prev.level !== snap.level) console.log(`${new Date().toISOString()} ${snap.reason}`);
  return snap;
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  if (process.argv.includes('--once')) console.log(JSON.stringify(tick(), null, 1));
  else { tick(); setInterval(() => { try { tick(); } catch (e) { console.error('galat: ' + e.message); } }, 10_000); }
}
