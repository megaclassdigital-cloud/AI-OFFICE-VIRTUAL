# Prompt untuk LLM lain: desain karakter talent Mega Class (SVG berlapis)

Salin seluruh blok di bawah ke LLM yang membuat desain. Ganti bagian `[...]` sesuai karakter. Jalankan sekali per karakter (cowok dan cewek).
Hasilnya simpan di folder ini sebagai `cowok.svg` dan `cewek.svg` (plus `cowok.json` dan `cewek.json` bila diminta di bawah), lalu beri tahu agen.

```
Kamu ilustrator vektor dan teknisi rigging 2D. Buat SATU karakter kartun 2D tampak depan sebagai berkas SVG berlapis yang siap dianimasikan oleh kode (GSAP). Keluarkan KODE SVG LENGKAP dalam satu blok kode, bukan gambar raster, bukan penjelasan panjang.

KARAKTER
- Nama/peran: [Rafi, cowok, host konten edukasi bisnis digital] / [Nadia, cewek, ...]
- Usia tampak: 22-28. Gaya: kartun datar (flat vector) bersih, bentuk membulat, kontur tipis, ekspresif, ramah, profesional.
- Pakaian: hoodie biru dengan tali, patch kotak bertuliskan "MC" di dada kiri (huruf putih, latar navy), klip mikrofon kecil di kerah.
- Rambut: [pendek hitam, poni samping] / [panjang cokelat tua, belahan samping].
- Kulit: [sawo muda]. Tanpa kacamata/topi.
- Palet (WAJIB lewat variabel CSS pada atribut fill/stroke, jangan hardcode):
  --hoodie:#1d4ed8  --hoodieGelap:#1e3a8a  --trim:#22d3ee  --kulit:#f2bf95  --kulitGelap:#dca274  --rambut:#17171c  --bibir:#b05a4a
  Definisikan nilai bawaannya di <style> dalam SVG (:root{...}) sehingga file tetap tampil bila dibuka sendiri.

KANVAS
- viewBox="0 0 560 520", tanpa atribut width/height tetap. Karakter dipotong di pinggang (badan melewati tepi bawah).
- Kepala di tengah atas: pusat wajah sekitar (280,190), lebar wajah sekitar 210, tinggi sekitar 250. Garis bahu (ujung luar bahu) sekitar y=408 pada x=102 dan x=458. Leher sekitar x 238..322.
- Latar TRANSPARAN. Jangan menggambar studio/latar.

STRUKTUR LAYER (urutan gambar dari belakang ke depan). Tiap bagian = satu <g> dengan id PERSIS seperti ini:
1. id="torso"       badan + hoodie + leher + tali + patch MC + klip mikrofon. TANPA lengan.
2. id="hairBack"    rambut belakang (kosong bila tidak ada).
3. id="armL" dan id="armR"  (lengan kiri/kanan dari sudut pandang PENONTON; armL di sisi kiri layar). Masing-masing berisi, bersarang:
     <g id="upL">   lengan atas (lengan hoodie), titik pivot bahu = (0,0) lokal
       <g id="foL" transform="translate(0 96)">   lengan bawah + manset, pivot siku = (0,0) lokal
         <g id="hdL" transform="translate(0 100)">  tangan, pivot pergelangan = (0,0) lokal
   Lengan digambar LURUS KE BAWAH (pose istirahat), segmen atas 96 satuan, segmen bawah 100 satuan sampai pusat tangan. Hanya `translate` yang boleh dipakai pada ketiga grup ini; TANPA rotate/scale/matrix. Bahu dan siku harus berujung bulat (lingkaran) agar tetap menyatu saat diputar. Bagian atas lengan atas harus menyatu mulus dengan garis bahu torso (tanpa punuk yang menonjol di atas garis bahu).
   Tempatkan armL pada translate(112 420) dan armR pada translate(448 420) (pivot bahu).
4. id="headg"       kepala: wajah, telinga, hidung, pipi. TANPA rambut, alis, mata, mulut (itu layer terpisah di bawah, tetapi masih di dalam headg).
   Di DALAM headg, berurutan:
   - id="hairFront" rambut depan
   - id="browLw" > id="browL"  (alis kiri), id="browRw" > id="browR" (alis kanan). Alis = path dengan stroke, bisa digerakkan naik/turun/miring.
   - Mata kiri: <g transform="translate(232 192)"><g id="eyeLm"><g id="eyeL"> bola mata putih + <g id="pupL"> pupil+kilau </g></g></g></g>
     Mata kanan: sama dengan id eyeRm / eyeR / pupR, pusat translate(328 192). Pupil harus bisa bergeser (tetap di dalam bola mata).
   - id="smile"  mulut tertutup: garis senyum lengkung, pusat (0,0) lokal pada translate(280 262).
   - id="mouth"  mulut TERBUKA (atur opacity="0" bawaan), pada translate(280 262): satu bentuk bibir utuh: rongga gelap, gigi atas, lidah, di-clip DI DALAM rongga (clipPath), dengan kontur bibir mengelilingi seluruh rongga. Tidak boleh ada garis senyum melintang di atas mulut terbuka. Tinggi mulut terbuka maksimal sekitar 54, lebar sekitar 72; saat dikecilkan secara vertikal (scaleY 0.3-1, origin atas) harus tetap terlihat wajar.

VARIAN TANGAN (di dalam masing-masing hdL / hdR, tampilkan hanya satu lewat opacity; bawaan = rileks)
  id="hdL_rileks"   tangan rileks, jari melengkung ke bawah (ada garis pemisah jari), jempol di sisi dalam.
  id="hdL_terbuka"  telapak terbuka, 4 jari merenggang + jempol (untuk gestur "menjelaskan").
  id="hdL_tunjuk"   jari telunjuk menunjuk ke arah lengan bawah, jempol terlihat, tiga jari lain tergenggam. JANGAN satu jari tegak di tengah (jangan menyerupai gestur kasar); telunjuk sedikit miring dan bergeser ke sisi jempol.
  id="hdL_kepal"    kepalan untuk penekanan.
  Kembaran kanan: hdR_rileks, hdR_terbuka, hdR_tunjuk, hdR_kepal (cermin, jempol di sisi dalam).
  Semua varian berpusat pada pergelangan = (0,0) lokal dan berukuran sekitar 52 x 56 satuan.

VARIAN EKSPRESI (opsional tetapi sangat diharapkan; grup terpisah, opacity="0" bawaan, bentuk sama posisi sama)
  alis:  id="browL_kaget"  id="browR_kaget"  (naik tinggi),  id="browL_serius"  id="browR_serius"  (menukik ke dalam),  id="browL_mikir"  id="browR_mikir"  (kiri naik, kanan turun).
  mata:  id="eyeL_senyum" id="eyeR_senyum" (menyipit melengkung),  id="eyeL_kaget" id="eyeR_kaget" (membesar).
  mulut: id="smile_lebar" (senyum lebar bergigi),  id="mouth_o" (bentuk "O").

LARANGAN KERAS
- Jangan gabungkan lengan ke torso; jangan gabungkan alis/mata/mulut ke wajah (harus layer terpisah dengan id di atas).
- Jangan pakai gambar raster tertanam (<image>), <filter> (blur/shadow), <foreignObject>, animasi SMIL/CSS, <script>, atau font eksternal. Teks hanya "MC" pada patch (font-family="Manrope", font-weight 800); boleh diganti path.
- Jangan pakai gradien dengan gradientUnits objectBoundingBox pada lengan/tangan (tiap segmen jadi beda warna). Warna datar atau gradien userSpaceOnUse yang sama untuk lengan dan torso.
- Jangan pakai transform selain translate pada grup pivot (upL, foL, hdL, armL dan kembarannya). Boleh pada elemen anak lain.
- Satu id tidak boleh dipakai dua kali. Jangan ubah nama id.
- Jangan menggambar jari lebih/kurang dari anatomi biasa.

KELUARAN (dua bagian)
A) Satu blok kode ```svg dengan SVG lengkap.
B) Satu blok kode ```json manifest, contoh:
{
  "karakter": "cowok",
  "viewBox": "0 0 560 520",
  "pivot": { "bahuL": [112,420], "bahuR": [448,420], "sikuPanjang": 96, "tanganPanjang": 100 },
  "wajah": { "pusat": [280,190], "mata": { "L": [232,192], "R": [328,192] }, "mulut": [280,262] },
  "catatan": "hal yang saya (LLM) ubah dari spesifikasi, bila ada"
}
Sebelum menjawab, periksa sendiri daftar ini dan hanya keluarkan bila semuanya terpenuhi: (1) semua id wajib ada dan unik, (2) lengan lurus ke bawah dengan hanya translate, (3) mulut terbuka satu bentuk utuh, (4) varian tangan lengkap, (5) tidak ada raster/filter/script, (6) warna memakai var(--...).
```

## Catatan untuk Anda
- Kalau LLM lain hanya bisa gambar (PNG), minta: "sprite per bagian, latar transparan, satu berkas per bagian dengan nama persis seperti id di atas, ditambah manifest.json koordinat pivot". Agen tetap bisa memakainya, tetapi hasil SVG lebih tajam di video 1080x1920.
- Setelah berkas ada di folder ini, agen memeriksa struktur dengan kode (id lengkap, pivot, tidak ada filter/raster), merender semua pose dan ekspresi, lalu menilainya sebelum dipakai pipeline. Rig bawaan tetap menjadi cadangan.
