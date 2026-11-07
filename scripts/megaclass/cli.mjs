#!/usr/bin/env node
// cli.mjs — alat kerja Mega Class (ADR-0007).
//   node scripts/megaclass/cli.mjs plan-check <berkas.json>     validasi rencana (tanpa menyimpan)
//   node scripts/megaclass/cli.mjs plan-save  <berkas.json>     validasi lalu simpan ke workspace/agent/megaclass/plan.json
//   node scripts/megaclass/cli.mjs plan                         ringkasan rencana tersimpan
//   node scripts/megaclass/cli.mjs lead --platform tiktok --content MC-001 [--segment x] [--outcome ngobrol] [--note "..."]   catat lead
//   node scripts/megaclass/cli.mjs leads                        ringkasan lead
//   node scripts/megaclass/cli.mjs wa MC-001                    tautan WhatsApp berkode untuk konten
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLeads, recordLead, summarizeLeads, waLink } from './leads.mjs';
import { readPlan, savePlan, summarizePlan } from './plan-store.mjs';
import { validatePlan } from './plan-core.mjs';

const CONFIG = JSON.parse(readFileSync(new URL('../../divisions/megaclassdigital/config.json', import.meta.url), 'utf8'));
const loadItems = (f) => { const j = JSON.parse(readFileSync(f, 'utf8')); return Array.isArray(j) ? j : j.items; };
const show = (r) => { for (const e of r.errors) console.log('GALAT   ', e); for (const w of r.warnings) console.log('peringatan', w); };

export async function main(argv, out = console.log) {
  const [cmd, ...rest] = argv;
  const get = (k, d) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : d);
  if (cmd === 'plan-check' || cmd === 'plan-save') {
    if (!rest[0]) { console.error('Pakai: plan-check|plan-save <berkas.json>'); return 1; }
    const items = loadItems(rest[0]);
    const r = cmd === 'plan-save' ? savePlan(items) : validatePlan(items);
    show(r); out(r.ok !== false && (cmd === 'plan-check' ? r.ok : r.saved) ? `OK: ${items.length} butir${cmd === 'plan-save' ? ' disimpan' : ''}` : 'DITOLAK: rencana tidak disimpan');
    return (cmd === 'plan-check' ? r.ok : r.saved) ? 0 : 2;
  }
  if (cmd === 'plan') { const w = summarizePlan(readPlan()); for (const [k, v] of Object.entries(w)) out(`${k}: ${v.total} konten (TOFU ${v.tofu}, MOFU ${v.mofu}, BOFU ${v.bofu})`); if (!Object.keys(w).length) out('belum ada rencana'); return 0; }
  if (cmd === 'lead') {
    const l = recordLead({ platform: get('--platform', 'other'), content: get('--content', null), segment: get('--segment', null), outcome: get('--outcome', 'baru'), note: get('--note', '') });
    out(`tercatat ${l.id} (${l.platform}, ${l.content ?? 'tanpa kode'}, ${l.outcome})`); return 0;
  }
  if (cmd === 'leads') { const s = summarizeLeads(readLeads()); out(JSON.stringify(s, null, 2)); return 0; }
  if (cmd === 'wa') { if (!rest[0]) { console.error('Pakai: wa MC-001'); return 1; } out(waLink({ phone: CONFIG.whatsapp.phone, code: rest[0] })); return 0; }
  console.error('Perintah: plan-check | plan-save | plan | lead | leads | wa'); return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e.message ?? e); process.exit(1); });
}
