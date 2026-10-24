// urgent.mjs — tandai konten sebagai URGEN agar boleh jadi posting ke-2 pada hari yang sama (jeda minimal urgentGapMinutes). Konten biasa: 1 posting per hari per platform.
//   node scripts/autopost/urgent.mjs EDU-130          tandai
//   node scripts/autopost/urgent.mjs EDU-130 --off    cabut tanda
//   node scripts/autopost/urgent.mjs --list
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = path.join(root, 'workspace', 'agent', 'autopost', 'settings.json');
const read = () => { try { return JSON.parse(readFileSync(FILE, 'utf8').replace(/^﻿/, '')); } catch { return {}; } };

export function setUrgent(settings, id, on) {
  const set = new Set(settings.urgentContents ?? []);
  if (on) set.add(id); else set.delete(id);
  return { ...settings, urgentContents: [...set] };
}

const a = process.argv.slice(2);
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = read();
  if (a.includes('--list') || !a.length) { console.log('urgen: ' + ((s.urgentContents ?? []).join(', ') || '(kosong)')); process.exit(0); }
  const id = a.find((x) => /^EDU-[0-9]+$/.test(x));
  if (!id) { console.error('Pakai: node scripts/autopost/urgent.mjs EDU-<n> [--off]'); process.exit(1); }
  mkdirSync(path.dirname(FILE), { recursive: true });
  const next = setUrgent(s, id, !a.includes('--off'));
  writeFileSync(FILE, JSON.stringify(next, null, 2) + '\n');
  console.log('urgen: ' + (next.urgentContents.join(', ') || '(kosong)'));
}
