---
name: anti-slop-design
description: Daftar larangan "AI slop" + audit mandiri untuk Designer Mega Class (poster, carousel); disarikan dari skill desain gstack di GPT-Local (design-review, design-consultation), disesuaikan untuk gambar statis
---

# Anti AI-slop untuk Designer

Sumber: `D:\AI-Memory\GPT-Local\skill-sources\workflow-programming\gstack\design-review\SKILL.md` (bagian "AI Slop Detection") dan `design-consultation` (prinsip "no AI slop in your own output"). Disesuaikan dari web ke poster/carousel 1080 px. Ujinya: **apakah desainer studio yang dihormati berani mengirim ini?**

## Daftar tanda "buatan AI" (hindari)
1. **Gradien ungu/violet atau biru-ke-ungu.** Palet Mega Class hanya putih, biru royal, cyan, kuning aksen, navy.
2. **Grid 3 kolom ikon-dalam-lingkaran + judul tebal + 2 baris teks**, diulang simetris. Tata letak AI paling dikenal. Dalam carousel jangan jadikan semua slide daftar tiga butir bergaya sama.
3. **Ikon dalam lingkaran berwarna sebagai hiasan.** Ikon hanya boleh bila membawa makna (menggambarkan topik), bukan pengisi ruang.
4. **Semuanya rata tengah.** Pakai rata kiri untuk headline dan teks; tengah hanya untuk satu pernyataan pendek.
5. **Radius bulat sama besar di semua elemen.** Variasikan: kartu, tombol, dan bidang punya peran berbeda.
6. **Hiasan tanpa fungsi:** gumpalan, lingkaran melayang, garis gelombang, titik-titik. Bila ruang terasa kosong, isi kurang bagus, bukan kurang hiasan. Bentuk besar boleh HANYA bila ia panggung bagi visual utama.
7. **Emoji sebagai elemen desain** (roket di judul, emoji sebagai butir).
8. **Kartu dengan garis tepi kiri berwarna.**
9. **Copy generik.** Dilarang: "Tingkatkan bisnis Anda", "solusi terbaik", "all-in-one", "revolusi", "unlock", "Selamat datang di", "dunia digital", "di era digital ini", "tanpa ribet", "naik signifikan" tanpa angka. Copy harus menyebut MASALAH atau HASIL yang spesifik dari brief (nama klien, kasus, angka yang ada di brief).
10. **Ritme kaku:** semua slide sama tinggi, sama struktur (judul + 3 butir). Selang-seling padat dan lega, besar dan kecil.
11. **Tipografi menyerah:** satu bobot untuk semuanya. Pakai kontras ukuran (headline raksasa vs teks kecil) dan satu aksen warna pada frasa kunci.

## Yang membuat desain terlihat dirancang
- **Satu titik fokus per slide**: mata tahu mulai dari mana (headline atau visual utama, bukan keduanya bersaing).
- **Hierarki jelas**: headline >> pendukung >> kontak. Maksimal 3 tingkat ukuran.
- **Ruang napas disengaja**; margin konsisten; tidak ada elemen yang saling menimpa teks.
- **Spesifik menang atas generik**: nama klien, kasus, kata kerja konkret.
- **Satu pesan per poster/slide.** Banyak poin berarti carousel.

## Audit mandiri sebelum menyerahkan design.json
Jawab jujur untuk tiap slide; bila ada "ya" pada 1-9, perbaiki dulu:
- Apakah ada hiasan yang bisa dihapus tanpa mengurangi makna?
- Apakah judul bisa ditempel di konten brand lain tanpa diubah? (bila ya: generik, tulis ulang dari hook brief)
- Apakah slide ini struktur yang sama dengan slide sebelumnya tanpa alasan?
- Apakah ikon dipilih karena maknanya, bukan karena ada ruang?
Kode menolak frasa generik tertentu (daftar nomor 9) dan emoji; sisanya tanggung jawabmu.
