---
name: video-quality
description: Aturan mutu video faceless Mega Class Digital (hook, irama, waktu baca, warna per babak, satu fokus per adegan, pemeriksaan sendiri sebelum menyerahkan). Dipakai agen Video Editor bersama storytelling-short.
---

# Skill: mutu video (video-quality)

Ringkasan adaptasi dari toolkit video MIT (lihat `reference/SUMBER.md`). Skill ini tidak menjalankan apa pun; keluaranmu tetap satu `storyboard.json` yang divalidasi dan dirender KODE. Baca berkas `reference/*.md` hanya bila ragu soal satu aturan (hemat token); jangan membacanya sebagai rutinitas.

## 1. Hook (adegan 1)
- 3-5 detik, satu pernyataan janggal atau pertanyaan tajam yang menyangkut uang/waktu pemilik usaha. Bukan sapaan, bukan nama merek.
- Caption maksimal 8 kata; satu kata sorotan paling mengejutkan.

## 2. Waktu baca (DIPERIKSA KODE)
- Penonton harus sempat membaca: durasi adegan >= 0,5 dtk + 0,3 dtk x jumlah kata caption. Contoh: caption 10 kata = minimal 3,5 dtk; 14 kata = 4,7 dtk.
- Adegan penutup (cta) minimal 4 dtk. Kalimat panjang lebih baik dipotong jadi dua adegan daripada dipercepat.

## 3. Irama
- Satu ide dan satu hal dominan per adegan: SATU angka besar, SATU diagram, atau SATU pernyataan. Jangan menumpuk.
- Ganti tipe adegan tiap 1-2 adegan; jangan tiga tipe sama berturut-turut. Adegan >9 dtk maksimal dua.
- Bangun naik: adegan kedua dan ketiga lebih besar taruhannya daripada hook; adegan angka ditaruh di titik patahan cerita, bukan di awal tanpa konteks.
- Jangan ada dua adegan berurutan dengan tipe DAN palet yang sama.

## 4. Warna mengikuti cerita
- Palet berganti saat babak cerita berganti (masalah -> penyebab -> solusi -> ajakan), bukan tiap adegan. Dua atau tiga palet per video paling banyak.
- Palet bertetangga harus beda terang-gelapnya (terang/navy/teal/marun), bukan hanya beda hue.
- Satu aksen: sorotan hanya pada kata yang sedang dibicarakan.

## 5. Transisi
- Pergantian babak: `cut` atau `slide`. Dalam babak yang sama: `fade`. `zoom`/`flash` maksimal satu kali per video untuk momen patahan. Jangan variasi demi variasi.

## 6. Teks
- Judul maksimal dua baris; tidak ada kata yatim di baris ketiga. Pil label berupa kata benda pendek, bukan kalimat.
- Caption menambah, bukan mengulang judul adegan yang sama persis.

## 7. Periksa sendiri sebelum `done` (3 pertanyaan, jawab dalam hati)
1. Bila hanya melihat adegan 1 selama 3 detik, apakah orang berhenti menggulir?
2. Adakah adegan yang bisa dihapus tanpa merusak cerita? Hapus.
3. Apakah penutupnya menggemakan hook sebelum CTA?
Bila ada yang tidak, perbaiki storyboard dahulu. Bila QA menolak, perbaiki tepat pada catatannya.
