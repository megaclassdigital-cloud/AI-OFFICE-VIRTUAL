---
name: aturan-divisi
description: Peta tunggal aturan divisi Mega Class Digital (urutan kuasa, siapa memegang apa, aturan wajib owner, protokol menambah aturan) supaya semua agen memakai SATU konteks dan tidak saling bertentangan. Dibaca semua agen.
---

# Satu konteks, satu aturan (Mega Class Digital)

Semua agen (Manager, Researcher, Scriptwriter, Video Editor, Designer, QA) bekerja pada konten yang SAMA dan melewati aturan yang SAMA. Dokumen ini adalah peta; rincian ada di skill yang ditunjuk.

## 1. Urutan kuasa (bila dua aturan bertabrakan, yang di atas menang)
1. **Keputusan owner** (catatan owner di `owner-notes.jsonl`, keputusan approve/revisi). Hanya owner yang mengubah ini.
2. **Pemeriksa KODE** (`checks.mjs`, `slop-check.mjs`, `storyboard-checks.mjs`, gerbang publikasi). Kode adalah satu-satunya yang menentukan lolos atau ditolak; LLM tidak memegang otoritas atas approval, angka, URL, dan render.
3. **Skill bersama** (di bawah). Semua peran membaca yang sama.
4. **Dokumen peran** (`agents/*.md`). Detail kerja per peran; tidak boleh bertentangan dengan butir 1 sampai 3.

## 2. Skill bersama (semua peran wajib kenal)
| Skill | Isinya | Ditegakkan kode? |
|---|---|---|
| `pelajaran-kegagalan` | insiden nyata L1..L17 + larangan per peran | sebagian |
| `bahasa-audiens` | bahasa yang dipahami pemilik usaha, "kamu", padanan istilah, boleh/jangan | ya (AUDIENCE_TELLS, sapaan campur) |
| `anti-slop-design` | tanda "buatan AI" pada desain + audit mandiri | sebagian (copy generik, emoji) |
| `poster-referensi` | pola poster komersial putih-biru (single-design) | ya (posterCopyErrors) |
| `talent-studio` | format video talent 2D (cowok, cewek, stickman drama, mograf) | ya |
Catatan kegagalan otomatis: `reports/megaclass/KEGAGALAN-AGEN.md` (dari `failure-log.jsonl`). Baca sebelum menulis; jangan mengulang pola yang tercatat.

## 3. Aliran copy: satu suara dari awal sampai akhir
- **Manager** menentukan sudut, funnel, segmen, CTA, dan platform: **satu konten diunggah ke SEMUA platform** (tidak ada versi per platform).
- **Scriptwriter** adalah satu-satunya pemilik copy (hook, cerita, narasi, caption). Bahasa mengikuti `bahasa-audiens`.
- **Video Editor dan Designer** MENERUSKAN copy brief; mereka memilih bentuk (adegan, template, hero), bukan menulis klaim baru. Judul poster bertolak dari `hook`.
- **QA** menilai dengan mata atas hasil render memakai daftar yang sama (bahasa audiens, anti-slop, kegagalan tercatat) dan menolak dengan alasan spesifik.
- Satu sapaan ("kamu"), satu nada (profesional, hangat, konkret), satu palet (putih, biru royal, cyan, kuning aksen, navy).

## 4. Aturan wajib dari owner (jangan diubah agen)
- Konten menunggu approval owner; approval tidak menghentikan perencanaan konten baru.
- **Satu konten diunggah ke semua platform.** `single-design` = **poster komersial** (layout `putih`).
- Konsep marketing agresif: gaya edukasi memakai jembatan masalah ke sistem ("Inilah pentingnya <sistem>" atau padanan "Karena itu/Makanya/Itulah kenapa", divariasikan) dan CTA follow + like + komen dengan alasan khusus tiap konten (pertanyaan atau pilihan A/B, bukan keyword). Kata-katanya variatif per konten; jangan menyalin contoh di dokumen.
- Fakta/angka hanya dari sumber yang dibuka; tidak ada bukti nyata berarti tidak ada slide bukti; tidak ada "fiktif" sebagai bukti.
- Tidak ada posting otomatis tanpa gerbang publikasi.

## 5. Protokol menambah atau mengubah aturan (agar tidak berantakan)
Setiap aturan baru wajib masuk di TIGA tempat sekaligus, plus tes:
1. **Kode** (pemeriksa yang menolak) bila bisa dicek mesin;
2. **Skill bersama** yang relevan (satu sumber kebenaran, bukan disalin ke banyak dokumen peran);
3. **Dokumen peran** hanya berisi penunjuk ke skill (jangan menyalin teks aturan; salinan menyimpang dan jadi bertentangan);
4. **Tes** di `tests/` (termasuk `megaclass-konsisten.test.mjs` yang menjaga dokumen peran selaras).
Contoh dalam dokumen TIDAK BOLEH memuat frasa yang dilarang; agen menyalin contoh mentah-mentah (insiden L16: contoh CTA di instruksi Scriptwriter disalin ke hampir semua konten).
