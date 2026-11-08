---
name: storytelling-short
description: Menyusun video pendek bercerita (45-70 detik, vertikal, faceless, motion graphic) untuk Mega Class Digital: pilihan topik, struktur naskah, perencanaan adegan dan gerak kamera, aturan pemeriksaan mutu. Dipakai agen Video Editor.
---

# Skill: video cerita pendek (storytelling short)

Disusun ulang untuk kebutuhan kita dari metode umum video cerita animasi pendek (terinspirasi repo MIT `mromidev/claude-animated-shorts`; hanya ide dan daftar periksa, tidak ada kode atau aset yang disalin). Skill ini tidak menjalankan perintah apa pun; keluarannya satu berkas `storyboard.json` yang divalidasi dan dirender KODE.

## 1. Pilih cerita
- Satu ide yang mengejutkan dan benar, dengan sebab-akibat yang jelas bagi pemilik usaha (bukan teori).
- Harus bisa DIGAMBARKAN: ada sesuatu yang terlihat berubah di layar (angka naik, alur bocor, biaya menumpuk).
- Punya satu analogi sehari-hari yang menjelaskan mekanismenya.
- Fakta dan sumber ada di brief; jangan menambah angka atau klaim di luar brief.

## 2. Rumus naskah (kira-kira 3 kata per detik; 45-60 detik)
1. Hook: satu kalimat fakta yang janggal atau pertanyaan tajam (0-4 dtk).
2. Situasi: siapa, di mana, apa yang biasa terjadi.
3. Eskalasi: 3-4 beat, tiap beat lebih besar dari sebelumnya.
4. Patahan: saat masalah terlihat jelas.
5. Kalimat datar (deadpan) yang mengiris: "Untungnya ... Sayangnya ...".
6. Penjelasan: satu mekanisme lewat satu analogi.
7. Aturan/solusi: apa yang harus dilakukan pemilik usaha.
8. Penutup yang menggemakan hook, lalu CTA dari rencana (kode memasang situs dan nomor; jangan menuliskannya).
- Jangan menarasikan apa yang sudah terlihat di layar. Satu ide per adegan.

## 3. Perencanaan adegan
- Tiap adegan 3-8 detik; total sesuai batas format di templates.json.
- Tiap adegan punya tipe (hook, angka, diagram, alur, perbandingan, anotasi, cta), palet, dan satu fokus visual.
- Pergantian adegan memakai transisi yang dipilih dari daftar kode; potongan keras hanya untuk lompatan besar.
- Tidak ada diam yang membeku: setiap elemen punya gerak halus (dorong masuk pelan) sepanjang adegan.
- Aksen pada kata kunci: kata yang diucapkan disorot di subtitle.
- Tiap reaksi visual jatuh sedikit SEBELUM kata yang memicunya.

## 4. Pemeriksaan mutu (kode menjalankan; kamu merancang agar lolos)
- Tidak ada frame hitam/putih/beku lebih dari batas; tidak ada teks keluar area aman.
- Subtitle tidak melewati 2 baris; satu kata sorotan per frasa.
- Angka di layar sama dengan angka di brief.
- Audio (bila ada) memiliki jeda napas; musik di bawah suara.

## 5. Kegagalan umum
- Terlalu banyak teks per adegan: pecah jadi dua adegan.
- Dua ide dalam satu adegan: pisahkan.
- Adegan statis: tambah gerak halus atau ganti tipe.
- Analogi yang tidak terlihat: ganti dengan yang bisa digambar.
- Janji berlebihan atau klaim tanpa sumber: buang.

## 6. Keluaran
Tulis `storyboard.json` sesuai `schemas/megaclass-storyboard.json`. Jangan menulis HTML/CSS/JS. Kode menolak keluaran yang melanggar batas; perbaiki sesuai pesan penolakan.
