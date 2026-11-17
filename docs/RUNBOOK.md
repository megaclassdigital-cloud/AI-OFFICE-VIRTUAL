# RUNBOOK — AI Agent Office (EdukasiAI)

Untuk owner (Farrel), PowerShell di Windows, folder repo `D:\AI-Memory\AI-Agent-Office`.
Penanda: **[teruji]** = perintah sudah dijalankan atau diuji di proyek ini; **[belum teruji]** = ditulis dari desain/kode, belum dijalankan pada kondisi nyata.

Aturan emas: agent tidak pernah memutuskan approve, tidak memposting, dan tidak punya token owner. Semua keputusan di bawah dijalankan **oleh Anda**.

## 1. Menyalakan dan mematikan

```powershell
.\scripts\start-paperclip.ps1            # nyalakan (detached)        [teruji]
.\scripts\start-paperclip.ps1 -Status    # cek hidup/mati             [teruji]
.\scripts\start-paperclip.ps1 -Stop      # matikan                    [teruji]
```

- Paperclip di **http://127.0.0.1:3177** (bukan 3100; itu milik ERP-KIOS). Tidak auto-start setelah reboot; nyalakan manual.
- Jangan mematikan proses Node milik ERP-KIOS atau JARVIS; kenali Paperclip lewat port 3177 (`-Stop` sudah melakukannya).
- Cek kesehatan cepat tanpa menjalankan agent: `node scripts/smoke-test.mjs` (37 cek) **[teruji]**.
- Log server: `workspace\paperclip-server.out.log` dan `.err.log`.

Tampilan:

```powershell
npm run console    # Office Console (read-only): http://127.0.0.1:3180   [teruji]
npm run office     # Office View (kantor virtual): http://127.0.0.1:3190 [teruji]
```

## 2. Memasang atau memperbarui division

Setelah mengubah instruksi agent di `divisions\edukasiai\`:

```powershell
node scripts\install-division.mjs         # idempoten: 5 agent, 1 company     [teruji]
node scripts\install-division.mjs --dry-run
```

Menjalankannya berulang tidak membuat agent atau company ganda (terbukti di `docs/evidence/H3.3/install-idempotent.txt`).

## 3. Sekali saja: membuat token owner

```powershell
node scripts\owner-approval.mjs init      # membuat AAO_OWNER_TOKEN di .env   [teruji]
```

- `.env` tidak di-commit. **Jangan bagikan** token ini dan jangan taruh di chat.
- Token menandatangani setiap keputusan Anda (HMAC). Tanpa token, tidak ada keputusan yang dianggap sah.
- **Peringatan terbuka (FIX-G2-01b):** belum terbukti agent `codex_local` tidak bisa membaca `.env`. Sebelum menjalankan agent LLM nyata, putuskan lokasi token di luar jangkauan agent (lihat `reports/review/G2-review.md`).

## 4. Menjalankan satu carousel

Alur penuh agent LLM nyata **belum terbukti** (E1.2, menunggu keputusan O-004 di `loop/OWNER-QUEUE.md`). Orkestrasi antar-agent juga belum ada: setelah satu agent selesai, issue belum otomatis pindah ke agent berikutnya. Sampai itu selesai, jalankan satu tahap per run dari UI Paperclip secara manual. **[belum teruji dengan agent nyata]**

Batas pemakaian per agent per hari ada di `divisions\edukasiai\limits.json` (default 6 run dan 60 menit); agent yang mencapai batas dipause otomatis oleh guard.

## 5. Meninjau, approve, reject

Paket yang siap ditinjau berstatus **in_review** dan punya dokumen `handoff`. Lihat:
- teks: dokumen `carousel` pada issue (UI Paperclip atau Office Console);
- gambar: `workspace\issues\<issueId>\render\slide-NN.png` dan `contact-sheet.png`.

Keputusan (hanya jika issue in_review, ada `handoff` dari QA, dan isi paket tidak berubah sejak handoff):

```powershell
node scripts\owner-decide.mjs approve --issue <issueId>                    # [teruji dengan klien tiruan]
node scripts\owner-decide.mjs reject  --issue <issueId> --note "alasan"    # catatan WAJIB; kembali ke Copywriter
```

- Approve menulis record bertanda tangan di `output\approvals\<issueId>\` dan menyetel issue `done`.
- Reject mengembalikan issue ke Copywriter dengan catatan Anda sebagai komentar.
- Bila Paperclip gagal di tengah (komentar/status), jalankan **perintah yang sama lagi**: record yang sama dipakai ulang, tidak ada record ganda.
- **[belum teruji]** terhadap Paperclip nyata: klien HTTP `owner-decide` baru diuji dengan klien tiruan (menunggu issue in_review nyata dari E1.2).

## 6. Menyiapkan paket publikasi

Setelah approve (issue `done`):

```powershell
node scripts\prepare-publication.mjs --issue <issueId>
```

Hasil: `output\edukasiai\<tanggal>-<slug>\` berisi `slide-NN.png`, `slides.md`, `caption.txt`, `sources.md`, `meta.json`. Dijalankan dua kali tetap satu folder **[teruji]**. Penolakan (tanpa approval, hash berubah, issue belum done) tercatat di `output\audit.log`; satu penolakan nyata terdokumentasi di `docs/evidence/H3.3/prepare-refused-live.txt`.

**Posting ke media sosial dilakukan manual oleh Anda.** Tidak ada posting otomatis dan tidak ada `git push` dari proyek ini.

## 7. Memulihkan run yang gagal

1. Lihat penyebab: UI Paperclip (halaman run) atau Office View (karakter di Pojok Bug 🐞).
2. Agent berstatus `error`: pulihkan dengan resume dari UI Paperclip, atau `POST /api/agents/<id>/resume` **[teruji, `scripts/office-live-recover.mjs`]**.
3. Agent dipause oleh guard pemakaian: periksa batas di `limits.json`; resume dari UI setelah Anda yakin.
4. Draf setengah jadi tidak pernah dianggap lolos: QA, handoff, dan approve semuanya dihitung ulang dari isi nyata, jadi cukup jalankan ulang tahap yang gagal.
5. Render gagal: jalankan ulang `render_carousel`; laporan render lama tidak diwarisi (teruji).
6. Isu yang diketahui: satu run nyata gagal `setup_failed` (bash `node -e ...` gagal ±24 detik saat CPU padat). Penyebab belum terbukti; selidiki sebelum E1.2 (`reports/build/U4.L.md`).
7. Jangan menghapus folder output dengan `rmdir`: di Windows bisa gagal `EBUSY`. Kosongkan isinya saja.

## 8. Routine harian dan burn-in

Routine Senin–Jumat 07.00 WIB **dibuat nonaktif**. Pasang (belum aktif), lalu aktifkan saat siap burn-in:

```powershell
node scripts\install-routine.mjs             # pasang, paused + trigger nonaktif   [teruji dengan klien tiruan]
node scripts\install-routine.mjs --enable    # aktifkan (Anda)
node scripts\install-routine.mjs --disable   # matikan lagi
```

Prasyarat sebelum `--enable`: E1.2 lulus, FIX-G2-01b dan FIX-G1-04/05/07/10 selesai, dan Anda siap kuota langganan Codex terpakai tiap pagi. Perilaku `skip_if_active` (pemicu ganda → satu issue) **[belum teruji di server nyata]**.

Laporan KPI mingguan (hanya membaca):

```powershell
node scripts\kpi-report.mjs                  # reports\kpi\kpi-YYYY-Www.md   [teruji]
```

Target MVP: 5 draf/minggu selama 2 minggu berturut-turut. "BELUM ADA DATA" di laporan berarti belum terukur, bukan lulus.

## 9. Upgrade Paperclip dengan aman

Upgrade adalah **task terpisah dengan regression test** (CLAUDE.md aturan 7); jangan `git pull`/upgrade sambil mengerjakan hal lain. **[belum teruji]**

1. Catat versi sekarang (`docs/versions.md`: `paperclipai@2026.1001.0`). Selalu tulis versi eksplisit di perintah `npx`.
2. Hentikan server (`-Stop`), cadangkan folder instance `%USERPROFILE%\.paperclip\instances\default` (termasuk `secrets\master.key`).
3. Naikkan versi di satu tempat (`scripts\start-paperclip.ps1` dan `docs/versions.md`), jalankan server.
4. Regresi: `node scripts\smoke-test.mjs`, `npm test`, `node scripts\install-division.mjs` (harus tetap 5 agent), lalu ulangi AC1.2 bila E1.2 sudah lulus.
5. Bila ada yang gagal: kembalikan versi lama dan cadangan; catat di `loop/DECISIONS.md`. Jangan mengubah kode Paperclip (ADR-0001).

## 10. Keamanan harian

- `npm run secret-scan` memindai berkas dan seluruh riwayat git **[teruji, 0 temuan]**.
- Jangan membuka, mengubah, atau menghapus company `Office Mega Class` (bukan milik loop).
- `master.key` Paperclip hanya terbaca akun Farrel, SYSTEM, Administrators; agent berjalan sebagai akun yang sama (risiko tercatat di `reports/build/H3.2.md`).

## 10b. Menjalankan tes dengan benar

`npm test` memuat tes yang menjalankan Chromium sungguhan (render). Jalankan pada mesin yang tidak sibuk: proses lain yang memakan CPU membuat tes render melewati batas waktu. Pada run bersih (H3.3) satu suite penuh memerlukan sekitar 4 menit. Bila ada kegagalan "timeout" pada `render-tool`, `handoff`, atau `qa-deterministic`, cek beban CPU lebih dulu lalu jalankan ulang file itu saja:

```powershell
npx vitest run testsender-tool.test.mjs
```

## 11. Status proyek dan loop

```powershell
node scripts\loop-status.js        # status dan task berikutnya
```

Item yang menunggu Anda ada di `loop\OWNER-QUEUE.md` (O-002 hapus sisa hook, O-004 izin run LLM nyata, O-005 pasang routine, O-006 sumber tanggal terbit).

## Produksi lewat Manager (satu pintu)

Anda hanya berbicara dengan Manager. Dua cara memberi brief:

1. **Panel Office View** (`npm run office:talk`): ketik/unggah brief lalu klik **▶ Mulai produksi**, atau tulis arahan biasa lalu **Kirim** (percakapan).
2. **Folder lokal:** taruh file `.md`/`.txt` di `workspace\inbox\`.

Jalankan orkestrator (terminal terpisah, biarkan hidup): `npm run orchestrator`. Alurnya: brief -> Manager menulis work order JSON
(`workspace\agent\orders\<ID>.json`) -> orkestrator menjalankan Researcher -> Verifier -> Copywriter -> Designer -> QA berurutan ->
paket menunggu approval Anda. Satu job sekaligus; macet/gagal/lewat waktu membuat job `blocked` dengan alasan di komentar issue master.
Failover model Manager (ChatGPT -> Gemini -> Claude): `npm run failover`. Status: `node scripts/orchestrator.mjs --status`, `node scripts/manager-failover.mjs --status`.
Hasil kerja bisa dibuka di panel ("📁 Hasil kerja agent").

## Mega Class Digital (ADR-0007, D-023 s/d D-025)

Company `Mega Class Digital` (prefix MEG) di Paperclip, agen: Manager, Scriptwriter, Designer, Video Editor, QA (semua LLM codex_local; pasang/perbarui dengan `node scripts/install-division.mjs --division megaclassdigital`).

- **Jalur per konten MC-n:** Manager menyusun rencana (kode memvalidasi) -> Scriptwriter (`brief.json`) -> Designer (`design.json`, carousel/desain tunggal) ATAU Video Editor (`storyboard.json`, video faceless) -> KODE merender -> QA (maks 2 putaran) -> menunggu keputusan owner (PIN, di TV Mega Class) -> Publisher.
- **Menyalakan:** `npm run mega:orchestrator` (terminal terpisah) atau buat berkas kosong `workspace\agent\megaclass\autostart` supaya launcher ikut menyalakan orkestrator dan publisher. Status: `npm run mega:status`; rencana publikasi: `npm run mega:publish-plan`.
- **Penerbitan:** dijeda secara bawaan dan saklar live per platform mati. Nyalakan sendiri: `node scripts/megaclass/publish.mjs --resume` lalu `--live tiktok on`. Hanya konten yang di-approve owner dengan hash cocok, jeda minimal 44 jam, maksimal 1 per hari per platform. Video faceless hanya ke TikTok (WebM; Reels butuh MP4).
- **Login platform:** sekali per merek di profil otomatis: `node scripts/autopost/social-login.mjs --brand megaclass --platform tiktok|instagram`. Uji tanpa memposting: `node scripts/megaclass/publish.mjs --dry MC-001 --platform tiktok` (berhenti sebelum Post; unggahan dibuang).
- **Metrik:** `npm run mega:metrics` (TikTok Studio dan post Instagram) menambah `metrics.jsonl`; Manager membaca diagnosis kode saat merencanakan.
- **TV Mega Class:** satu TV di kantor Mega (klik) dengan tab Ringkasan, Semua Konten, Manager, Scriptwriter, Designer, Video Editor, QA, Publikasi. Chat dock: pilih "Manager Mega Class" (dijawab kode; teks bebas dicatat sebagai arahan untuk perencanaan berikutnya).
- **Render contoh tanpa agen:** `node scripts/megaclass/video-scenes.mjs --storyboard fixtures/megaclass/storyboard.json --brief fixtures/megaclass/brief.json --out <folder>`.

### Mega Class: gerbang audio dan jadwal terstruktur (14 Nov 2026)
- **Gerbang audio (kode, orkestrator):** video Mega yang final-nya bukan MP4, tanpa audio, `narrated` bukan true, atau `meanDb` di luar -30..-6 dB tidak boleh ke QA/owner; job kembali ke Video Editor dengan galat berawalan `AUDIO:` dan `SEBAB:`. Sumber: `video-verify.judgeAudio`, `orchestrator.gateRenderAudio`.
- **QA wajib melihat** `talent-sheet.png` (wajah talent besar) dan membaca `render-result.json` bagian `video`.
- **TTS:** `voice.mjs` memutar model Gemini saat 429 (`MEGA_GEMINI_TTS_MODELS`); jangan render uji paralel dengan orkestrator (kunci render).
- **Admin Publikasi:** paket atomik (satu konten ke semua platform yang di-approve, berurutan, tidak boleh disalip), kalender mingguan di `publish-settings.json` (`calendar`: hari 0=Min..6=Sab, jam WIB, kelompok desain/video), urut approve terlama, platform gagal 3x = macet dan dilaporkan. Lihat `publish-core.nextPublication/weekCalendar`; papan di dock Office View.

## Karakter talent dari desain (14 Nov 2026)

- Karakter cowok/cewek kini berasal dari desain SVG di `divisions/megaclassdigital/brand/talent-design/` (`cowok.svg`, `cewek.svg`, JSON pivot, `PROMPT-karakter.md` untuk membuat ulang dengan LLM lain). `studio_bg.svg` (statis) disimpan sebagai cadangan, studio hidup tetap dipakai.
- Renderer (`talent-studio.mjs`) memvalidasi struktur lewat `validateTalentDesign` (id wajib, tanpa raster/filter/skrip, pivot hanya `translate`, viewBox 0 0 560 520). Bila tak lolos atau berkas tak ada, rig bawaan dipakai dan alasannya dicatat di log. Paksa rig bawaan: `MEGA_TALENT_RIG=bawaan`.
- Palet hoodie/trim diambil dari `brand/talent-studio.json` (satu sumber merek); warna kulit/rambut/bibir dari desain.
- Pose tangan memakai varian `hd{L,R}_{rileks,terbuka,tunjuk,kepal}`; ekspresi memakai varian alis/mata/mulut per mood. Sudut pose ada di `POSE` pada skrip halaman; elbow harus tetap di dalam frame dan tangan tak boleh bertemu di tengah dada.
- Caption diturunkan ke `captionTop: 1470` agar tidak menutup tangan.
- Mengganti desain: timpa SVG, jalankan `npx vitest run tests/megaclass-talent.test.mjs`, lalu lihat lembar kontak pose dan ekspresi sebelum dipakai produksi.

## Footage nyata: kartu `tangkapan` (14 Nov 2026)

- Usul owner: footage memakai metode Designer EdukasiAI (browser + screenshot). Agen hanya MENULIS permintaan di storyboard (`broll.kind = tangkapan`, `objek` foto|produk|merek|halaman, `query`/`merek`/`url`); KODE (`scripts/megaclass/footage.mjs`, memakai `captureOne` dari `scripts/capture-asset.mjs`) membuka browser dan mengambil gambar. Maks 2 per video.
- Urutan di `composeAndRender`: cek storyboard -> ambil footage -> narasi (TTS) -> render. Gagal = render gagal dengan galat `FOOTAGE adegan N: ...` yang kembali ke Video Editor (ubah query/objek, atau turunkan jadi `kind: kartu` dengan title sama; itu satu-satunya perubahan jenis kartu yang diizinkan). Tidak ada gambar pengganti. CAPTCHA tidak dilewati.
- Keluaran per video: `D:\Video-Agent\video-<id>\footage\fNN.png` + `footage-manifest.json`. Pemilik dapat menaruh `owner-fNN.png` di folder itu (menang atas pencarian).
- Pencarian gambar menghasilkan thumbnail kecil; kartu menampilkannya maks 1,7x ukuran asli di atas latar buram dari gambar itu sendiri. Sumber ditulis di kartu (host halaman, atau "hasil pencarian gambar").
- Uji cepat: `node` skrip kecil memanggil `ensureFootage` (lihat `tests/megaclass-talent.test.mjs`, bagian footage nyata). Hak cipta tetap milik pemilik gambar; manifest mencatatnya.

### Gerbang tren video dan hemat memori (14 Nov 2026)
- Brief video wajib `tren {rujukan, sumber (https nyata), tanggal (maks 45 hari)}`; dicek `checkBrief` (R-TREN). Scriptwriter mencari tren/format yang sedang naik lewat web; QA menolak bila hook/gaya tidak mencerminkan `rujukan`.
- Chrome otomatis (pencarian gambar/footage/publikasi) memakai flag hemat: tanpa ekstensi/sinkron/jaringan latar, 1 proses renderer, batas heap JS 384 MB.
- Gejala "agen hilang di Office View" + banner merah "Paperclip tidak terhubung" = Paperclip (±1,5 GB) mati/lambat saat RAM bebas < 400 MB. Cek `curl http://127.0.0.1:3177/api/health`; nyalakan `.\scripts\start-paperclip.ps1`. Tutup aplikasi lain yang boros (proses `node server\index.js` di port 9999 pernah menumpuk 100+ `tasklist` menggantung).

## Mode limit model: produksi dikurangi, bukan dipaksa (15 Nov 2026)
Saat Claude (model utama) kena limit, failover turun ke cadangan. Model gratis/lemah menghasilkan keluaran tidak valid, job terblokir, dan pemutus mati 6 jam. Aturan baru (`scripts/capacity-core.mjs`, pembaca `scripts/capacity.mjs`, murni dan dites di `tests/capacity.test.mjs`): lebih baik memproduksi lebih sedikit daripada sampah.
- **normal**: semua agen yang dibutuhkan masih bisa memakai model utama (entri pertama rantai `divisions/<slug>/agent-models.json`).
- **hemat**: model utama sebuah agen terblokir tetapi cadangan KUAT (Claude lain, Gemini berkunci, ChatGPT) ada. Konten baru dibatasi `capacity.hematMaxPerDay` (bawaan 1/hari) dan paralel `hematMaxActive` (1). Yang sudah berjalan diselesaikan dulu. Status gerbang: `hemat-limit`.
- **darurat**: ada agen yang SEMUA model kuatnya terblokir (tinggal model lemah). Konten baru ditahan (`limit-model`, `retryAtMs` = model kuat pertama pulih). Di pipeline Mega, tahap yang berjalan DITAHAN (maks 1 jam sekali, cek ulang) tanpa menambah `attempts`/`invalid`/`limitHits` dan tanpa diblokir; tahap lanjut sendiri saat model kuat pulih.
- Model "lemah" = id/label/model berisi free, nemotron, mimo, glm, lightning, deepseek, gratis; paksa lewat `"tier":"lemah"` atau `"tier":"kuat"` pada entri rantai.
- Berlaku untuk gerbang Mega (`megaclass/autonomy-core.mjs`, agen Scriptwriter/Video Editor/QA), brief otomatis EdukasiAI (`autonomy-core.mjs`, agen Researcher/Verifier/Copywriter/Designer/QA), dan `step()` pipeline Mega. Atur lewat `capacity` di `settings.json` autonomi masing-masing (`daruratHoldsNewContent:false` untuk tetap memaksa mulai). Berkas rantai/state hilang = dianggap normal (gerbang tidak boleh menghentikan produksi karena pemantau rusak).
- Tahap EdukasiAI yang sedang berjalan belum ditahan per tahap (hanya brief baru yang dijaga); pemulihannya masih lewat failover dan percobaan ulang bawaan.

### Tambahan 15 Nov 2026: draf mekanis menggantikan Video Editor, dan UI adaptif
- **Video Editor dilewati saat limit.** Bila model utama Video Editor terblokir (hemat/darurat), tahap LLM itu tidak dibuat; `storyboard-draft.json` buatan KODE disalin jadi `storyboard.json` dan dipakai bila lolos `checkOutput` resmi (terbukti pada data MC-010: 8 adegan, 2 sound tren, 0 galat). Log: `Video Editor dilewati (mode limit)`. Umpan balik QA/owner/render tidak memakai jalur ini (tetap lewat LLM, ditahan bila model kuat habis). Matikan: env `MEGA_DRAFT_FALLBACK=off`.
- **Office View kualitas adaptif** (`apps/office-view/public/office.js`): biaya gambar kanvas diukur; >18 ms turun satu tingkat (lebar kanvas 1440/1000/720 px, 30/20/11 fps), naik lagi hanya bila perkiraan biaya <10 ms dan >90 dtk sejak perubahan terakhir. Tingkat disimpan di `localStorage ov-q`; paksa dengan `?q=0|1|2`.
- **Kunci proses tunggal** (`scripts/heartbeat.mjs`): di Windows PID pemegang kunci harus proses `node`; PID bekas dipakai proses lain (mis. RobloxCrashHandler) tidak lagi memblokir orkestrator.
