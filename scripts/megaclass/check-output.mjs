#!/usr/bin/env node
// check-output.mjs — pemeriksa mandiri untuk agen: memeriksa keluaran tahapnya dengan KODE YANG SAMA dengan yang dipakai orkestrator
// dan mencetak SEMUA kesalahan sekaligus. Agen menjalankannya berulang sampai keluar "LOLOS" sebelum menyelesaikan tugas, sehingga
// percobaan ulang (yang memakan kuota dan waktu) tidak terbuang untuk kesalahan yang bisa ditemukan di dalam satu run.
// Pemakaian: node scripts/megaclass/check-output.mjs <scriptwriter|video-editor|designer> <MC-n>
import { checkOutput } from './orchestrator.mjs';
import { readPlan } from './plan-store.mjs';

const [stage, id] = process.argv.slice(2);
if (!['scriptwriter', 'video-editor', 'designer'].includes(stage) || !/^MC-\d+$/.test(id ?? '')) { console.error('Pemakaian: check-output.mjs <scriptwriter|video-editor|designer> <MC-n>'); process.exit(2); }
const item = readPlan().find((p) => p.id === id) ?? null;
const r = checkOutput(id, stage, item);
if (!r) { console.log('BELUM ADA BERKAS KELUARAN. Tulis dulu berkas keluaran tahapmu, lalu jalankan pemeriksa ini lagi.'); process.exit(1); }
if (r.ok) { console.log('LOLOS' + (r.warnings?.length ? '\nCatatan (tidak menolak):\n- ' + r.warnings.join('\n- ') : '')); process.exit(0); }
console.log(`DITOLAK KODE (${r.errors.length} masalah). Perbaiki SEMUANYA di berkas keluaran, lalu jalankan pemeriksa ini lagi sampai LOLOS:\n- ` + r.errors.join('\n- '));
process.exit(1);
