---
name: dunia-3d
description: Menyutradarai adegan "dunia" 3D (karakter, kantor, benda, kamera, efek) seperti reel Anatomi Benda. Gerak 3D HARUS menjelaskan isi caption, bukan hiasan.
---

# Adegan "dunia" (3D sungguhan, bukan mockup UI)

Referensi gaya: reel Anatomi Benda. Satu dunia 3D berlanjut antar adegan; kamera bergerak (dorong, orbit, geser); benda DIPOTONG/DIBUKA/DIISI untuk menjelaskan cara kerja; teks besar kata-demi-kata di tengah bawah. TIDAK ada ilustrasi layar aplikasi/UI sebagai visual utama. Latar adalah dunia 3D itu sendiri (ruangan, langit, panggung), bukan gradasi datar.

## Prinsip sutradara (wajib)
1. **Setiap benda dan aksi harus menjelaskan caption adegan itu.** Tanya: "kalau caption dihapus, apakah gambar tetap menceritakan ide ini?" Jika tidak, ubah aktor/benda/efek.
2. **Satu ide per adegan:** satu aksi aktor + satu efek utama + satu gerak kamera. Jangan menumpuk semua efek.
3. **Rangkai cerita lintas adegan (3 babak):** masalah (kacau, aktor `panik`/`berpikir`, efek `kertas`) → proses (aktor `jalan`/`tunjuk`, efek `rapikan`/`aliran`/`panah`) → hasil (aktor `rayakan`, benda `grafik`, efek `sorot`). Aktor dan ruangan yang sama boleh dipakai ulang antar adegan dengan id yang sama.
4. **Hook (adegan 1) = masalah yang terlihat**, mis. kertas melayang di atas orang yang panik, bukan judul teks.
5. Variasikan `set` dan `cam.mode` antar adegan; jangan 3 adegan berurutan dengan kamera sama.
6. Label benda (`label`) maks 18 karakter, kata benda singkat. Tanpa angka kecuali dari brief.

## Kosakata (dicek kode; di luar daftar = ditolak)
`data` adegan dunia:
```
set:   "kantor" (ruangan + jendela + rak) | "studio" (panggung gelap untuk diagram/hasil) | "luar" (langit, rumput, pohon)
cam:   { mode: orbit|dorong|geser|atas|rendah, fokus: <id>|"tengah"|[x,z], jarak: 3-12 (bawaan 6.8), jarak2?, dari?: derajat, ke?: derajat, tinggi?: 0.5-9 }
         orbit = mengitari fokus dari -> ke derajat; dorong = mendekat (jarak -> jarak2); geser = bergerak ke samping; atas = dari atas; rendah = sudut rendah heroik
aktor: [{ id, peran: pria|wanita|robot, baju?: biru|merah|hijau|kuning|ungu|oranye|putih|abu|hitam, kulit?, rambut?, di:[x,z], hadap?: derajat,
          aksi: [{ t: detik, a: diam|jalan|lambai|tunjuk|ketik|duduk|berpikir|panik|rayakan, ke?:[x,z] (wajib untuk jalan), hadap? }] }]   (maks 3 aktor, maks 6 aksi per aktor, urut menurut t)
benda: [{ id, jenis: meja|kursi|laptop|monitor|rak|lemari|server|papan|tanaman|kotak|tumpukan|kopi|grafik,
          di:[x,z] atau pada:<id benda lain> (+ geser:[x,z]), putar?: derajat, label?: teks, nilai?: [angka 5-100, 2-4 buah] (khusus grafik) }]   (maks 12)
efek:  [{ t: detik, sampai?: detik, jenis: kertas|rapikan|aliran|panah|sorot|tumbuh, target?: <id>, dari?: <id>, ke?: <id>, n?: 4-36 }]   (maks 5)
         kertas  = lembaran melayang mengitari target (informasi berantakan)  [target]
         rapikan = lembaran terbang masuk ke lemari/server/kotak, laci terbuka  [ke wajib]
         aliran  = partikel data mengalir dari satu benda ke benda lain  [dari, ke wajib]
         panah   = panah kuning memantul di atas benda  [target wajib]
         sorot   = cincin sorot di lantai di bawah benda  [target wajib]
         tumbuh  = menetapkan waktu mulai batang pada benda "grafik" (bawaan 0.4 dtk)
```
Koordinat: meter. **Area aman layar potret: x -1.6..1.6, z -4..1.5** (di luar itu tokoh terpotong tepi layar) (z negatif = ke arah dinding belakang; kamera ada di sisi z positif). Tinggi manusia ≈1.7 m; meja 1.7 m lebar. Letakkan aktor/benda utama dekat x=0 agar tidak keluar frame.
Aktor duduk: pakai `kursi` di posisi yang sama dengan aktor (kursi `putar: 180` agar sandaran di belakang aktor yang menghadap `hadap: 180`), aksi `ketik`/`duduk`.
Aktor berhadapan dengan kamera: `hadap: 0`; membelakangi kamera/menghadap dinding: `hadap: 180`.

## Contoh (cerita 3 adegan)
Adegan masalah:
```json
{"type":"dunia","seconds":4,"caption":"Informasi bisnis kamu tersebar di mana-mana?","highlight":["tersebar"],"transition":"cut","sfx":[{"name":"riser","at":0.5}],
 "data":{"set":"kantor","cam":{"mode":"dorong","fokus":"budi","jarak":8,"dari":-20},
  "benda":[{"id":"meja","jenis":"meja","di":[0,-1.2],"label":"Kantor Berantakan"},{"id":"lap","jenis":"laptop","pada":"meja"},{"id":"kursi","jenis":"kursi","di":[0,-0.4],"putar":180}],
  "aktor":[{"id":"budi","peran":"pria","di":[0,-0.4],"hadap":180,"aksi":[{"t":0,"a":"ketik"},{"t":1.5,"a":"panik"}]}],
  "efek":[{"t":0.5,"jenis":"kertas","target":"budi","n":24}]}}
```
Adegan proses:
```json
{"type":"dunia","seconds":5,"caption":"Semua dokumen masuk ke satu sistem terpusat.","transition":"cut","sfx":[{"name":"whoosh","at":0.2},{"name":"ding","at":3}],
 "data":{"set":"kantor","cam":{"mode":"orbit","fokus":"lemari","jarak":7,"dari":-30,"ke":10},
  "benda":[{"id":"lemari","jenis":"lemari","di":[1.6,-2.6],"label":"Arsip Pusat"},{"id":"server","jenis":"server","di":[-1.2,-3],"label":"Server"}],
  "aktor":[{"id":"sari","peran":"wanita","di":[-1.5,0.5],"aksi":[{"t":0,"a":"jalan","ke":[0.6,-1.4]},{"t":2.5,"a":"tunjuk"}]}],
  "efek":[{"t":0.2,"jenis":"rapikan","ke":"lemari","n":16},{"t":3,"jenis":"aliran","dari":"lemari","ke":"server"},{"t":3.2,"jenis":"panah","target":"lemari"}]}}
```
Adegan hasil:
```json
{"type":"dunia","seconds":4,"caption":"Hasilnya pencarian instan dan tim lebih efisien.","transition":"cut",
 "data":{"set":"studio","cam":{"mode":"orbit","fokus":"tengah","jarak":7,"dari":-35,"ke":15},
  "benda":[{"id":"gf","jenis":"grafik","di":[0,0],"nilai":[30,65,95],"label":"Hasil"}],
  "aktor":[{"id":"ro","peran":"robot","baju":"hijau","di":[1.8,0.6],"hadap":-30,"aksi":[{"t":0,"a":"diam"},{"t":1.5,"a":"rayakan"}]}],
  "efek":[{"t":0.5,"jenis":"sorot","target":"gf"}]}}
```
Tipe adegan lama (hook/angka/alur/ikon/cta/iso/kubus3d) tetap boleh untuk penekanan singkat (mis. angka besar), tetapi badan video harus didominasi adegan "dunia".
