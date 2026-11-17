---
name: voice-narration
description: Narasi suara untuk video faceless Mega Class Digital lewat VoiceStudio lokal (gratis, tanpa akun). Dibaca Video Editor agar storyboard cocok dengan suara; KODE yang menghasilkan audio.
---

# Narasi suara (VoiceStudio lokal)

Video Mega Class selalu bersuara. Kamu (Video Editor) TIDAK memanggil API suara dan tidak menulis kode; kamu hanya menulis storyboard yang enak DIBACAKAN. Kode (`scripts/megaclass/voice.mjs`) membacakan `caption` tiap adegan lewat backend VoiceStudio di `http://127.0.0.1:3900` (model lokal, tanpa kunci), mengukur durasi audio dengan ffprobe, lalu menyesuaikan waktu adegan.

## Aturan menulis caption untuk dibacakan
- Caption = naskah yang diucapkan, persis. Satu ide per adegan, kalimat pendek, bahasa lisan Indonesia profesional.
- Ucapan manusia ± 2,5 kata per detik: caption 10 kata butuh ± 4 detik. Aturan "waktu baca" di skill video-quality tetap berlaku (seconds ≥ 0,5 + 0,3 x jumlah kata) dan sudah cukup untuk narasi tempo normal.
- Tulis angka dan singkatan sebagaimana diucapkan (mis. "dua puluh empat jam" bila mudah dibaca TTS; angka di data adegan tetap angka).
- Hindari tanda baca aneh, emoji, URL, dan nomor telepon (kode yang memasang situs/WhatsApp di CTA, tidak dibacakan).
- Hook dibuka dengan pertanyaan atau pernyataan yang mengejutkan dalam 3 detik pertama.

## Pembagian tugas
- Kamu: storyboard.json (adegan, caption, highlight, durasi).
- Kode: sintesis suara per adegan (`narasi-NN.wav`), pengukuran durasi, penggabungan audio ke MP4, pemeriksaan (audio ada, tidak senyap, durasi cocok).
- Tidak ada kloning suara orang lain. Suara bawaan atau yang dipilih owner (`VOICESTUDIO_VOICE`).

## Bila suara belum siap
Backend VoiceStudio belum hidup atau model belum diunduh: kode melaporkan galat yang jelas dan video tetap dirender TANPA suara dengan peringatan; jangan mengarang atau menandai "bersuara". Model hanya diunduh atas izin owner di aplikasi VoiceStudio.

## Referensi
`skills/voicestudio/SKILL.md` milik proyek VoiceStudio (AGPL-3.0): `https://github.com/debpalash/VoiceStudio`. Salinan sumber hanya-baca ada di `D:\Video-Agent\vendor\voicestudio-src`.
