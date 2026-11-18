# Validasi pengiriman email lewat Outlook web (18 Nov 2026)

Pengirim: farrel_megaclassdigital@outlook.com (Outlook.com pribadi). Transport: `scripts/marketing/outlook-web.mjs` (profil Chrome `outlook-mail`, port 9370).

## Langkah yang divalidasi (dengan tangkapan layar)

| # | Langkah | Hasil | Waktu |
|---|---|---|---|
| 1 | Buka `deeplink/compose?to=..&subject=..` | Penerima dan subjek terisi, `body` di URL **diabaikan** | tombol Kirim muncul 15-30 dtk |
| 2 | Tunggu editor isi | Editor isi dimuat **belakangan** dari tombol Kirim (~4 dtk, bisa lebih) | |
| 3 | Pilih kolom isi | Kolom "Kepada" juga `contenteditable`; pilih yang **tertinggi** (>=60px). Memilih yang pertama membuat isi masuk ke Kepada (kejadian 1: pesan tersimpan di Draf) | |
| 4 | Ketik isi via `keyboard.insertText` | Terisi benar | |
| 5 | Klik Kirim | Halaman kosong sesaat, URL tetap `deeplink/compose` (jangan jadikan penanda sukses) | |
| 6 | Verifikasi di Item Terkirim | Daftar surat termuat lambat (skeleton >12 dtk); baca `[role=option]`, tunggu sampai 90 dtk | |

Bukti: 3 email uji tampil di Item Terkirim (13.34, 13.36, 13.44); tidak ada pentalan di Kotak Masuk Outlook.

## Temuan penting: masuk Spam Gmail
Ketiga email uji tiba di **Spam** farrelkha@gmail.com (bukan Kotak Masuk), pengirim tampil "Farrel Farrel". Penyebab dugaan: akun Outlook baru tanpa reputasi, isi pendek mirip uji, tanpa riwayat percakapan. Ini nyata untuk cold outreach: pemanasan pelan, isi berbeda-beda, dan jangan kirim berulang ke alamat yang sama.

## Sisa
- Dua draf lama di folder Konsep Outlook (hasil kejadian 1) boleh dihapus.
- Detail kecil: sinyal blokir Outlook tidak tercatat ke penghitung kesehatan bila Gmail cadangan berhasil.
