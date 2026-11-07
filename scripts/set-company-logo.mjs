#!/usr/bin/env node
// set-company-logo.mjs — pasang logo company di Paperclip dari berkas brand (idempoten: mengunggah ulang hanya bila isi berbeda).
// Pemakaian: node scripts/set-company-logo.mjs --company "Mega Class Digital" --file divisions/megaclassdigital/brand/logo/megaclass-logo.png
//            node scripts/set-company-logo.mjs --all     (EdukasiAI dan Mega Class Digital dari berkas brand masing-masing)
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.AAO_API_BASE ?? 'http://127.0.0.1:3177';
const LOGOS = { EdukasiAI: 'divisions/edukasiai/brand/logo/edukasiai-logo.png', 'Mega Class Digital': 'divisions/megaclassdigital/brand/logo/megaclass-logo.png' };
const get = async (p) => { const r = await fetch(`${BASE}${p}`); if (!r.ok) throw new Error(`GET ${p} -> ${r.status}`); return r.json(); };

export async function setLogo(companyName, file) {
  const companies = await get('/api/companies');
  const c = companies.find((x) => x.name === companyName);
  if (!c) throw new Error(`company tidak ditemukan: ${companyName}`);
  const buf = await readFile(path.resolve(root, file));
  const sha = createHash('sha256').update(buf).digest('hex');
  if (c.logoAssetId) {
    const cur = await fetch(`${BASE}/api/assets/${c.logoAssetId}/content`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    if (cur && createHash('sha256').update(Buffer.from(cur)).digest('hex') === sha) return `${companyName}: logo sudah terpasang`;
  }
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'image/png' }), path.basename(file));
  const up = await fetch(`${BASE}/api/companies/${c.id}/logo`, { method: 'POST', body: fd });
  const text = await up.text();
  if (!up.ok) throw new Error(`unggah logo gagal (${up.status}): ${text.slice(0, 200)}`);
  const j = JSON.parse(text);
  const assetId = j.assetId ?? j.id ?? j.asset?.id ?? j.logoAssetId;
  const after = await get(`/api/companies/${c.id}`);
  if (after.logoAssetId && after.logoAssetId === (assetId ?? after.logoAssetId)) return `${companyName}: logo terpasang (${after.logoAssetId})`;
  if (!assetId) throw new Error(`respons tak dikenal: ${text.slice(0, 200)}`);
  const body = Buffer.from(JSON.stringify({ logoAssetId: assetId }), 'utf8');
  const pr = await fetch(`${BASE}/api/companies/${c.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'content-length': String(body.byteLength) }, body });
  if (!pr.ok) throw new Error(`PATCH company gagal (${pr.status}): ${(await pr.text()).slice(0, 200)}`);
  return `${companyName}: logo terpasang (${assetId})`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const g = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  const jobs = a.includes('--all') ? Object.entries(LOGOS) : g('--company') && g('--file') ? [[g('--company'), g('--file')]] : null;
  if (!jobs) { console.error('Pakai: --company "<nama>" --file <png> | --all'); process.exit(1); }
  for (const [n, f] of jobs) { try { console.log(await setLogo(n, f)); } catch (e) { console.error(`${n}: ${e.message}`); process.exitCode = 1; } }
}
