// db-feed.mjs — umpan database perusahaan (Maps) ke jalur cold reach. MURNI + pembaca berkas.
// Kode memilih kandidat yang sah (nomor WhatsApp seluler, bukan duplikat prospek, bukan daftar tolak); AGEN yang membuka situsnya, menemukan temuan spesifik, dan menulis pesan pertama.
import fs from 'node:fs';
import path from 'node:path';
import { normalizeWa } from './prospects-core.mjs';

export const DB_FILE = 'workspace/marketing/database/perusahaan.jsonl';

/** Murni: kandidat siap-dipinta-agen. Prioritas: punya website (agen bisa menemukan temuan), lalu terbaru. */
export function pickCandidates(db, prospects = [], suppression = [], n = 5) {
  const used = new Set(prospects.map((p) => p.wa)); const supp = new Set(suppression); const seen = new Set(); const out = [];
  const rows = [...db].sort((a, b) => (b.website ? 1 : 0) - (a.website ? 1 : 0) || String(b.diambil ?? '').localeCompare(String(a.diambil ?? '')));
  for (const c of rows) {
    const wa = [...(c.kontak?.whatsapp ?? []), ...(c.kontak?.telepon ?? [])].map(normalizeWa).find(Boolean);
    if (!wa || used.has(wa) || supp.has(wa) || seen.has(wa)) continue; seen.add(wa);
    out.push({ nama: c.nama, kategori: c.kategori ?? '', kota: c.kota ?? '', whatsapp: wa, website: c.website ?? null, mapsUrl: c.mapsUrl ?? null, personil: (c.personil ?? []).map((p) => p.nama).slice(0, 2) });
    if (out.length >= n) break;
  }
  return out;
}
export function readDb(root) {
  try { return fs.readFileSync(path.join(root, DB_FILE), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
