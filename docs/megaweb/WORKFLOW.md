# Mega Web: alur kerja SEO + GEO (kode vs AI)

Divisi: **Mega Web** (Paperclip yang sama, ikut sistem giliran bergantian). Situs: repo `megaclassdigital-cloud/mega-class-digital`.
Prinsip: **kode mengerjakan semua yang deterministik, AI hanya yang butuh penilaian atau bahasa.** LLM tidak memegang otoritas atas status terbit, slug, URL, tanggal, skema, dan penyimpanan.

## Pembagian

| # | Tahap | Dikerjakan | Alasan |
|---|---|---|---|
| 1 | Ambil data Search Console (klik, tayangan, posisi per halaman) | **Kode** | API, angka |
| 2 | Antrean topik: skor dan urutan (celah kata kunci, tayangan tinggi klik rendah, cluster yang belum tertutup) | **Kode** | Rumus, bisa diuji |
| 3 | Cek duplikasi topik terhadap artikel yang ada | **Kode** | Kemiripan token/slug |
| 4 | Pilih sudut pandang dan intent per topik | **AI** (Strategist) | Penilaian |
| 5 | Riset: cari sumber, baca, tarik klaim | **AI** (Researcher) | Pemahaman bahasa |
| 6 | Verifikasi URL sumber (hidup, domain, tanggal terbit) | **Kode** | Fetch + parsing; AI tidak boleh memvalidasi sendiri |
| 7 | Tulis draf (bahasa Indonesia, nada Mega Class) | **AI** (Writer) | Bahasa |
| 8 | **Slug, canonical, nama tautan** | **Kode** | Aturan; tidak perlu AI |
| 9 | Meta title (30-60), meta description (110-160) turunan awal, waktu baca, og:image bawaan | **Kode** (AI hanya menyunting bila gagal cek) | Panjang karakter = aturan |
| 10 | Tautan internal: usul dari kemiripan cluster/kata kunci, sisip di paragraf yang cocok | **Kode** mengusulkan, **AI** memilih kalimat penyisip bila perlu | Kandidat deterministik |
| 11 | Skema (Article, FAQPage, BreadcrumbList) | **Kode** | Dihasilkan situs dari kolom DB (`lib/jsonLd.js`) |
| 12 | Cek SEO (`seoChecks`) dan cek AI-slop (`slop-check`) | **Kode** | Aturan yang sama dengan panel admin |
| 13 | Penilaian mutu: apakah benar-benar membantu pembaca, ada angle sendiri, bukti nyata | **AI** (Editor, model berbeda dari Writer) | Penilaian; hanya memberi catatan, bukan status |
| 14 | Simpan ke database sebagai `draft`/`review`, `ai_generated=true`, `agent_run_id` | **Kode** (`validateAgentDraft`) | Gerbang tulis |
| 15 | **Terbit** | **Owner** (admin) | Gerbang owner; agen tidak punya izin (RLS) |
| 16 | Revalidasi halaman, ping sitemap | **Kode** | Otomatis setelah terbit |
| 17 | Ukur 14/28/90 hari: posisi, klik, tayangan; tandai artikel perlu diperbarui | **Kode** | Angka |
| 18 | Tulis ulang artikel yang menurun | **AI** lewat antrean yang sama | Bahasa |

Hanya tahap 4, 5, 7, 13, 18 memakai AI. Sisanya (14 dari 18) kode.

## Peran agen (skill dari vault, lihat `divisions/marketing/skills/INDEX.json`)

- **Strategist**: content-strategy, marketing-strategy-pmm, marketing-psychology, marketing-demand-acquisition, campaign-analytics, dst.
- **Researcher**: seo-audit, aeo, competitor-alternatives, programmatic-seo, site-architecture.
- **Writer**: copywriting, copy-editing, content-humanizer, content-production, aeo, schema-markup.
- **UX Engineer** (hanya bila diminta, mengubah situs lewat commit): page-cro, form-cro, popup-cro, schema-markup, analytics-tracking, ab-test-setup.

Agen membaca hanya `SKILL.md` yang relevan per tugas (bukan semua), supaya hemat token dan RAM.

## Gerbang

1. Agen hanya `draft`/`review` (RLS + `validateAgentDraft`). Terbit hanya owner.
2. Setiap klaim berangka wajib punya sumber yang lolos verifikasi kode.
3. Lolos `seoChecks` tanpa status "bad" dan `slop-check` sebelum masuk `review`.
4. Batas: 2-3 artikel per minggu, satu artikel per giliran, ikut mode limit model.
5. Pembelajaran kegagalan dicatat ke `pelajaran-kegagalan` seperti divisi lain.

## KPI

1. Kualitas: persen draf yang lolos review owner tanpa tulis ulang besar.
2. Kemampuan marketing: setiap draf memuat intent, funnel, cluster, bukti, dan CTA yang sesuai tahap funnel (dicek kode dari kolom `brief`/`research`).
3. Dampak: tayangan dan posisi di Search Console untuk cluster target, diukur 28 dan 90 hari.

## Divisi Marketing (17 Nov 2026)
Divisi ini dipasang sebagai company Paperclip "Marketing Mega Class Digital" dengan 9 agen (`divisions/marketing/`): Marketing Manager; Researcher Artikel; Copywriter Artikel; Leads Analyst; CS WhatsApp; tim cold reach (Prospek Email Luar Negeri, Prospek LinkedIn, Prospek Maps dan WhatsApp) dan Konsolidator Prospek.
- Definisi dihasilkan oleh `node scripts/marketing/gen-division.mjs` (daftar skill tiap agen diambil dari `skills/INDEX.json`), dipasang dengan `node scripts/install-division.mjs --division marketing`.
- 56 skill terpasang LENGKAP dengan skripnya (59 skrip Python). Agen menjalankan skrip hanya lewat `node scripts/marketing/skill-run.mjs <skill> <skrip.py> [args]` (cek SHA-256, lingkungan bersih tanpa rahasia, batas waktu, log di `workspace/skill-runs/log.jsonl`). Bukti: `node scripts/marketing/skills-selftest.mjs` dan `tests/marketing-skills.test.mjs`.
- Pasang ulang skill: `node scripts/marketing/install-skills.mjs` (idempoten; sumber vault + skill plugin bernama marketing).
- Belum ada orkestrator otomatis untuk divisi ini: agen bekerja saat diberi issue (lewat Manager/Office View).
