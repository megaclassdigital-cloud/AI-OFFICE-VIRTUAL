# ADR-0007: Mega Class Digital — konten terencana, uji audiens, dan pelacakan lead (Instagram + TikTok dulu)

- Status: Diterima owner secara lisan (6 Nov 2026); detail teknis menunggu tinjauan owner (REVIEW-OWNER).
- Tanggal: 2026-11-06
- Penulis: Claude Code (Sonnet) bersama Owner (Farrel)
- Menggantikan sebagian: catatan "Mega Class Digital = pasar global berbahasa Inggris" di `docs/AGENCY-PLAYBOOK.md` dan ADR-0006 (butir brand kedua).

## Konteks

Mega Class Digital menjual jasa pembuatan website (landing page, company profile, katalog, toko online, LMS) untuk bisnis B2B; situsnya berbahasa Indonesia, berbasis Jakarta, kanal lead WhatsApp dan megaclassdigital.com. Klaim di situs: 100+ klien, studi kasus Hino, Mitsubishi, PT Baja Indah Mandiri. Harga dan testimoni belum tercantum.
Berbeda dengan EdukasiAI (berita AI tren), di sini isi konten HARUS terencana. Klien ideal belum ditemukan, jadi sistem harus menguji audiens seperti digital marketer, bukan mematok satu persona. Owner membalas WhatsApp sendiri dan menginginkan banjir lead. Anggaran iklan 0 (organik 100%).

## Keputusan

1. **Pasar: Indonesia.** Bahasa Indonesia di semua akun. Teks Inggris (LinkedIn/X) hanya eksperimen kecil kelak, bukan sekarang.
2. **Fokus awal: Instagram dan TikTok** (hasil paling cepat terlihat). X, Threads, LinkedIn (teks storytelling dari materi yang sama) menyusul setelah fondasi terbukti.
3. **Manager menjadi strategist.** Rencana bulanan per minggu: tiap butir punya tahap funnel (TOFU/MOFU/BOFU), segmen, sudut cerita, format, gaya (edukasi, challenge, lead, bukti), CTA, dan hipotesis. Skema: `schemas/megaclass-plan.json`.
4. **Kode menjaga rencana** (`scripts/megaclass/plan-core.mjs`): komposisi awal 50/35/15; **minimal 1 BOFU per minggu (galat bila tidak ada)**; BOFU wajib CTA wa/web; aturan **satu variabel per eksperimen**; hipotesis wajib. LLM tidak memegang keputusan lanjut/hentikan sebuah sel uji.
5. **Penilaian sel uji oleh kode:** per nilai variabel butuh ≥3 konten dan ≥1000 views; skor utama lead per 1000 views, bila belum ada lead memakai keterlibatan berbobot dan menyebut dasarnya; < 50% terbaik dihentikan.
6. **Pelacakan lead:** tautan WhatsApp berisi pesan awal dengan kode konten `[MC-n]` (`waLink`); owner mencatat lead dan hasilnya (baru/ngobrol/penawaran/deal/tidak-cocok) di `workspace/agent/megaclass/leads.jsonl`. Agent tidak membaca atau membalas WhatsApp. Tautan berkode ini BUKAN keyword CTA (O-011 tetap berlaku).
7. **Format konten visual:** video faceless bercerita (edukasi, challenge, lead) dan desain tunggal. Pembuat video: renderer deterministik dari templat (sejalan ADR-0002), footage dari rekaman proses asli; render satu per satu (laptop RAM tipis, disk C: hampir penuh, keluaran di D:).
8. **Etika konten:** tidak menampilkan situs atau bisnis orang lain tanpa izin; memakai proyek sendiri atau contoh fiktif yang ditandai.

## Belum dibangun (urutan)

1. Instruksi Manager strategist dan pembuatan company/divisi di Paperclip (draf: `divisions/megaclassdigital/agents/manager.md`).
2. Panel TV untuk rencana, sel uji, dan pencatatan lead satu klik (PIN).
3. Pengumpul metrik per konten (views, simpan, bagikan) untuk Instagram dan TikTok, berbasis teks.
4. Penulis naskah video + renderer video templat faceless.
5. Teks X/Threads/LinkedIn.

## Konsekuensi

- Tanpa data metrik per konten, sel uji tidak bisa dinilai; langkah 3 adalah prasyarat nilai sebenarnya dari sistem ini.
- Aset yang masih kurang dan hanya owner yang punya: testimoni, harga indikatif, bukti hasil proyek.
- Biaya membalik: rendah (modul dan skema baru; tidak menyentuh kode Paperclip).
