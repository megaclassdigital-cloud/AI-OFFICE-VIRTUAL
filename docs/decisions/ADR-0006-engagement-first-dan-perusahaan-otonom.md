# ADR-0006: Engagement-first, pengukuran konsisten, dan jalan menuju perusahaan otonom yang menjual produk digital

- Status: Usulan (menunggu persetujuan owner atas butir yang bertanda OWNER). Menggantikan sebagian ADR-0005: butir "prinsip konten hangat" sebagai SATU-SATUNYA patokan pemilihan topik.
- Tanggal: 2026-11-04
- Penulis: Claude Code (Sonnet) bersama Owner (Farrel); masukan angle konten dari brainstorming owner dengan AI lain

## Konteks

Per 4 Nov 2026 pipeline sudah stabil menghasilkan carousel (riset, verifikasi, naskah, desain, QA, approval owner, autopost IG dan TikTok). Tetapi:
- Instagram masih sepi; TikTok punya views tetapi nyaris tanpa komentar; belum ada pendapatan.
- Sistem hanya mengejar **kesegaran berita**. Tidak ada umpan balik dari audiens: views, like, komentar, simpan, dan bagikan tidak masuk ke sistem. Semua keputusan topik, sudut, dan CTA dibuat tanpa data.
- Baru sekitar 10 posting terbit (maksimal 1 per platform per hari), jadi data sangat tipis. Kesimpulan statistik dini akan menyesatkan.

Owner ingin: (1) sistem lebih memperhatikan engagement; (2) data engagement ditangkap konsisten di media sosial; (3) menyiapkan divisi Product Manager dan Manager utama yang membuat brief berdasarkan data itu; (4) EdukasiAI menuju satu perusahaan otonom yang menjual produk digital berdasarkan analisa tren (ide: prompt pack, tools alternatif, shortlink pay-per-click). Brand kedua (megaclassdigital, pasar global) dipertimbangkan kemudian, bukan sekarang.

## Keputusan

### 1. Urutan kerja
1. Stabilkan pipeline yang ada (selesai sebagian: lihat commit 4 Nov).
2. **Fase 5 — pengukuran dulu**, sebelum divisi baru. Tanpa data, Product Manager hanya mengarang.
3. Aturan konten v2 (angle, hook, CTA) dipasang **bersamaan** dengan pengukuran, karena angle hanya berguna bila hasilnya bisa dibandingkan.
4. Produk digital pertama setelah ada sinyal minat dari komentar/data, bukan sebelum.
5. Brand kedua dan Product Manager penuh setelah ≥ 3–4 minggu data.

### 2. Aturan konten v2
Dirinci di `docs/CONTENT-RULES-V2.md`. Inti: tiga angle (Tribalism, Job Threat, Hot Take), slide 1 berupa pertanyaan atau pernyataan yang menyentil, slide akhir wajib CTA terukur, dan **setiap konten membawa metadata** (angle, tipe hook, tipe CTA, topik, tag produk) agar engagement dapat diatribusikan. Pagar kejujuran tetap berlaku: klaim wajib bersumber (Verifier), opini diberi label opini, tanpa angka karangan, tanpa menyerang individu.

### 3. Pengukuran engagement (dasar semuanya)
- **Pengumpul berbasis KODE, bukan LLM** (tanpa token): membaca insight Instagram dan TikTok Studio memakai profil browser yang sama dengan Admin Publikasi (lewat kunci browser yang sama), **hanya baca**, menyimpan tangkapan layar sebagai bukti.
- Jendela ukur per posting: +1 jam, +24 jam, +72 jam, +7 hari. Bidang: views, like, komentar, simpan, bagikan, kunjungan profil, tambahan pengikut bila tersedia.
- Teks komentar teratas disimpan (tanpa nama akun) untuk analisa pain point.
- Gagal membaca bukan alasan mengarang: tandai `perlu_manual`, simpan bukti, sediakan jalur input manual (berkas atau formulir di TV).
- **Digest deterministik** mengelompokkan hasil per angle, hook, CTA, topik, dan menolak menyimpulkan bila n < 5 per kelompok ("belum cukup data").

### 4. Manager utama membuat brief dari data
- Pemilihan topik/angle = **kode** (skor kesegaran × bobot hasil belajar, dengan porsi eksplorasi tetap supaya tidak terjebak satu angle). LLM Manager hanya menulis brief dari pilihan itu. LLM tidak memegang otoritas atas pemilihan.
- Batas antrean (maxQueued, laporan antrean) dan guard kuota yang sudah ada tetap berlaku.

### 5. Product Manager = laporan mingguan kecil, bukan divisi penuh (dulu)
- Satu panggilan LLM per minggu di atas JSON ringkasan (digest engagement, penolakan QA, pemakaian token dari log yang sudah ada), menghasilkan `reports/product/weekly-<tahun>-<minggu>.json` + ringkasan Indonesia.
- Setiap rekomendasi **wajib mengutip id metrik** yang mendasarinya dan diberi label "hipotesis". Tanpa kutipan = ditolak kode.
- Telemetry Logger bukan agen: skrip deterministik.

### 6. Produk digital: sistem mengusulkan dan menyiapkan, owner yang menerbitkan dan menerima uang
Selaras HARD STOP di `loop/LOOP.md` (uang, penerbitan keluar, provider berbayar). Sistem boleh: menganalisa, menyusun kandidat produk dengan bukti, merakit aset produk (mis. prompt pack berupa dokumen), menyiapkan halaman penawaran statis. Sistem **tidak**: membuat akun penjual, memegang kredensial pembayaran, menerima atau memindahkan uang, atau menerbitkan produk tanpa approval owner.

Penilaian tiga ide owner:
1. **Prompt pack**: usaha terkecil, bisa diturunkan langsung dari topik yang terbukti menarik. Risiko: mudah ditiru. Mitigasi: spesifik niche Indonesia, ditautkan ke topik yang sudah terbukti. **Kandidat produk pertama.**
2. **Tools alternatif**: usaha menengah dan butuh pemeliharaan. Yang realistis: alat statis kecil (mis. kalkulator biaya token, generator prompt) karena datanya sudah kita punya. Ditunda sampai ada sinyal minat.
3. **Shortlink pay-per-click**: **tidak direkomendasikan sekarang.** Perlu server yang selalu hidup (laptop ini tidur dan 8 GB), perlindungan fraud klik, jaringan iklan yang menyetujui, reputasi tautan yang sering ditandai spam, dan pembatasan tautan di bio/komentar oleh Instagram dan TikTok. Margin kecil untuk lalu lintas Indonesia. Alternatif yang lebih murah: program afiliasi yang sudah ada.

### 7. CTA "Komen KATA KUNCI buat dapat link" butuh mekanisme pemenuhan
Janji tanpa pemenuhan merusak kepercayaan. Opsi: (a) balas manual oleh owner; (b) Instagram Graph API untuk akun Professional (private reply; butuh app Meta dan review); (c) otomatisasi browser untuk membalas (risiko pembatasan akun, tidak direkomendasikan). Sampai owner memutuskan, CTA kata kunci **tidak boleh dipakai**; yang diizinkan adalah CTA pilihan A/B, pertanyaan, simpan, atau bagikan.

## Alternatif yang dipertimbangkan
- **Langsung membangun brand kedua dan Product Manager penuh**: ditolak untuk sekarang. Beban token berlipat pada langganan yang sudah beberapa kali menyentuh batas, dan tanpa data engagement analisanya kosong.
- **LLM memilih angle dan topik**: ditolak; pemilihan deterministik agar bisa diuji dan tidak mengikuti selera model.
- **Memakai API resmi platform untuk metrik**: ditunda; butuh app review dan token. Pembacaan lewat profil login yang sudah ada lebih cepat, dengan risiko selector berubah (mitigasi: bukti tangkapan layar dan jalur manual).

## Konsekuensi
- Konten bergaya provokatif menaikkan risiko salah klaim dan konflik; pagar kejujuran dan QA ditambah aturan R-ANGLE (lihat CONTENT-RULES-V2).
- Slide 1 tanpa logo dan judul formal butuh template baru di brand kit; Designer tetap hanya mengisi slot (tanpa HTML bebas).
- Hasil belajar butuh waktu kalender; eksperimen angle berputar selama 2 minggu sebelum bobot dipakai.
- Risiko ketentuan layanan platform dari pembacaan insight lewat browser sama dengan risiko autopost yang sudah diterima owner (D-020), tetapi hanya-baca.

## Cara memverifikasi
- Skema snapshot engagement lolos validasi dan idempotensi (snapshot yang sama tidak menggandakan baris).
- Collector pada akun nyata menghasilkan snapshot dengan bukti tangkapan layar, dan `perlu_manual` saat selector gagal.
- Digest menolak kesimpulan bila n < 5.
- Brief Manager memuat angle/hook/CTA hasil pemilihan kode, dan test membuktikan angle tidak terulang lebih dari 2 kali beruntun.
- Laporan mingguan Product Manager: test menolak rekomendasi tanpa kutipan id metrik.
