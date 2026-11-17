---
name: trend-sound
description: Video Editor Mega Class mencari sound yang sedang tren di TikTok/Instagram Reels, mengunduhnya sebagai backsound, dan menentukan rasio volume terhadap voice over; kode mencampurnya dengan ducking.
---

# Backsound tren (dicari dan dipilih Video Editor)

Tiap video faceless memakai backsound yang sedang naik di platform tujuannya (`platforms` di butir rencana), selaras dengan mood adegan dan funnel (TOFU perhatian, MOFU kepercayaan, BOFU ajakan). Keputusan owner: Video Editor boleh mengunduh sound-nya sendiri dan mengatur rasio volumenya supaya klop dengan voice over.

## Cara kerja
1. **Riset** (pencarian web, hemat token): cari 3-5 sound yang naik pekan ini untuk niche bisnis/edukasi/teknologi. Buka sumber yang benar-benar ada (Creative Center TikTok, daftar tren Reels, tracker tren bertanggal). Jangan mengarang judul. Hindari lirik atau meme yang tidak pantas untuk citra profesional.
2. **Nilai**: mood vs hook, tempo vs irama adegan 4-8 dtk, tabrakan vokal dengan narasi (utamakan instrumental atau potongan tanpa vokal).
3. **Unduh** satu sound terpilih ke `D:\Video-Agent\music\<ID konten>\backsound.<ext>` (folder dibuat sendiri; PowerShell/curl atau yt-dlp bila terpasang). Hanya satu berkas, durasi ≥ durasi video atau bisa diulang. Jangan menyimpan di folder lain; kode menolak berkas di luar `D:\Video-Agent\music`.
4. **Atur rasio** di storyboard (bidang `sound`): `musicVolume` 0,10-0,25 untuk narasi jelas (bawaan 0,16); `startSec` titik mulai musik (bagian reff atau drop yang cocok dengan hook); `duck` true agar musik turun otomatis saat narasi berbunyi.
5. Tulis di `recommendations` sound yang dipakai (+ 2 cadangan bila ada) lengkap dengan `source` dan `checkedAt` supaya owner bisa memasang sound yang sama di aplikasi saat posting bila perlu.

## Peringatan hak cipta (untuk owner)
Sound tren umumnya berhak cipta. Platform bisa membisukan audio atau membatasi jangkauan bila video yang diunggah membawa lagu berlisensi di luar pustaka resminya. Karena itu rekomendasi tetap dicatat dengan sumbernya, dan bila ada pilihan sound tren versi pustaka platform, owner dapat menggantinya saat posting. Jika tidak ada sound yang bisa diverifikasi atau diunduh, isi `fallback` dan jangan memaksa.

## Keluaran di storyboard.json (bidang opsional `sound`)
```json
"sound": {
  "mood": "energik-optimis",
  "bpm": "100-120",
  "file": "D:\\Video-Agent\\music\\MC-003\\backsound.mp3",
  "musicVolume": 0.16,
  "startSec": 12,
  "duck": true,
  "recommendations": [
    { "title": "judul sound", "artist": "artis/pembuat", "platform": "tiktok", "why": "alasan singkat", "source": "URL atau halaman yang dibuka", "checkedAt": "2026-11-12" }
  ],
  "fallback": "musik instrumental bebas royalti, tempo sedang"
}
```
Maksimal 3 rekomendasi; `source` dan `checkedAt` wajib.

## Yang dilakukan kode
Narasi dibuat VoiceStudio per adegan, musik dicampur dengan ducking (sidechain) pada rasio yang kamu tentukan, audio dimux ke MP4 (`-audio.mp4`), lalu diperiksa tidak senyap. Gagal = peringatan; video tetap sah tanpa audio tambahan.
