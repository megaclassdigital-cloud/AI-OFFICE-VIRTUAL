// Snapshot hanya-baca isi Paperclip ke workspace/migration/snapshot/ (sumber impor Hub + contoh bentuk respons sebagai kontrak).
// Pakai: node scripts/hub/snapshot-paperclip.mjs   (lambat bila Paperclip tertekan; aman dihentikan dan diulang)
import fs from 'node:fs';
import path from 'node:path';

const API = process.env.PAPERCLIP_API || 'http://127.0.0.1:3177/api';
const OUT = path.resolve(import.meta.dirname, '../../workspace/migration/snapshot');
fs.mkdirSync(OUT, { recursive: true });
const get = async (p) => { const r = await fetch(API + p, { signal: AbortSignal.timeout(90_000) }); if (!r.ok) throw new Error(`HTTP ${r.status} ${p}`); return r.json(); };
const save = (name, data) => fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(data, null, 1));
const tryGet = async (p, name) => { try { const d = await get(p); save(name, d); console.log('ok', p, Array.isArray(d) ? d.length : typeof d); return d; } catch (e) { console.log('GAGAL', p, e.message); return null; } };

const companies = await tryGet('/companies', 'companies') ?? [];
for (const c of companies) {
  const k = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await tryGet(`/companies/${c.id}/agents`, `${k}.agents`);
  const issues = await tryGet(`/companies/${c.id}/issues`, `${k}.issues`);
  await tryGet(`/companies/${c.id}/projects`, `${k}.projects`);
  await tryGet(`/companies/${c.id}/heartbeat-runs?limit=100`, `${k}.runs`);
  await tryGet(`/companies/${c.id}/routines`, `${k}.routines`);
  await tryGet(`/companies/${c.id}/costs/summary`, `${k}.costs-summary`);
  await tryGet(`/companies/${c.id}/approvals`, `${k}.approvals`);
  const list = (issues?.issues ?? issues ?? []).slice(0, 150);
  const comments = {};
  for (const i of list) { try { comments[i.id] = await get(`/issues/${i.id}/comments`); } catch { /* lewati */ } }
  save(`${k}.comments`, comments);
  console.log('komentar', k, Object.keys(comments).length, 'issue');
}
await tryGet('/skills', 'skills');
await tryGet('/plugins', 'plugins');
console.log('selesai ->', OUT);
