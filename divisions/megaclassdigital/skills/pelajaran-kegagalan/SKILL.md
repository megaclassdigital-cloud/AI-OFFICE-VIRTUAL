---
name: pelajaran-kegagalan
description: Daftar kegagalan nyata divisi Mega Class beserta LARANGAN per peran (negative prompt). Dibaca Manager, Scriptwriter, Designer, Video Editor, QA. Tiap kegagalan baru WAJIB ditambahkan di sini dan di instruksi peran terkait.
---

# Pelajaran kegagalan (negative prompt divisi Mega Class)

Standar: kita agensi konten bersungguhan. Hasil yang "lolos kode" tetapi tidak layak tayang adalah kegagalan kita, bukan keberhasilan. Nilai dengan mata dan telinga kreator: apakah penonton akan berhenti scroll, percaya, dan menonton sampai akhir?

## Insiden dan sebabnya
| # | Kapan | Insiden | Sebab | Siapa yang seharusnya menangkap |
|---|---|---|---|---|
| L1 | 12-14 Nov 2026 | MC-007 video WebM tanpa audio sama sekali lolos QA dan sampai ke owner | audio hanya peringatan; QA menilai JSON | Video Editor, QA |
| L2 | 12 Nov | MC-003 audio sangat pelan (-27,7 dB) lolos QA | tak ada ambang kenyaringan; QA menulis "suara ada" tanpa angka | QA |
| L3 | 14 Nov | MC-010 bibir talent cacat (garis senyum melintang di atas mulut terbuka) lolos QA | QA hanya melihat frame akhir adegan yang separuhnya kartu B-roll, wajah jarang terlihat | QA |
| L4 | 14 Nov | MC-010 suara berganti karakter antar adegan; satu preset suara perempuan dipakai untuk talent cowok | narasi adegan 1-3 dan 4-8 dibuat model TTS berbeda lalu digabung (cache per adegan); tak ada suara per talent | Video Editor (pilih suara), QA |
| L5 | 14 Nov | Video monoton: semua B-roll kartu putih yang sama di latar abu-abu, tubuh talent tanpa tangan, hanya kepala mengangguk, mimik hanya mulut dan kedip, tanpa footage/ilustrasi bervariasi | format hanya mengenal 4 kartu seragam dan 3 tingkat zoom dari satu latar | Manager (arahan), Scriptwriter, Video Editor, QA |
| L6 | 13 Nov | Caption memuat link wa.me yang terasa spam | kode menempel CTA WhatsApp otomatis | Scriptwriter, Manager |
| L7 | 14 Nov | Narasi satu adegan 20,8 dtk di adegan 12 dtk: dipercepat dan terpotong | caption terlalu panjang untuk `seconds` | Scriptwriter, Video Editor |
| L8 | 13 Nov | Posting acak: konten B menyalip konten A di platform lain, tidak ada ritme mingguan | tanpa paket atomik dan kalender | (kini dijaga kode Admin Publikasi) |
| L9 | 14 Nov | Angka/fakta disebut dari ingatan tanpa sumber; ilustrasi dipakai seolah data | Researcher/Scriptwriter tak diwajibkan membuka sumber | (kini dijaga kode: kartu angka/fakta/grafik wajib sumber {nama, url https} dari halaman yang dibuka) |
| L10 | 14 Nov | Karakter kaku: tangan tak selaras bahu, lengan bersilang di dada, tangan tertutup caption | rig lengan buatan sendiri, caption setinggi tangan | (kini karakter dari desain di brand/talent-design/ + validator struktur; caption di area badan bawah; sudut pose diuji visual) |
| L11 | 14 Nov | Editing monoton: footage dan ilustrasi hanya kartu buatan kode, tak ada gambar nyata | tidak ada jalur gambar nyata di pipeline | (kini kartu `tangkapan`: screenshot nyata diambil kode lewat browser seperti Designer EdukasiAI; gagal = render gagal, tanpa gambar pengganti) |
| L12 | 20 Nov 2026 | Poster MC-015 berjudul label topik "Portofolio Proses Kerja", ajakan "Lihat caranya", stiker "Studi Kasus" kosong; hook brief yang tajam dibuang | Designer menulis ulang tanpa bertolak dari hook; tak ada rumus poster | Designer (kini ditolak kode: posterCopyErrors) |
| L13 | 20 Nov 2026 | Istilah Inggris/korporat (impersonate, end-to-end, qualified, breakdown, social proof) dan "naik signifikan" di konten yang dibaca pemilik usaha kecil | tak ada daftar bahasa audiens; pemeriksa slop tidak memuatnya | Scriptwriter, Designer (kini ditolak kode: AUDIENCE_TELLS; skill `bahasa-audiens`) |
| L14 | 20 Nov 2026 | Judul "7 Kesalahan" hanya menyajikan 3 (MC-002); sumber bukti "Contoh ... (fiktif)" tampil di slide (MC-004) | tak ada pemeriksa janji angka dan sumber bukti | Designer (kini ditolak kode) |
| L15 | 20 Nov 2026 | Berita (ransomware FBI, vendor IT bocor) ditarik paksa ke jualan landing page/audit tanpa hubungan jujur (MC-011, 012, 013) | aturan jembatan "Inilah pentingnya" diterapkan mekanis | Manager, Scriptwriter |
| L16 | 20 Nov 2026 | Ajakan follow/like/komen seragam di hampir semua konten; "Anda" dan "kamu" bercampur | kalimat template; tak ada aturan sapaan | Scriptwriter (kini: pemeriksa sapaan campur + larangan frasa seragam) |
| L17 | 20 Nov 2026 | Penolakan kode atas keluaran agen tidak tercatat, sehingga kesalahan sama terulang | tak ada catatan kegagalan | (kini otomatis: failure-log.jsonl lalu reports/megaclass/KEGAGALAN-AGEN.md, dibaca agen tiap tahap) |

## LARANGAN per peran
### Manager
- Dilarang membuat rencana video yang seragam: variasikan sudut (masalah, mitos, langkah, perbandingan, cerita), talent, dan gaya kartu antar butir dalam satu minggu.
- Dilarang menaruh arahan kreatif kosong ("buat menarik"). Tiap butir video wajib punya satu emosi dominan (mis. kaget, empati, tegas, antusias) dan satu perubahan perasaan penonton dari awal ke akhir.
- Dilarang menyuruh caption berisi link WhatsApp atau keyword CTA.
- Dilarang menganggap job "selesai" hanya karena status pipeline hijau; baca hasil QA dan angka audio.

### Scriptwriter
- Dilarang narasi datar semua adegan: tiap adegan punya fungsi (hook, masalah, agitasi, putar balik, bukti, solusi, ajakan) dan emosi berbeda dari adegan sebelumnya.
- Dilarang narasi melebihi 80 karakter atau lebih dari ±2,5 kata per detik adegan (L7).
- Dilarang narasi yang sama persis dengan judul kartu; kartu harus menambah informasi (L5).
- Dilarang link, nomor WhatsApp, atau keyword CTA di caption (L6).
- Dilarang kalimat generik yang bisa dipakai siapa saja ("data itu penting"); pakai kasus konkret yang terasa oleh pemilik usaha kecil.

- Dilarang istilah Inggris/korporat dan hasil kabur tanpa angka; baca skill `bahasa-audiens` dan `reports/megaclass/KEGAGALAN-AGEN.md` sebelum menulis (L13, L16, L17).
- Dilarang menarik berita ke jualan tanpa satu kalimat hubungan yang jujur bagi audiens; bila tak ada, tulis edukasi murni (L15).
- Dilarang sapaan campur "Anda"/"kamu" (pakai "kamu") dan ajakan follow/like/komen yang seragam; beri alasan khusus konten itu (L16).

### Designer (carousel dan desain tunggal)
- Dilarang slide yang semuanya templat sama berurutan; pakai ritme (hook besar, bukti, daftar, penutup).
- Dilarang teks terpotong atau kontras rendah; dilarang menulis nomor WhatsApp atau URL (kode yang memasang).

- Dilarang judul bernomor yang tidak tuntas ("7 Kesalahan" harus 7 butir) dan sumber bukti "fiktif/contoh"; tidak ada bukti nyata = tidak ada slide bukti (L14).
- Dilarang poster berjudul label topik; judul = masalah/hasil dari hook brief (L12). Dilarang tiga slide berturut-turut dengan bentuk sama.
- Jalankan audit mandiri skill `anti-slop-design` dan `bahasa-audiens` sebelum menyerahkan (L12, L13).

### Video Editor
- Dilarang memilih semua kartu B-roll dari jenis yang sama atau shot yang sama berurutan; gunakan variasi `kartu`, `angka`, `daftar`, `pertanyaan` dan ritme potong tiap 2 sampai 4 detik (L5).
- Dilarang menyatakan selesai tanpa membuka frame video hasil dan memeriksa angka audio (L1, L2).
- Dilarang mengabaikan galat berawalan `AUDIO:` atau `SEBAB:` atau menebak perbaikannya; perbaiki akarnya (L7).
- Dilarang `seconds` yang tidak muat narasi.
- Dilarang mengganti suara/model di tengah video; satu video = satu suara (L4).

### QA
- Dilarang meloloskan video tanpa membuka `talent-sheet.png` dan contact-sheet (L3).
- Dilarang menulis "suara ada/bagus" tanpa membaca `narrated`, `audio`, `meanDb` di `render-result.json` (L1, L2). Kamu tidak bisa mendengar; jangan mengklaim.
- Dilarang meloloskan video yang monoton: kartu seragam, shot berulang, tanpa perubahan emosi, atau talent kaku (L5). Tolak dengan adegan dan perbaikan yang spesifik.
- Dilarang meloloskan suara yang tidak cocok dengan talent (cowok dengan suara perempuan atau sebaliknya) atau berganti karakter antar adegan (L4).
- Dilarang menilai hanya JSON; hasil akhir dinilai pada video.

### Admin Publikasi (kode)
- Tidak boleh memposting konten yang paketnya bisu, tanpa narasi, atau hash berubah; tidak boleh konten lain menyalip paket yang berjalan; mengikuti kalender mingguan (L1, L8).

## Aturan perawatan
Kegagalan baru: tambahkan baris di tabel, tambahkan larangan di peran yang seharusnya menangkapnya, dan bila bisa dicek mesin, buat gerbang kode plus tes. Jangan hanya memperbaiki satu video.
- L12 (14 Nov 2026, MC-010): suara talent berganti ke suara perempuan di tengah video walau voice terkunci (Gemini TTS melenceng; adegan 4 nada 190 Hz vs ±115 Hz). Kode kini mengukur nada tiap rekaman dan merekam ulang yang menyimpang.
- L13 (14 Nov 2026, MC-010): video tanpa backsound dan tanpa sound tren. Kode kini memasang backsound berlisensi di bawah narasi (volume 0,09 + ducking); Video Editor wajib mengisi sound.recommendations (sound TikTok tren, sumber diverifikasi kode).
