# Aturan konten v2 — engagement-first (EdukasiAI)

Status: usulan, dipasang bertahap lewat task E5.x (lihat `loop/BACKLOG.md`). Acuan keputusan: `docs/decisions/ADR-0006-engagement-first-dan-perusahaan-otonom.md`.
Sumber ide angle: brainstorming owner. Pagar kejujuran dan teknis ditambahkan Claude Code.

Perubahan arah: dari "pembaca berita" menjadi "analis AI yang sedikit provokatif". Kesegaran berita tetap penting, tetapi bukan lagi satu-satunya patokan: topik dipilih dari kesegaran **dan** hasil belajar engagement.

## 1. Tiga angle (satu konten = tepat satu angle)

| Angle | Pola | Wajib ada | Dilarang |
| --- | --- | --- | --- |
| `tribalism` | Membandingkan dua tools AI (mis. A vs B) dan memaksa audiens memilih | Kriteria perbandingan yang disebut jelas; fakta kedua sisi terverifikasi; CTA pilihan A/B | Mengklaim satu pihak "pasti kalah" tanpa data; menyerang pengguna salah satu tools |
| `job_threat` | Mengaitkan fitur AI baru dengan tugas pekerjaan manusia; pertanyaan pembuka "Masih manual?" | Fitur yang benar-benar baru dan bersumber; dibingkai sebagai tugas yang bisa dibantu, bukan nasib profesi | Angka PHK atau persentase pekerjaan hilang tanpa sumber; menakut-nakuti; menyebut profesi tertentu "akan punah" |
| `hot_take` | Opini kontrarian terhadap arus ("semua senang, tetapi...") | Label opini yang jelas ("opini kami"); argumen dari fakta terverifikasi; satu klaim utama | Menyerang individu atau perusahaan secara personal; opini yang bergantung pada fakta tak terverifikasi |

Penentuan angle dilakukan **kode** (lihat E5.7), bukan LLM. Copywriter menulis sesuai angle yang ditugaskan pada brief.

## 2. Struktur slide

- **Slide 1 (hook):** kalimat tanya atau pernyataan yang menyentil audiens. **Tanpa logo dan tanpa judul formal.** Butuh template `hook-text` baru di brand kit (task E5.6); sebelum template itu ada, slide 1 memakai template teks yang tersedia dan aturan R-HOOK tetap diperiksa.
- **Slide tengah:** isi bersumber, tetap singkat dan padat (batas karakter template berlaku).
- **Slide terakhir (CTA):** wajib salah satu dari tipe CTA di bawah.
- Aturan lama tetap berlaku: R-WAKTU, R-SUMBER, R-VARIAN, R-KELUARGA, R-JUMLAH, R-EMFASIS, R-FAKTA, R-SUMBER-FAKTA, R-ASET, R-VISUAL.

## 3. Tipe CTA yang diizinkan

| `ctaType` | Contoh | Syarat |
| --- | --- | --- |
| `ab_choice` | "Tim A atau Tim B? Tulis A/B di komentar." | Kedua pilihan tertulis jelas |
| `question` | "Tugas apa yang masih kamu kerjakan manual?" | Pertanyaan terbuka yang bisa dijawab satu kalimat |
| `save_share` | "Simpan buat nanti, kirim ke teman yang masih manual." | Hanya sebagai CTA cadangan |
| `keyword_link` | "Komen KATA buat dapat link." | **DILARANG** sampai owner memutuskan mekanisme pemenuhan (OWNER-QUEUE O-011). Janji tanpa pemenuhan merusak kepercayaan. |

## 4. Aturan baru untuk katalog (`scripts/quality-rules.mjs`)

- `R-ANGLE` (copywriter, kode): `contentMeta.angleType` ada dan salah satu dari tiga angle; angle `tribalism` memuat dua nama tools; `hot_take` memuat label opini; `job_threat` tidak memuat angka tanpa sumber pada slide yang sama.
- `R-HOOK` (copywriter, kode): slide 1 berupa kalimat tanya atau pernyataan; tidak memuat nama media/judul berita formal; tidak diawali "Berita"/"Update".
- `R-CTA` (copywriter, kode): slide terakhir sesuai salah satu `ctaType` yang diizinkan; `keyword_link` ditolak selama pengaturan `ctaKeywordEnabled` bernilai false.
- `R-KLAIM` (QA, llm): angle provokatif tidak boleh melewati batas fakta; QA menilai setelah semua cek kode lolos.
- Menambah ID ke katalog mewajibkan ID itu tercantum di `copywriter.md`, `designer.md`, dan `qa.md` (test katalog memeriksa ini).

## 5. Metadata konten (`contentMeta` di `carousel.json`)

```json
{
  "contentMeta": {
    "angle": "tribalism | job_threat | hot_take",
    "hookType": "question | statement | contrast",
    "ctaType": "ab_choice | question | save_share",
    "topic": "slug topik singkat",
    "productTag": null
  }
}
```

`productTag` diisi hanya bila konten sengaja menguji minat pada kandidat produk. Metadata inilah yang dipakai digest engagement untuk membandingkan angle, hook, dan CTA.

## 6. Pagar kejujuran (tidak boleh dikalahkan oleh engagement)

1. Tidak ada klaim tanpa sumber (R-SUMBER-FAKTA berlaku untuk ketiga angle).
2. Opini diberi label opini. Fakta tidak dibingkai sebagai opini, opini tidak dibingkai sebagai fakta.
3. Tidak ada angka karangan, termasuk angka "telemetri" atau pemakaian; hanya data yang tercatat sistem.
4. Tidak menyerang individu dan tidak memakai bahasa yang merendahkan kelompok.
5. Bila ragu, angle yang lebih aman dipilih (tribalism dengan kriteria jelas).

## 7. Eksperimen dan pembacaan data

- Dua minggu pertama: angle berputar (tribalism, job_threat, hot_take) agar tiap angle punya sampel.
- Bobot hasil belajar dipakai hanya setelah tiap kelompok punya n ≥ 5 posting; sebelum itu digest menulis "belum cukup data".
- Porsi eksplorasi tetap 30%: sebagian konten tetap memakai angle/hook yang bobotnya rendah, supaya sistem tidak terjebak.
- Angle yang sama tidak dipakai lebih dari 2 kali beruntun.
