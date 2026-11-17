# Target awal per divisi (usulan Claude, 17 Nov 2026)

Prinsip: angka dipilih supaya bisa dikejar di laptop 8 GB tanpa memaksa kualitas. Naikkan setelah dua minggu data nyata.
Sumber angka yang sudah ada di sistem: `workspace/agent/autonomy/settings.json`, `workspace/agent/megaclass/publish-settings.json`,
`workspace/agent/autopost/settings.json`, `divisions/marketing/limits.json`.

| Divisi | Produksi (draf siap tinjau) | Posting live | Pengaman yang sudah ada |
|---|---|---|---|
| EdukasiAI | 2 carousel / hari (batas keras 5/hari, jeda 120 mnt, jam sepi 00:00-05:00 WIB) | Instagram 1/hari + TikTok 1/hari | maks 6 konten menunggu approval, pemutus 2 gagal / 6 jam |
| Mega Class Digital | 1 konten / hari (desain atau video) | 4 / minggu (Sen, Rab, Jum, Min 19:00 WIB), min 2 video / minggu; IG + TikTok + Threads | jeda 20 jam per platform, hash approval |
| Marketing | 2 artikel SEO / hari (draf, review owner) | Artikel: publish setelah owner setuju; GSC indexing manual | batas 30 run / agen / hari |

## Ukuran keberhasilan (dibaca dari Hub dan ledger, bukan dari klaim agen)
- Produksi: jumlah isu tahap `done` per hari per divisi (`node scripts/parallel-watch.mjs`).
- Konsistensi posting: entri `diposting` per minggu di ledger tiap divisi; target tercapai bila >= 5/7 hari EdukasiAI dan >= 4/4 slot Mega.
- Kesehatan: tanda MACET dari parallel-watch (isu terbuka tanpa run > 20 menit) harus 0.

## Yang belum bisa saya konfigurasi (butuh Farrel)
1. Marketing: target leads per minggu (angka) dan definisi "lead" (WhatsApp masuk, form, email balasan).
2. Marketing: akses data: Google Search Console / GA4 untuk Leads Analyst, nomor atau akun WhatsApp Business untuk CS WhatsApp.
3. Marketing: sumber prospek yang boleh dipakai (daftar niche/kota untuk Maps, akun LinkedIn, kotak surel pengirim) dan batas kirim harian supaya akun tidak diblokir.
4. Approval konten yang tertahan (EDU-225, EDU-537, MC-005) dan keputusan batas harian EdukasiAI (sekarang 5, usulan kembali ke 3).
