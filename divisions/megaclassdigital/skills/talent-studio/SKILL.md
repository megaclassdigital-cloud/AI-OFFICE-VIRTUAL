---
name: talent-studio
description: Format video Mega Class "talent take dulu, lalu diselingi editan" (A-roll talent 2D di studio + B-roll kartu). Dibaca Scriptwriter, Video Editor, QA, dan Manager.
---

# Talent-studio (berlaku sejak 13 Nov 2026)

## Konsep
Seperti kreator sungguhan: **talent bicara ke kamera dulu (A-roll)**, lalu editor menyelingi **kartu pembuktian (B-roll)** tepat di kata yang perlu dibuktikan, dengan **caption pil 2-3 kata** dan **ukuran shot yang berganti** (punch-in). Talent dan studio digambar kode (2D vektor, bukan wajah orang sungguhan). Satu ide per video, satu talent per video.

## Empat penyaji (uji format 20 Nov 2026)
Selain cowok/cewek ada dua penyaji untuk uji engagement 3 format (A talent realistis cowok/cewek, B mograf, C stickman). Aturan umum sama (satu video = satu penyaji, Manager memilih, Scriptwriter menyalin, tidak boleh diganti).
- **stickman = DRAMA monolog** (gaya tokoh bulat bercerita di sosmed): satu tokoh bulat berikat kepala MC bercerita dengan alur (masalah, kejadian, putar balik, pelajaran) sambil BERPINDAH LOKASI. Bukan presenter studio. Setiap adegan WAJIB `studio.lokasi` (kantor|kafe|pasar|rumah|jalan|toko|malam) dan sebaiknya `studio.properti` (maks 2 dari laptop|ponsel|uang|dokumen|keranjang|grafik|gembok|jam; benda di atas meja yang menunjukkan isi cerita). Aturan lain cowok/cewek tetap (shot, mood, gesture). Lokasi harus berganti minimal ke 2 tempat, properti ada di minimal setengah adegan, kartu data maks 3 (hanya untuk fakta bersumber). Tulis cerita seperti anekdot konkret pemilik usaha kecil, bukan ceramah.
- **mograf**: TANPA tokoh. Video = motion graphic yang mengikuti suara: tiap adegan satu kartu penuh layar selama narasi (kode menolak adegan tanpa kartu). Shot/mood/gesture tidak dipakai (isi shot "wide"). Maks 9 kartu, minimal 3 jenis kartu berbeda (tiap jenis maks 3 kali), tidak ada dua kartu sejenis berturut-turut. Hook harus kartu yang kuat (angka atau pertanyaan) di 3 detik pertama; seluruh daya tarik ada di kata, ritme, dan kartu.
- Kunci uji adil: topik, platform, slot jam, dan CTA boleh sama antar format; yang beda hanya penyaji. Jangan menandai penyaji yang menang di brief; owner menilai dari engagement dan secara subjektif.

## Dua talent, dipilih per butir rencana
- **cowok** (Rafi) atau **cewek** (Nadia). Manager menetapkan `talent` di butir rencana (pilihan sepenuhnya Manager, owner tidak mengatur porsi), Scriptwriter menyalinnya ke `video.talent`, Video Editor dan renderer tidak boleh menggantinya. **Dilarang dua talent dalam satu video.**
- Keduanya berhoodie biru Mega Class (#1d4ed8, trim cyan #22d3ee, patch "MC" di dada, mic clip). Studio: dinding navy, panel akustik, logo neon, monitor dasbor menyala, tanaman bergoyang, ring light, debu melayang. Itu semua urusan kode; kamu cukup memilih talent, shot, dan kartu.

## Bahasa tulis (Scriptwriter)
```json
"video": { "mode": "talent-studio", "talent": "cowok", "scenes": [
  { "narration": "Konten kamu sepi bukan karena algoritma.", "visual": "Rafi bicara langsung ke kamera",
    "seconds": 4, "studio": { "shot": "cu", "mood": "serius", "gesture": "angguk",
      "broll": { "kind": "kartu", "title": "Reach turun? Jangan salahkan algoritma dulu.", "sub": "Cek bagian paling awal videomu.", "mark": "algoritma", "after": 4, "latar": "gelap", "transisi": "zoom" } } }
] }
```
- `shot`: `wide` (talent penuh, tangan terlihat), `mcu` (dada ke atas, tangan sebagian), `cu` (wajah dekat, tangan TIDAK terlihat). Adegan 1 = `cu` atau `mcu`. Shot HARUS berbeda dari adegan sebelumnya (jump cut).
- `mood` (WAJIB, ekspresi wajah mengikuti emosi adegan): `netral`, `senyum`, `kaget`, `serius`, `mikir`, `antusias`. Ekspresi harus BERUBAH sepanjang cerita (minimal 3 jenis dalam 5 adegan atau lebih).
- `gesture` (WAJIB, gerak tubuh): `diam`, `tunjuk` (telunjuk terangkat: satu hal penting), `buka` (kedua telapak terbuka: menjelaskan atau mengajak), `tegas` (kedua tangan di depan perut: tekanan), `dada` (tangan ke dada: "saya/kita/jujur"), `angguk` (kepala mengangguk: setuju atau menutup). Minimal 3 jenis; tiga `diam` beruntun ditolak; shot `cu` hanya boleh `diam` atau `angguk` karena tangan tidak masuk frame.
- Padankan emosi: hook/masalah = `kaget` atau `serius`; agitasi = `serius`; putar balik = `mikir` lalu `senyum`; solusi/hasil = `antusias`; ajakan = `senyum` + `buka` atau `angguk`.
- `broll.kind` (10 jenis; PAKAI BERAGAM, minimal 3 jenis berbeda, satu jenis maksimal 2 kali, dua kartu beruntun tidak boleh sejenis):
  - `kartu` (title, sub?, mark?): pernyataan atau definisi.
  - `daftar` (title, 2-3 items, mark?): langkah atau daftar.
  - `pertanyaan` (title, tepat 2 choices): pilihan A/B, bukan keyword CTA.
  - `ikon` (title, icon: uang|jam|alert|web|chat|keranjang|target|kunci|grafik|orang, sub?, mark?): menegaskan satu konsep dengan gambar besar.
  - `mockup` (jenis: web|chat|dashboard|ponsel, title, 2-3 items): bukti visual contoh produk, percakapan pelanggan, dasbor, tampilan di ponsel. Otomatis berlabel ILUSTRASI.
  - `perbandingan` (title, left, right): sebelum vs sesudah, cara lama vs baru.
  - `angka` (value, unit, title?, sumber) dan `fakta` (title, value, unit, sumber): angka besar.
  - `grafik` (title, 2-4 items sebagai label, values sama banyak, sumber): batang perbandingan data.
  - `tangkapan` (title, objek: foto|produk|merek|halaman, query | merek | url): FOOTAGE NYATA, screenshot yang diambil kode lewat browser (sama seperti Designer EdukasiAI). `foto` = hasil pencarian gambar topik (query umum dan jelas); `produk` = tampilan produk/rilis asli; `merek` = logo asli (isi `merek`); `halaman` = screenshot halaman web `url` https yang ada. Tampil berlabel TANGKAPAN LAYAR + host sumber. Maks 2 per video. Tidak ada gambar pengganti: bila tak ketemu atau diblokir mesin pencari (CAPTCHA tidak dilewati), render gagal dan editor mengganti query atau menurunkannya jadi kartu biasa dengan title sama. Pemilik dapat menaruh berkas sendiri sebagai `owner-fNN.png` di folder footage video.
- `broll.latar` (terang|gelap|biru|hangat) dan `broll.transisi` (cut|slide|zoom|flash) opsional tetapi GUNAKAN bergantian; jangan semua kartu berlatar dan bertransisi sama.
- `broll.after`: jumlah kata A-roll sebelum potong ke kartu (1 sampai jumlah kata minus 1). Kartu tampil sampai akhir adegan (minimal 1,4 dtk; kode memajukan potongan bila perlu).
- `mark`: kata di `title` yang diberi penanda kuning (harus persis ada di title).

## Data akurat WAJIB bersumber (angka, statistik, klaim)
Kartu `angka`, `fakta`, `grafik` memuat DATA. Aturannya:
1. CARI dan BUKA halaman sumbernya sendiri (web search lalu buka); jangan menulis angka dari ingatan. Utamakan sumber primer (BPS, Kominfo/Komdigi, Bank Indonesia, laporan resmi, studi penerbit asli). Halaman yang tidak terbuka, paywall, atau tanpa tanggal/angka yang cocok = buang.
2. Isi `sumber: { "nama": "BPS", "url": "https://..." }` dengan URL yang benar-benar dibuka (https, bukan example.com). Nama sumber tampil di kartu ("Sumber: ...").
3. Angka yang sama HARUS juga ada di narasi atau hook (kode menolak angka di kartu yang tidak diucapkan). Tulis tahun data bila relevan; jangan membulatkan sampai mengubah makna.
4. Tidak menemukan sumber = jangan pakai angka; ganti dengan kartu tanpa data (kartu, ikon, mockup, perbandingan).
5. Tidak boleh mengarang klien, hasil, testimoni, atau angka "contoh" yang tampak nyata. Mockup dan kartu non-data otomatis berlabel ILUSTRASI.

## Aturan ritme dan variasi (ditolak kode)
1. Minimal setengah adegan punya kartu, maksimal 6; tidak boleh 3 adegan beruntun tanpa kartu.
2. Narasi tiap adegan maksimal 80 karakter, 6-12 kata, satu ide. 6-9 adegan, total 20-60 dtk.
3. Angka di kartu hanya yang ada di narasi, hook, cerita, atau sumber berita butir; kartu data wajib bersumber (lihat di atas).
4. Adegan terakhir: narasi memuat follow, like, dan komen berupa PERTANYAAN; kartu `pertanyaan` cocok di sini. BOFU (cta wa/web): kode memasang situs di pojok atas pada 2,4 dtk terakhir.
5. Kartu menjelaskan atau membuktikan narasi pada kata itu juga. Kartu yang hanya hiasan = tolak.
6. Suara: satu video = satu suara dan satu model TTS (cowok memakai suara laki-laki, cewek suara perempuan); diatur kode (voice-lock.json), jangan menulis arahan suara di narasi.

## Penempatan yang tidak kaku (diatur kode, jangan dilawan)
Titik fokus punch-in bergantian kiri/kanan (aturan sepertiga), kamera bergoyang halus, kartu sedikit miring dengan tinggi bergantian, caption di zona aman bawah-tengah. Jangan menaruh teks penting di 150 px teratas atau 260 px terbawah.

## Kegagalan umum
- Semua adegan `cu` atau tanpa kartu: monoton.
- Semua kartu sejenis, semua `mood: netral`, semua `gesture: diam`: talent kaku dan video datar (L5).
- Angka di kartu dari ingatan atau tanpa `sumber` yang benar-benar dibuka.
- Kartu muncul sebelum kata yang dibuktikan diucapkan (`after` terlalu kecil) atau terlalu dekat akhir adegan.
- Kartu `angka` dengan angka yang tidak diucapkan.
- Dua talent atau talent berbeda dari rencana.
- Narasi sama persis dengan judul kartu (penonton membaca dua kali): kartu harus MENAMBAH.

## Pemeriksaan sendiri
`node scripts/megaclass/check-output.mjs <scriptwriter|video-editor> <MC-n>` sebelum `done`. Hasil akhir dinilai pada VIDEO (frame dan suara), bukan JSON.
