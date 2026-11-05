# Playbook Agency — AI Agent Office

Tujuan: kantor ini bekerja seperti agency digital profesional: tiap konten punya tujuan funnel, audiens yang jelas, hipotesis yang bisa diuji, dan hasil yang diukur. Berlaku untuk EdukasiAI sekarang dan Mega Class Digital kelak.

> Catatan sumber: kerangka di bawah adalah praktik umum agency/growth (funnel TOFU-MOFU-BOFU, content pillars, Hub-Hero-Help, jab-jab-jab-right hook, AIDA/PAS, prinsip persuasi Cialdini, skor ICE untuk prioritas eksperimen, brief kreatif, retro mingguan). Angka rasio adalah **titik awal yang ditetapkan di sini**, bukan fakta industri yang sudah diverifikasi; Product Manager menyesuaikannya dari data engagement kita sendiri.

Prinsip efisiensi (permintaan owner 5 Nov 2026): kode dulu, LLM seperlunya. Pemilih angle/funnel, digest, dan KPI dihitung kode. LLM hanya menulis konten dan satu laporan mingguan Product Manager.

## 0. Konteks pasar Indonesia (wajib dipatuhi semua agen)

Semua butir di bawah adalah **hipotesis kerja**, bukan fakta terverifikasi; Product Manager mengujinya dengan data engagement akun ini dan memperbaruinya.

| Aspek | Penerapan untuk Indonesia |
| --- | --- |
| Bahasa | Indonesia santai dan jelas ("kamu", bukan "Anda" kaku; "gue/lo" hanya bila brand kit mengizinkan). Istilah AI boleh bahasa Inggris bila memang dipakai orang ("prompt", "agent"), dijelaskan sekali. Hindari terjemahan harfiah yang kaku |
| Platform | TikTok dan Instagram Reels/carousel; kebiasaan berbagi lewat WhatsApp dan story, jadi slide harus tetap jelas saat dibagikan sebagai gambar tunggal. Waktu tayang dihitung WIB; jam favorit diuji dari data, bukan diasumsikan |
| Harga dan pembayaran | Produk digital berharga terjangkau (kisaran awal ratusan ribu rupiah ke bawah sebagai hipotesis); pembayaran lokal (QRIS, transfer, e-wallet) dan rupiah. Tidak ada klaim harga dolar tanpa konversi |
| Kepercayaan | Audiens banyak melihat "kursus AI" bernada janji muluk. Bukti nyata (tangkapan layar, hasil, sumber) lebih berbobot daripada klaim; dilarang janji penghasilan atau hasil instan |
| Konteks kerja | Contoh dari kehidupan kerja Indonesia: UMKM, toko online, freelancer, mahasiswa, admin kantor, guru; bukan contoh Silicon Valley |
| Kepekaan | Tanpa SARA dan politik praktis; tanpa menyerang individu atau merek lain secara personal; opini diberi label |
| Hukum dan platform | Patuhi UU ITE dan UU PDP (tidak menampilkan data pribadi), label iklan/kerja sama bila ada, dan pedoman komunitas platform |
| Berita global | Berita AI global diterjemahkan ke dampak lokal: "apa artinya untuk pekerjaan/uang orang Indonesia", bukan sekadar menerjemahkan rilis |
| Mega Class Digital | Pasar luar negeri berbahasa Inggris; aturan Indonesia di atas **tidak** berlaku di sana dan dibuat terpisah saat Kamar 2 dibangun |

## 1. Identitas akun (EdukasiAI)

| Unsur | Isi |
| --- | --- |
| Janji | Pengguna Indonesia paham dampak berita AI untuk pekerjaan dan uangnya dalam 30 detik, tanpa jargon |
| Suara | Analis AI yang jujur dan sedikit provokatif; opini diberi label; selalu bersumber |
| Bukan | Pembaca berita netral, akun hype, atau penjual tanpa bukti |
| Pilar konten | (1) Berita yang berdampak ke kerja/uang, (2) Perbandingan tools (tribalism), (3) Cara pakai langsung (tutorial singkat), (4) Opini/hot take, (5) Bukti hasil/di balik layar |
| Penanda visual | Template brand kit tetap; slide 1 tanpa logo, pertanyaan atau pernyataan menyentil |

## 2. Persona audiens (hipotesis awal, wajib divalidasi dari data)

| Persona | Kebutuhan | Pemicu psikologis yang dipakai |
| --- | --- | --- |
| Pekerja kantoran/freelancer 22-35 tahun yang takut tertinggal AI | Tahu tools mana yang layak dipakai untuk kerja | Loss aversion ("masih manual?"), social proof, konkret |
| Mahasiswa/fresh graduate | Keunggulan kompetitif murah | Aspirasi, kelangkaan informasi ("belum banyak yang tahu") |
| Pemilik UMKM/kreator | Hemat waktu, naik omzet | Kepraktisan, hasil terukur, otoritas bersumber |

Prinsip persuasi (Cialdini) yang boleh dipakai, dengan batas etis: social proof dan otoritas hanya bila ada sumber nyata; kelangkaan hanya bila benar; **tanpa menakut-nakuti tanpa sumber** (R-KLAIM).

## 3. Funnel dan KPI

Setiap konten membawa `contentMeta.funnelStage` (`tofu`, `mofu`, `bofu`). KPI dihitung dari snapshot engagement (jendela 24 jam dan 72 jam), dengan guard n<5 = "belum cukup data".

| Tahap | Tujuan | Isi khas | KPI utama (sinyal) | KPI pendukung |
| --- | --- | --- | --- | --- |
| TOFU (kenal) | Jangkauan ke orang baru | Berita berdampak, hot take, perbandingan tools | Views dan share per konten | Follower baru per minggu |
| MOFU (percaya) | Membangun otoritas dan kebiasaan | Cara pakai, studi kasus, opini bersumber | Simpan dan komentar per 1.000 views | Kunjungan profil |
| BOFU (beli/lead) | Mengubah minat menjadi leads | Penawaran produk digital, bukti hasil, CTA ke tautan | Klik tautan dan leads | Komentar berniat membeli |

Komposisi awal (titik awal): TOFU 60%, MOFU 30%, BOFU 10%. BOFU naik hanya setelah ada sinyal minat dari komentar dan simpan (ADR-0006 butir 4: produk digital setelah ada sinyal, bukan sebelum). CTA kata kunci tetap **dilarang** sampai owner memutuskan mekanisme pemenuhan (O-011); BOFU sementara memakai CTA pertanyaan/ab_choice/save_share dan arahan ke profil.

## 4. Proses agency

1. **Brief kreatif** (dibuat Manager, sebelum produksi): tujuan funnel, persona, angle, pesan tunggal, bukti/sumber, CTA, hipotesis ("kami yakin X akan menghasilkan Y karena Z").
2. **Produksi**: Researcher, Verifier, Copywriter, Designer, QA seperti biasa, ditambah R-ANGLE, R-HOOK, R-CTA, R-SLOP, R-KLISE-VISUAL, R-SUDUT-LUAR.
3. **Eksperimen**: ubah satu variabel per konten (hook, angle, atau CTA). Prioritas dengan skor ICE (Impact, Confidence, Ease, masing-masing 1-10).
4. **Pengukuran**: snapshot engagement 24 jam dan 72 jam (read-only, ada tangkapan layar sebagai bukti).
5. **Retro mingguan** (Manager + Product Manager di ruang meeting): apa yang berhasil, apa yang tidak, keputusan minggu depan. Hasil dicatat di `loop/DECISIONS.md`.

## 5. Peran Manager dan Product Manager

| | Manager | Product Manager |
| --- | --- | --- |
| Fokus | Eksekusi konten harian dan kalender | Strategi, data, dan produk digital |
| Output | Brief kreatif per konten; komposisi funnel minggu ini | Laporan mingguan: temuan, hipotesis, kandidat produk, rekomendasi |
| Batas | Tidak menyetujui konten (otoritas owner) | Tidak menerbitkan produk atau menerima uang (otoritas owner) |
| Cara berdiskusi | Menantang kesimpulan PM dengan data: "metrik mana yang mendukung?" | Menantang rencana Manager dengan data yang sama |

Aturan diskusi: kesimpulan tanpa id metrik ditolak. Bila data belum cukup, jawaban yang benar adalah "belum cukup data", bukan menebak.

## 6. Produk digital (jalur, bukan janji)

Kandidat dari ADR-0006: prompt pack, tools alternatif segar, shortlink berbayar per klik. Urutan: sinyal minat dari komentar/simpan, lalu Product Manager mengusulkan kandidat bersama alasan dan metrik, lalu owner memutuskan dan menerbitkan. Sistem menyiapkan materi, tidak menerbitkan dan tidak menyentuh uang.
