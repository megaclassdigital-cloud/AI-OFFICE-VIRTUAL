// approved-guard.mjs — menjaga paket konten yang SUDAH disetujui owner agar tidak berubah diam-diam.
// Bila carousel.json / carousel-design.json sebuah run berubah setelah approval (mis. run agen basi menulis ulang), hash tidak lagi cocok dan autoposter
// menolak posting. Penjaga ini memulihkan berkas dari salinan `.accepted` HANYA bila hasil pemulihan persis sama dengan hash yang disetujui.
// Berkas yang berubah disimpan sebagai <nama>.setelah-approval. Tidak pernah mengubah isi menjadi sesuatu yang belum disetujui.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { packageContentHash } from '../plugins/aao-approval-gate/src/content-hash.js';
import { approvedCandidates } from './autopost/queue.mjs';
import { runDirOf } from './run-registry.mjs';

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const FILES = ['carousel.json', 'carousel-design.json'];

/** Murni terhadap berkas: kembalikan daftar berkas yang perlu dipulihkan agar hash = disetujui, atau null bila tidak bisa dibuktikan. */
export function planRestore(dir, approvedHash) {
  const hashes = readJson(path.join(dir, 'render', 'hashes.json'));
  if (!hashes || !approvedHash) return null;
  const pick = (f) => (existsSync(path.join(dir, f + '.accepted')) ? path.join(dir, f + '.accepted') : path.join(dir, f));
  const carousel = readJson(pick('carousel.json')); const design = readJson(pick('carousel-design.json'));
  if (!carousel || !design) return null;
  if (packageContentHash({ carousel, design }, hashes).combined !== approvedHash) return null;
  return FILES.filter((f) => existsSync(path.join(dir, f + '.accepted')) && readFileSync(path.join(dir, f + '.accepted'), 'utf8') !== readFileSync(path.join(dir, f), 'utf8'));
}

/** Pulihkan semua run approved yang hash-nya menyimpang. skipContents = konten yang sedang dikerjakan (tidak disentuh). Mengembalikan daftar yang dipulihkan. */
export function guardApproved({ outputs, approvalsDir, skipContents = new Set() }) {
  const restored = [];
  const { candidates } = approvedCandidates({ outputs, approvalsDir, sinceMs: 0 });
  for (const c of candidates) {
    if (c.hashMatches || skipContents.has(c.content) || !c.approvedHash) continue;
    const dir = runDirOf(outputs, c.runKey);
    const files = planRestore(dir, c.approvedHash);
    if (!files?.length) continue;
    for (const f of files) { copyFileSync(path.join(dir, f), path.join(dir, f + '.setelah-approval')); copyFileSync(path.join(dir, f + '.accepted'), path.join(dir, f)); }
    restored.push({ content: c.content, files });
  }
  return restored;
}

/** Sebelum finalisasi: tahap QA hanya menilai, tidak boleh mengubah naskah/desain. Bila carousel.json / carousel-design.json menyimpang dari salinan `.accepted`
 * (yang ditulis saat keluaran tahap lolos gerbang), pulihkan dari `.accepted` dan simpan yang berubah sebagai <nama>.setelah-tahap. Mengembalikan daftar berkas yang dipulihkan. */
export function restoreStageOutputs(dir) {
  const restored = [];
  for (const f of FILES) {
    const acc = path.join(dir, f + '.accepted'); const cur = path.join(dir, f);
    if (!existsSync(acc) || !existsSync(cur)) continue;
    if (readFileSync(acc, 'utf8') === readFileSync(cur, 'utf8')) continue;
    if (!readJson(acc)) continue; // salinan accepted rusak: jangan timpa
    copyFileSync(cur, cur + '.setelah-tahap'); copyFileSync(acc, cur); restored.push(f);
  }
  return restored;
}
