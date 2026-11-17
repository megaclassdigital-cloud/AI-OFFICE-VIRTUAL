# Migrasi Paperclip ke AAO Hub (17 Nov 2026)

## Alasan (terukur di laptop 8 GB)
- Paperclip = Node 700 MB + 19 proses Postgres 1 GB. Hub = satu proses Node + SQLite (`node:sqlite`), target < 80 MB.
- Respons Paperclip 3-20 dtk (health check 5 dtk), run macet 36-54 menit, proses claude yatim setelah dibatalkan.
- Daftar issue Paperclip 1,1 MB per pembacaan.

## Prinsip: sistem kerja TIDAK berubah
Hub mendengar di `127.0.0.1:3177` dan menjawab subset API Paperclip yang dipakai repo ini (bentuk JSON sama).
Orkestrator, Office View, bridge, failover, skrip, dan tes tidak diubah; hanya proses di port 3177 yang diganti.
Paperclip tetap terpasang sebagai cadangan (`scripts/start-paperclip.ps1`); data lamanya tidak dihapus.

## Permukaan API (hasil inventaris)
Baca: companies, agents, issues (+`updatedSince`), comments, heartbeat-runs (+log), projects, approvals, routines, costs, skills, plugins, issue documents.
Tulis: issues (POST/PATCH), comments (POST), agents (resume, pause, wakeup, PATCH, reset-session), heartbeat-runs cancel, routines, `plugins/tools/execute` (tool aao-approval-gate).

## Komponen
1. `scripts/hub/store.mjs`: penyimpanan dokumen JSON di SQLite, diisi dari snapshot (`scripts/hub/snapshot-paperclip.mjs`).
2. `scripts/hub/server.mjs`: rute HTTP.
3. `scripts/hub/runner.mjs`: menjalankan agen (adapter `claude_local`, `codex_local`) satu per waktu dengan gerbang RAM; hasil akhir menjadi komentar agen; membunuh proses anak saat batal/timeout (tidak ada proses yatim).
4. `scripts/hub/plugin-shim.mjs`: menjalankan tool approval-gate dari `plugins/aao-approval-gate/src` tanpa Paperclip SDK.

## Tahap dan gerbang
- T0 Vakum: semua orkestrator dijeda, snapshot dibuat. (selesai tahap ini sebelum menyentuh yang lain)
- T1 Store + rute baca/tulis + tes kontrak terhadap snapshot.
- T2 Runner + tes dengan agen palsu, lalu satu agen nyata (Researcher Artikel).
- T3 Plugin shim + tes tool.
- T4 Cutover: hentikan Paperclip, nyalakan Hub di 3177 lewat launcher, jalankan `scripts/smoke-test.mjs` dan seluruh tes.
- T5 Lanjutkan orkestrator satu per satu (Marketing dulu), pantau RAM dan latensi.
- Rollback kapan saja: hentikan Hub, jalankan Paperclip.
