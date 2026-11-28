# Optimization ledger — 2026-11-23

Dokumen ini mencatat pekerjaan optimasi Codex sebagai handoff yang dapat dilanjutkan Claude Code. Baca bersama `CLAUDE.md`, `STATUS.md`, dan `docs/PRD.md`; jangan menganggap pekerjaan pada file yang sudah berubah sebelum sesi ini sebagai bagian dari optimasi Codex.

## Tujuan bisnis

Menjadikan AI Office lebih tahan saat provider utama terkena limit, lebih jelas memisahkan kinerja per divisi, dan lebih layak dijadikan demo produk menuju operasional konten affiliate. Pengeluaran token harus dapat dipantau per divisi dan dibatasi sesuai kemampuan kredit/model.

## Perubahan Codex

- **Failover agent:** perpindahan provider kini mengirim environment kosong secara eksplisit agar kredensial provider lama tidak tertinggal; kegagalan reset sesi tidak lagi diabaikan; status model baru diverifikasi dari Hub sebelum failover dicatat sukses. Pemeriksaan diagnostik auth menerima respons endpoint yang belum tersedia tanpa membuat perintah status gagal.
- **Cadangan model Designer EdukasiAI:** menambahkan Gemini 3.1 Flash-Lite dan Nemotron pada rantai yang sudah ada untuk mengurangi ketergantungan Claude. Prioritas utama tiap agent tetap mengikuti konfigurasi divisi.
- **Publisher Mega Class Digital:** heartbeat sekarang mencatat status gagal ketika job publishing gagal, bukan melaporkan sehat hanya karena loop berjalan.
- **Pengiriman email Outlook:** pemilih tombol Kirim hanya mempertimbangkan tombol yang terlihat dan gagal dengan pesan eksplisit bila tombol nyata tidak tampil. Jangan mengulang pengiriman ketika status hasil ambigu; verifikasi folder terkirim terlebih dahulu.
- **Monitor TV:** Marketing dan Mega Class Digital mendapatkan pemfilteran token per divisi. TV Marketing memakai tab yang selaras dengan EdukasiAI dan ringkasan agen yang dibaca dari perusahaan Marketing yang benar. Perutean inspector hanya dialihkan untuk endpoint ringkasan agen dan penggunaan token yang memiliki parameter divisi eksplisit. Konten EdukasiAI tidak dipakai sebagai data Marketing.
- **Batas output OpenRouter:** `opencode.jsonc` membatasi output model yang relevan agar permintaan token tidak melampaui batas kredit yang tersedia. Nilai tersebut konfigurasi lokal proyek dan tidak berisi kredensial.

## Pemeriksaan yang dilakukan

- Pemeriksaan sintaks Node untuk file runtime yang berubah.
- Pemeriksaan whitespace terarah dengan CRLF diperhitungkan.
- Pemeriksaan API dan browser pada port uji terpisah: ringkasan menampilkan 9 agen Marketing di bawah perusahaan yang benar; konten EdukasiAI tidak muncul; tab penggunaan token EdukasiAI, Marketing, dan Mega hanya menampilkan divisi pilihannya; tab TV tetap konsisten.
- Pemeriksaan visual layar Marketing dilakukan pada browser headless Chrome lokal.
- Test suite terarah untuk manager failover dan Hub dijalankan; lihat hasil akhir sesi Codex dan commit yang memuat pekerjaan ini.

Pemeriksaan ini tidak menjalankan posting atau mengirim email eksternal. Pemeriksaan visual memastikan keadaan UI saat ini, bukan keberhasilan sesi posting langsung di akun sosial.

## Batas repo dan pekerjaan berikutnya

- Website admin Mega Class Digital berada di repo/deployment terpisah dan tidak ditemukan di repo ini. Perbaikan label URL panjang dan penyajian database harus dilanjutkan di repo website setelah lokasinya tersedia. URL kanonis database tidak boleh dipotong demi tampilan.
- Pengiriman Outlook telah diperkeras pada pemilihan tombol, tetapi perlu verifikasi langsung oleh pemilik pada akun yang sudah login. Jangan mengirim email uji ke kontak nyata.
- Generasi desain single-content dan video A-roll perlu ditinjau memakai contoh brief, aset merek, dan output render aktual. Jangan mengubah aset atau klaim brand yang sedang dikerjakan pemilik tanpa meninjau diff-nya.
- Affiliate belum dapat diaktifkan dengan aman sebelum pemilik menetapkan program/produk, platform, disclosure, tracking link, dan proses persetujuan konten. Jangan mengarang klaim komisi atau tautan.
- Penghematan token lebih lanjut memerlukan baseline pemakaian dan biaya per divisi. Gunakan tab Token TV untuk memantau sebelum menurunkan kualitas model atau mengubah frekuensi agent.

## Instruksi handoff untuk Claude Code

1. Mulai dari status Git: jangan menghapus atau memasukkan perubahan lokal yang bukan bagian dari commit optimasi ini.
2. Baca ledger ini dan tinjau commit berjudul `Optimize division isolation and runtime reliability`.
3. Sebelum menyentuh failover, pertahankan urutan model per agent dan aturan agar failover tidak terjadi ketika agent sedang menjalankan run.
4. Untuk penyempurnaan TV, jaga pemilihan company berdasarkan divisi; uji bahwa data EdukasiAI, Marketing, dan Mega tidak tercampur, termasuk tab Token.
5. Lanjutkan item pada bagian “Batas repo dan pekerjaan berikutnya” ketika repo website/kredensial atau keputusan affiliate sudah tersedia.


## Bukti uji lanjutan — fallback lintas divisi

- Simulasi limit Claude dan kegagalan protokol Gemini: EdukasiAI Researcher menyelesaikan issue uji `EDU-830` melalui `opencode/mimo-v2.6-flash-free`; Mega Class Digital Manager menyelesaikan `MEG-507` melalui ChatGPT/Codex; Marketing Manager menyelesaikan `MAR-210` melalui ChatGPT/Codex (`codex_local`). Ketiganya sukses dan issue uji dibersihkan.
- Marketing Manager sebelumnya gagal pada model OpenRouter Haiku beralias (`adapter_failed`, “Unexpected server error”). Rantai tetap menyimpan model lintas provider, tetapi alias/model OpenRouter belum tervalidasi untuk produksi. Failover dialihkan ke ChatGPT dan uji run nyata berhasil.
- Gemini mengembalikan `Requests ending with a model turn are not supported`; pencocokan galat ini kini memicu failover. Bukti log terdahulu mencatat 75.336 input token pada tugas konektivitas singkat. Mimo ditambahkan sebagai cadangan di rantai EdukasiAI Manager, Verifier, dan Copywriter; protokol Gemini tetap perlu investigasi sebelum diaktifkan kembali.
- Parser OpenCode kini menjumlahkan token input/output/cache dan biaya dari seluruh `step_finish`, lalu menyimpan metadata model dan adapter di `usageJson` agar monitor dapat mengaitkan pemakaian ke model/agent/divisi.
- Batas output 8.192 token dikirim melalui `OPENCODE_CONFIG_CONTENT` untuk alias OpenRouter. Ini mencegah permintaan melebihi batas yang didefinisikan untuk alias, tetapi belum membuktikan bahwa seluruh alias OpenRouter berhasil dijalankan; lihat kegagalan Marketing di atas.
- Bukti ini hanya memastikan setidaknya satu run fallback non-Claude per divisi. Belum membuktikan seluruh agent/semua rantai sukses, pengeluaran token keseluruhan sudah hemat, atau fitur affiliate dan otomatisasi publishing telah siap.
