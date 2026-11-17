# Video MP4 Mega Class (HyperFrames)

Video Editor Mega tetap hanya menulis `storyboard.json`. KODE memvalidasi, lalu merender. Jalur MP4 memakai HyperFrames (HTML + GSAP, dirender Chrome) dan memeriksa frame hasilnya.
Model apa pun (Claude, Gemini, ChatGPT) membaca aturan yang sama dari `divisions/megaclassdigital/skills/` (`video-quality`, `hyperframes-suite`, `storytelling-short`).

## Perintah

```bash
# 1. cek lingkungan (satu perintah perbaikan per kekurangan)
node scripts/megaclass/video-doctor.mjs

# 2. storyboard -> proyek HyperFrames 9:16 -> MP4 -> pemeriksaan frame
node scripts/megaclass/hf-compose.mjs --storyboard fixtures/megaclass/storyboard.json --brief fixtures/megaclass/brief.json --name tes-916 --quality draft

# 3. render proyek HyperFrames buatan sendiri (mis. 16:9) + pemeriksaan frame
node scripts/megaclass/hf-render.mjs D:/Video-Agent/video-tes-169/demo --out ../out-169.mp4
```

Hasil ada di `D:\Video-Agent\video-<nama>\` (MP4, `hf/_cek/contact-sheet.png`, `hf/_log/`). Folder repo dan `D:\AI-Memory` tidak dipakai untuk keluaran.

## Menyalakan di pipeline Mega
`MEGA_VIDEO_ENGINE=hyperframes` (opsional `MEGA_VIDEO_QUALITY=draft|standard|high`) pada proses orkestrator: setelah render WebM lolos, MP4 dibuat dan disalin ke `render/<id>-9x16.mp4`. Gagal = peringatan, WebM tetap sah. Bawaan: nyala untuk video-faceless (MEGA_VIDEO_ENGINE=off untuk mematikan).

## Pengaman
- Satu render pada satu waktu (`D:\Video-Agent\render.lock`); RAM kosong < 1 GB dilaporkan doctor sebagai peringatan.
- ffmpeg dicari di PATH lalu di folder WinGet; Chrome sistem dipakai (`HYPERFRAMES_BROWSER_PATH`), tidak mengunduh Chromium.
- gsap di-inline dari `D:\Video-Agent\vendor` (sekali unduh) sehingga render tidak bergantung internet.
- Kunci API (ElevenLabs, Higgsfield) hanya dibaca dari environment / `.env` dan tidak pernah dicetak; fitur berbayar tidak dipanggil otomatis.
- Pemeriksaan frame: durasi dan resolusi (ffprobe), kecerahan per detik (bukan hitam), freeze, dan contact sheet PNG untuk dilihat mata.

## Belum teruji
- Skill `video-use` (butuh venv Python + paket), `generate-footage`, narasi ElevenLabs, klip Higgsfield: belum dijalankan.
- 16:9 hanya diuji dengan komposisi tulisan tangan; renderer adegan Mega (scene-page) berukuran tetap 1080x1920.
- Model non-Claude membaca skill, tetapi mutu storyboard hasil mereka belum dibandingkan.
- Waktu render di laptop ini lambat (draft 10 dtk 16:9 = 2m21s).
