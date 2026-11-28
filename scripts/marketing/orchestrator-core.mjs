// Logika murni penggerak Marketing: memutuskan tugas berikutnya. Tidak ada I/O di sini (diuji di tests/marketing-orchestrator.test.mjs).
// Prinsip: satu tugas terbuka dalam satu waktu, hanya saat RAM lega, kode yang menentukan giliran (LLM tidak).
// Penanda hasil dibaca KODE; toleran terhadap format markdown (**TOPIK:** ...).
import { parseMeta } from './enrich.mjs';
import { isFailoverError } from '../manager-failover.mjs';
import { ANTI_SLOP_RULES } from './humanize.mjs';
export const TOPIK_RE = /^[\s*#>_`-]*TOPIK:[*_`]*\s*(.{6,200})$/im;
export const DRAF_RE = /DRAF:[*_`]*\s*(\S+)/i;
export const VERIF_RE = /VERIFIKASI:[*_`]*\s*(SELESAI|GAGAL)/i;
export const GUIDE_RE = /^[\s*#>_`-]*ARAHAN\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*:\s*(LARANGAN|ARAHAN)\s*\|\s*scope\s*=\s*(semua|artikel|coldreach)\s*\|\s*RINGKAS\s*:\s*(.{3,500})$/gim;
export const MIN_FREE_MB = 650; // satu run agen CLI butuh sekitar 350 MB; 900 terlalu ketat di mesin 8 GB yang juga dipakai owner
export const MAX_ARTICLES_PER_DAY = 4; // topik per hari (ID + EN = 8 URL; kuota indexing 10/hari, sisa 2 untuk halaman lama). Owner 27 Nov: naikkan.
export const TRANS_RE = /TERJEMAHAN:[*_`]*\s*(\S+\.md)/i;

export const isoWeek = (d) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / 86400000 + 1) / 7)).padStart(2, '0')}`;
};

// state: { weeklyPlan: 'YYYY-Www', day: 'YYYY-MM-DD', articlesToday: n, pendingTopic: string|null }
// ctx: { now: Date, freeMemMB, openIssues: n }
export function decideNext(state, ctx) {
  // Kirim ke admin adalah langkah KODE (tanpa LLM): dahulukan, murah, tidak butuh RAM besar.
  if (state.pendingPush) return { action: 'push', path: state.pendingPush.path, meta: state.pendingPush.meta ?? null };
  if (!(ctx.freeMemMB >= MIN_FREE_MB)) return { action: 'wait', code: 'ram', reason: `RAM bebas ${Math.round(ctx.freeMemMB)} MB < ${MIN_FREE_MB}` };
  if (ctx.openIssues > 0) return { action: 'wait', code: 'sibuk', reason: `${ctx.openIssues} tugas Marketing masih terbuka` };
  if ((ctx.pendingGuidelines ?? []).length > 0) return { action: 'create', task: 'interpret-guidelines', agent: 'Marketing Manager', items: ctx.pendingGuidelines };
  const week = isoWeek(ctx.now);
  const day = ctx.now.toISOString().slice(0, 10);
  const articlesToday = state.day === day ? state.articlesToday ?? 0 : 0;
  if (state.weeklyPlan !== week) return { action: 'create', task: 'weekly-plan', agent: 'Marketing Manager', week };
  // Prioritas owner (17 Nov 2026): pemeliharaan SEO dan strategi website megaclassdigital.com dijamin tiap minggu; prospek dibangun lewat konten dan website dulu.
  if (state.siteAuditWeek !== week) return { action: 'create', task: 'site-audit', agent: 'Researcher Artikel', week };
  // Otoritas (backlink) adalah hambatan utama SEO situs ini: riset calon backlink tiap minggu setelah audit.
  if (state.backlinkWeek !== week) return { action: 'create', task: 'backlink-research', agent: 'Researcher Artikel', week };
  if (state.competitorWeek !== week) return { action: 'create', task: 'competitor-research', agent: 'Researcher Artikel', week };
  // Jalur berkas harus berakhiran .md: nilai rusak (mis. "Artikel") dulu membuat tugas meta-article tanpa draf dan memicu jeda otomatis 3 kegagalan.
  const okPath = (v) => typeof v === 'string' && /\.md$/i.test(v);
  const notes = (p) => (state.draft?.path === p && state.draft.notes ? { notes: state.draft.notes } : {}); // alasan penolakan kode saat kirim
  if (okPath(state.pendingVerify)) return { action: 'create', task: 'verify-article', agent: 'Researcher Artikel', path: state.pendingVerify, ...notes(state.pendingVerify) };
  if (okPath(state.pendingMeta)) return { action: 'create', task: 'meta-article', agent: 'Copywriter Artikel', path: state.pendingMeta, ...notes(state.pendingMeta) };
  if (state.pendingTranslate) return { action: 'create', task: 'translate-article', agent: 'Copywriter Artikel', path: state.pendingTranslate.path, slug: state.pendingTranslate.slug };
  if (state.pendingTopic) return { action: 'create', task: 'write-article', agent: 'Copywriter Artikel', topic: state.pendingTopic };
  if (articlesToday >= MAX_ARTICLES_PER_DAY) return { action: 'wait', code: 'kuota', reason: `kuota artikel harian ${MAX_ARTICLES_PER_DAY} tercapai` };
  return { action: 'create', task: 'research-topic', agent: 'Researcher Artikel' };
}

// Tugas yang tidak tersentuh 2 jam adalah yatim (pelacaknya hilang): jangan sampai memblokir antrean artikel (MAR-323 menahannya 17 jam).
export const STALE_ISSUE_MS = 2 * 3600e3;
export const countOpen = (issues, ignoreId, nowMs) => (issues ?? []).filter((i) => !['done', 'cancelled', 'blocked'].includes(i.status) && i.id !== ignoreId
  && !(nowMs - Date.parse(i.updatedAt ?? i.createdAt) > STALE_ISSUE_MS)).length;

export const PROVIDER_WAIT_MS = 10 * 60_000;
/** Run terakhir tugas ini gagal karena penyedia model (kuota/login/galat server)? Itu urusan failover, bukan kegagalan tugas: tidak dihitung menuju jeda otomatis. */
export function providerFailure(runs, issueId) {
  const r = (runs ?? []).filter((x) => x.contextSnapshot?.issueId === issueId).sort((a, b) => Date.parse(b.startedAt ?? 0) - Date.parse(a.startedAt ?? 0))[0];
  return !!r && ['failed', 'error', 'timed_out'].includes(r.status) && isFailoverError(r.error);
}
export const BACKLINK_RE = /BACKLINK:[*_`]*\s*(\S+\.md)/i;
export const AUDIT_RE =/AUDIT:[*_`]*\s*(\S+\.md)/i;

// Aturan fakta yang juga diperiksa KODE saat kirim (factcheck.mjs). Artikel bisa tayang tanpa dibaca manusia.
export const FACT_RULES = 'ATURAN FAKTA (dicek kode, pelanggaran = draf dikembalikan): dilarang mengarang testimoni, studi kasus, pengalaman klien, atau survei; dilarang menawarkan "audit gratis"; contoh hitungan wajib diawali "Ilustrasi (angka andaian)"; setiap statistik atau persen harus benar-benar tertulis di halaman sumber yang Anda buka dan tautannya ada di kalimat yang sama; jangan menaruh angka di judul bila tidak dibuktikan di isi; semua tautan harus hidup; jangan memakai subjudul "Intro" atau "Pembuka"; minimal 800 kata dan 3 subjudul H2.';
const rejected = (w) => (w.notes ? `\n\nDRAF INI DITOLAK KODE SAAT KIRIM. Perbaiki tepat masalah berikut: ${w.notes}` : '');

export const TASKS = {
  'site-audit': (w) => ({
    title: `Audit SEO dan strategi website Mega Class Digital ${w.week}`,
    description: [
      'Pemeliharaan SEO website https://megaclassdigital.com (situs jasa custom website). Prioritas owner: website dan konten adalah mesin prospek utama sekarang; cold reach hanya pendamping.',
      'LANGKAH: pakai alat browser (node D:/AI-Memory/AI-Agent-Office/scripts/marketing/browse.mjs open <url>) untuk membuka: beranda, /jasa-website, /portfolio, /tentang, /kontak, /artikel dan 2 artikel terbaru, /sitemap.xml, /robots.txt, /llms.txt. BACA saja; jangan mengubah apa pun di situs atau repo.',
      'PERIKSA per halaman: title dan meta description (ada, unik, panjang wajar), satu H1, struktur heading, schema (Organization/Service/Article/FAQ), tautan internal antar halaman dan antar artikel, CTA WhatsApp yang jelas, teks alternatif gambar, kecepatan (catatan kasar), konten tipis, kanibalisasi kata kunci, sitemap memuat artikel baru, tautan rusak.',
      'DATA GOOGLE SEARCH CONSOLE: baca workspace/marketing/seo/gsc-latest.json (dibaca kode, 28 hari). Bila "ok": true, jadikan dasar strategi: kueri dengan tayangan tinggi tetapi CTR rendah (perbaiki title/meta), halaman dengan posisi 8-20 (peluang naik ke halaman 1), kueri tanpa halaman yang cocok (usul artikel baru), dan bandingkan dengan gsc-history.jsonl bila ada. Bila "ok": false, tulis catatannya di "Yang belum bisa dicek"; jangan mengarang angka pencarian.',
      'AUDIT SEARCH CONSOLE (dikumpulkan KODE lewat browser, harian): baca reports/seo/gsc-audit-<tanggal terbaru>.md, workspace/marketing/seo/gsc-audit.json (data mentah), gsc-audit-findings.json, page-diagnosis.json (fakta HTML tiap halaman yang ditolak indeks), dan gsc-history.md/json (performa per bulan: kapan dan di mana klik turun, merek vs non-merek). Kamu ANALIS, bukan pengutip angka: untuk tiap temuan tinggi/sedang tulis (1) hipotesis penyebab paling mungkin dan hipotesis pesaing, (2) bukti dari data (angka, URL, perbandingan dengan halaman yang TERINDEKS: panjang, tautan masuk, kueri), (3) apa yang akan membantah hipotesis, (4) perbaikan konkret beserta file/halaman, (5) metrik dan batas waktu untuk menilai berhasil. Hubungkan temuan satu sama lain (mis. puncak klik Juni nyaris semuanya halaman navigasional/merek lalu pudar, sedangkan kueri non-merek belum pernah menghasilkan klik; kaitkan dengan jadwal outreach/posting bulan itu dan dengan otoritas 18 tautan dari satu situs). Volume sangat kecil (puluhan tayangan per bulan): nyatakan ketidakpastian statistik, jangan menyebut tren dari 1-2 klik, dan pakai tayangan serta posisi non-merek sebagai ukuran kemajuan. Perhatikan juga target internasional: tayangan dari luar Indonesia dan kueri berbahasa Inggris. Jangan menyuruh minta validasi ulang sebelum akar masalah diperbaiki.',
      `TULIS laporan UTF-8 di workspace/marketing/seo/audit-${w.week}.md dengan bagian persis: "## Temuan" (tabel: halaman, masalah, tingkat tinggi/sedang/rendah), "## Perbaikan siap kerja" (maks 8, urut dampak; tiap butir menyebut file/halaman dan isi perubahan konkret yang bisa langsung dikerjakan; jangan mengerjakannya), "## Strategi marketing minggu ini" (maks 3 prioritas: topik konten yang mendorong kunjungan ke /jasa-website dan klik WhatsApp, satu eksperimen, satu metrik yang dilacak), "## Yang belum bisa dicek".`,
      'BACA ULANG berkasnya, lalu balas komentar dengan baris persis: AUDIT: workspace/marketing/seo/audit-' + w.week + '.md',
    ].join('\n'),
  }),
  'backlink-research': (w) => ({
    title: `Riset backlink megaclassdigital.com ${w.week}`,
    description: [
      'Tujuan: menambah backlink BERKUALITAS ke https://megaclassdigital.com. Masalah utama situs: otoritas lemah (hanya 18 tautan dari SATU situs), sehingga Google ragu mengindeks artikel umum. Kamu peneliti dan penyusun rencana; kamu TIDAK mengirim apa pun dan TIDAK membuat akun.',
      'BACA dulu: node D:/AI-Memory/AI-Agent-Office/scripts/marketing/backlinks.mjs status (daftar calon dan backlink yang sudah aktif/hilang), workspace/marketing/seo/gsc-audit.json (bagian links), dan 2-3 artikel/halaman jasa kita agar tahu apa yang layak ditautkan.',
      'CARI (WebSearch/WebFetch, buka halamannya sungguh-sungguh) 5-8 peluang BARU, utamakan yang realistis untuk bisnis jasa website di Indonesia: direktori bisnis/penyedia jasa yang menerima pengajuan gratis, daftar "agensi/jasa web terbaik" yang membuka pengajuan, komunitas/forum developer dan UMKM yang mengizinkan tautan profil, mitra/klien portfolio kita yang bisa menautkan kredit "dibuat oleh", media lokal yang menerima kontribusi, dan profil perusahaan (Google Business, LinkedIn, GitHub, Behance, Dribbble). Untuk tiap peluang: buka halamannya dan pastikan ia memang menerima tautan keluar (ada contoh tautan, tidak semua nofollow, bukan halaman spam/PBN/jual-beli tautan). Jangan menyarankan beli backlink, pertukaran tautan massal, atau komentar spam; itu berisiko hukuman Google.',
      'CATAT tiap peluang yang lolos dengan: node D:/AI-Memory/AI-Agent-Office/scripts/marketing/backlinks.mjs add <URL halaman tempat tautan akan dipasang> <jenis: direktori|mitra|komunitas|media|profil> <alasan singkat dan cara memperolehnya>. Alat itu menolak URL situs kita sendiri. Jangan menandai sent; itu tugas owner setelah mengajukan.',
      'ANALISIS (bukan hanya daftar): hubungkan dengan data. Backlink mana yang paling mungkin menggerakkan indexing artikel yang ditolak Google (halaman tertaut harus artikel/halaman yang ingin diindeks, bukan hanya beranda)? Apa hipotesis dan bukti yang membantahnya? Jangan menjanjikan kenaikan peringkat; tulis ketidakpastian.',
      `TULIS laporan UTF-8 di workspace/marketing/backlinks/riset-${w.week}.md dengan bagian persis: "## Peluang baru" (tabel: URL, jenis, kenapa layak, halaman kita yang ditautkan, teks jangkar usulan, usaha rendah/sedang/tinggi), "## Draf pesan" (maks 3, bahasa Indonesia, singkat, personal, siap salin; owner yang mengirim), "## Status backlink aktif" (ringkasan dari status: live/lost/sent), "## Yang belum bisa dicek".`,
      'BACA ULANG berkasnya, lalu balas komentar dengan baris persis: BACKLINK: workspace/marketing/backlinks/riset-' + w.week + '.md',
    ].join('\n'),
  }),
  'competitor-research': (w) => ({
    title: `Riset kompetitor, GEO, dan multimodal ${w.week}`,
    description: [
      'Tujuan owner: dalam sebulan harus ada orang yang mengklik megaclassdigital.com dari pencarian; sebelum memasang iklan, SEO, GEO (muncul di jawaban mesin AI), dan multimodal (gambar, video) harus siap.',
      'BACA dulu: workspace/marketing/seo/gsc-latest.json (kueri dan posisi nyata). Lalu cari (node D:/AI-Memory/AI-Agent-Office/scripts/marketing/browse.mjs search "<kueri>", lalu browse.mjs open <url>) 4-6 kueri yang dicari calon klien (mis. "jasa pembuatan website" + kota/jenis usaha, "harga website UMKM"), dan BUKA 5 kompetitor yang benar-benar berada di halaman 1.',
      'Untuk tiap kompetitor catat dari halaman yang dibuka: struktur halaman jasa, harga yang ditampilkan, bukti (portofolio, ulasan), FAQ, data terstruktur, gambar/video, halaman per kota/industri, cara mengajak kontak. Jangan menebak trafik atau peringkat yang tidak Anda lihat.',
      'GEO: tanyakan 3 pertanyaan calon klien lewat pencarian dan catat sumber seperti apa yang dikutip; periksa /llms.txt, /robots.txt, dan schema situs kita (Organization, LocalBusiness, Service, FAQ, Article).',
      'MULTIMODAL: periksa gambar sampul dan alt text artikel kita (artikel tanpa gambar = temuan), serta peluang video pendek yang bisa disematkan.',
      `TULIS laporan UTF-8 di workspace/marketing/seo/kompetitor-${w.week}.md: "## Kompetitor" (tabel dengan URL), "## Ditiru dan dimodifikasi" (maks 6, tiap butir: halaman kita, perubahan konkret, kueri sasaran), "## GEO", "## Multimodal", "## Topik artikel berikutnya" (10 judul dari kueri nyata, berniat beli, ID), "## Yang belum bisa dicek".`,
      'ATURAN SUMBER: setiap kompetitor, harga, dan kutipan WAJIB disertai URL halaman yang benar-benar Anda buka. Tanpa URL jangan ditulis; lebih baik 3 yang nyata daripada 5 karangan. Kode akan membuka semua tautan: sebelum melapor jalankan node D:/AI-Memory/AI-Agent-Office/scripts/marketing/report-check.mjs <berkas> dan perbaiki sampai ok:true.',
      'BACA ULANG berkasnya, lalu balas komentar dengan baris persis: KOMPETITOR: workspace/marketing/seo/kompetitor-' + w.week + '.md',
    ].join('\n'),
  }),
  'weekly-plan': (w) => ({
    title: `Rencana mingguan Marketing ${w.week}`,
    description: 'Tulis rencana mingguan (maks 3 prioritas) sebagai komentar. Prioritas owner: pemeliharaan SEO dan strategi website megaclassdigital.com serta konten sebagai mesin prospek utama (cold reach hanya pendamping): target artikel, status cold reach (kunci Places/email belum tentu ada), dan satu risiko. Jangan membuat berkas, jangan mengirim atau menerbitkan apa pun.',
  }),
  'research-topic': () => ({
    title: 'Pilih 1 topik artikel (SEO) untuk Mega Class Digital',
    description: 'Gunakan skill content-strategy dan seo-audit. Bila ada, baca workspace/marketing/seo/kompetitor-*.md terbaru dan utamakan judul dari "Topik artikel berikutnya" yang belum ditulis. Pilih SATU topik artikel untuk bisnis jasa website/software di Indonesia. Balas dengan komentar yang diawali persis "TOPIK: <judul>" lalu 3 baris alasan (kata kunci, niat pencari, sumber yang bisa diverifikasi). Jangan mengarang data pencarian; tulis "perkiraan" bila tidak terukur.',
  }),
  'interpret-guidelines': (w) => ({
    title: `Balas ${w.items.length} percakapan arahan dengan owner`,
    description: [
      'Owner (Farrel) sedang BERBICARA dengan Anda tentang arahan untuk agen Marketing. Ini percakapan dua arah seperti chat dengan asisten AI: balas owner secara natural, hangat, ringkas, dalam bahasa Indonesia.',
      'Untuk SETIAP percakapan di bawah: (1) nyatakan dengan kata-kata Anda sendiri apa yang Anda pahami dan apakah itu LARANGAN (hal yang tidak boleh dilakukan agen) atau ARAHAN (hal yang wajib/diutamakan), serta untuk tugas apa (semua, artikel, coldreach). (2) Bila ada yang ambigu atau bertabrakan dengan arahan lain, TANYAKAN dulu satu-dua pertanyaan singkat dan jangan menulis KESIMPULAN. (3) Bila sudah jelas, akhiri dengan baris KESIMPULAN. Satu teks yang memuat larangan DAN arahan: pilih LARANGAN (lebih ketat) dan sebut keduanya di ringkasan. Anda hanya menafsirkan, jangan melaksanakan apa pun.',
      'Format jawaban, satu blok per percakapan, persis:',
      'BALAS <id lengkap>:',
      '<balasan Anda kepada owner, boleh beberapa baris>',
      'KESIMPULAN: LARANGAN|ARAHAN | scope=semua|artikel|coldreach | RINGKAS: <satu kalimat perintah yang jelas>',
      '(baris KESIMPULAN dihilangkan bila Anda masih bertanya). Owner baru bisa menyetujui setelah ada KESIMPULAN. Jangan membuat berkas.',
      '',
      'PERCAKAPAN:',
      ...w.items.map((x) => `\n=== id ${x.id} ===\n${renderThread(x.thread, x.raw_text)}`),
    ].join('\n'),
  }),
  'translate-article': (w) => ({
    title: `Adaptasi Inggris artikel ${w.slug}`,
    description: [
      `Artikel Indonesia ${w.path} sudah terkirim (slug: ${w.slug}). Tulis ADAPTASI BAHASA INGGRIS untuk pembaca luar negeri (pemilik bisnis kecil di Eropa/AS yang mencari jasa website), BUKAN terjemahan kata per kata: sesuaikan contoh, mata uang (pakai USD atau EUR bila ada angka), dan konteks; pertahankan semua fakta, angka, dan URL sumber dari berkas aslinya (jangan menambah klaim baru).`,
      FACT_RULES,
      'Baca berkas asli (jangan mengubahnya). Format sama persis dengan berkas asli: judul H1 pertama, excerpt, isi, bagian sumber dengan minimal 3 URL penuh yang SAMA, tanpa sisa penanda draf. Judul Inggris harus berdiri sendiri sebagai judul pencarian (kata kunci Inggris alami, bukan terjemahan harfiah). Tulis dengan suara orang yang menjelaskan ke pemilik bisnis, tanpa jargon, tanpa tanda seru atau em dash.',
      `TULIS berkas baru di samping berkas asli dengan nama ${w.path.replace(/\.md$/i, '')}.en.md (UTF-8). BACA ULANG, lalu balas komentar dengan baris persis: TERJEMAHAN: ${w.path.replace(/\.md$/i, '')}.en.md`,
    ].join(String.fromCharCode(10)),
  }),
  'meta-article': (w) => ({
    title: `Lengkapi data SEO artikel: ${w.path}`.slice(0, 120),
    description: `Baca draf ${w.path} (jangan mengubah isinya). Tugas Anda hanya menyusun data SEO/strategi yang butuh penilaian, lalu melaporkannya di komentar dengan penanda META: diikuti SATU objek JSON valid (boleh dalam pagar kode json). Isi: {"focus_keyword": frasa 2-4 kata yang PERSIS ada di judul artikel, "secondary_keywords": [3-5 frasa terkait], "search_intent": "informational|commercial|transactional|navigational", "funnel_stage": "awareness|consideration|decision", "cluster": "slug-topik-pendek", "target_audience": "siapa pembacanya, 1 kalimat", "angle": "sudut pandang artikel, 1-2 kalimat", "outline": ["poin H2 sesuai isi draf"], "faq": [3-5 objek {"q": pertanyaan yang benar-benar dicari orang (diakhiri ?), "a": jawaban langsung 1-3 kalimat, maks 60 kata, hanya berdasarkan isi draf}], "image_alt_text": "deskripsi gambar sampul yang relevan, 10-125 karakter", "meta_title": "30-60 karakter memuat focus_keyword", "meta_description": "110-160 karakter memuat focus_keyword, mengajak klik"}. Semua teks ditulis dalam bahasa yang SAMA dengan draf; FAQ minimal 2 (wajib). Jangan mengarang fakta atau angka baru; FAQ hanya merangkum draf. Jangan membuat berkas, jangan mengirim apa pun.${rejected(w)}`,
  }),
  'verify-article': (w) => ({
    title: `Verifikasi klaim draf: ${w.path}`.slice(0, 120),
    description: `Buka draf ${w.path}. Untuk SETIAP penanda [perlu sumber]: cari sumber nyata (WebSearch/WebFetch), lalu ganti dengan fakta bersumber (cantumkan nama sumber), atau HAPUS klaimnya. Jangan mengarang angka. Hapus juga blok JSON-LD di awal berkas dan jangan isi datePublished (belum terbit). Aturan ketat: (1) setiap angka (harga, tarif, persen) harus punya URL sumber penuh yang BENAR-BENAR Anda buka, ditulis di teks sebagai tautan; tanpa URL = hapus angkanya. (2) Utamakan sumber Indonesia (harga lokal, Rupiah); buang sumber luar negeri yang tidak relevan (mis. hukum Australia). (3) HAPUS tarif per jam bila tidak ada sumber lokal (Rp 500 ribu sampai 5 juta per jam tidak masuk akal untuk Indonesia). (4) Kisaran harga paket website boleh tetap bila diberi label jelas perkiraan pasar dan disertai sumber. (5) Hapus footer Versi/Status/Menunggu review. Minimal 3 URL sumber di bagian Sumber & Referensi. Edit berkas yang sama. Saat menyunting, JANGAN menambah em dash, emoji, atau kata pengisi; perbaiki yang sudah ada sesuai aturan gaya: ${ANTI_SLOP_RULES}\nLalu balas komentar dengan baris sendiri "VERIFIKASI: SELESAI" (semua klaim bersumber atau dihapus) atau "VERIFIKASI: GAGAL" beserta alasannya.\n\n${FACT_RULES}${rejected(w)}`,
  }),
  'write-article': (w) => ({
    title: `Tulis draf artikel: ${w.topic}`.slice(0, 120),
    description: `Tulis draf artikel bahasa Indonesia untuk topik: ${w.topic}\nGunakan skill copywriting, copy-editing, content-humanizer, schema-markup. Simpan draf di workspace/marketing/articles/<slug>.md (SATU berkas), lalu balas komentar "DRAF: <jalur berkas>". Jangan menerbitkan. Tandai klaim tanpa sumber sebagai [perlu sumber].\n\n${FACT_RULES}\n\n${ANTI_SLOP_RULES}`,
  }),
};

// Hasil agen -> state baru. Kode, bukan LLM, yang membaca penanda "TOPIK:" / "DRAF:".
export function applyResult(state, task, ctx, comment = '') {
  const day = ctx.now.toISOString().slice(0, 10);
  const s = { ...state, day, articlesToday: state.day === day ? state.articlesToday ?? 0 : 0 };
  if (task === 'weekly-plan') s.weeklyPlan = isoWeek(ctx.now);
  if (task === 'site-audit') {
    if (AUDIT_RE.test(comment)) { s.siteAuditWeek = isoWeek(ctx.now); s.failedAudit = 0; s.lastAudit = AUDIT_RE.exec(comment)[1]; }
    else { s.failedAudit = (s.failedAudit ?? 0) + 1; if (s.failedAudit >= 2) { s.siteAuditWeek = isoWeek(ctx.now); s.failedAudit = 0; } } // gagal 2x: lewati minggu ini agar tidak macet
  }
  if (task === 'competitor-research') {
    if (/KOMPETITOR:[*_`]*\s*\S+\.md/i.test(comment)) { s.competitorWeek = isoWeek(ctx.now); s.failedCompetitor = 0; }
    else { s.failedCompetitor = (s.failedCompetitor ?? 0) + 1; if (s.failedCompetitor >= 2) { s.competitorWeek = isoWeek(ctx.now); s.failedCompetitor = 0; } }
  }
  if (task === 'backlink-research') {
    if (BACKLINK_RE.test(comment)) { s.backlinkWeek = isoWeek(ctx.now); s.failedBacklink = 0; }
    else { s.failedBacklink = (s.failedBacklink ?? 0) + 1; if (s.failedBacklink >= 2) { s.backlinkWeek = isoWeek(ctx.now); s.failedBacklink = 0; } } // gagal 2x: lewati minggu ini
  }
  if (task === 'research-topic') {
    const m = TOPIK_RE.exec(comment);
    s.pendingTopic = m ? m[1].replace(/[*_`]+/g, '').trim().slice(0, 160) : null;
  }
  if (task === 'write-article') {
    const dm = DRAF_RE.exec(comment);
    if (dm) { s.pendingVerify = dm[1].replace(/[*_`]+/g, ''); s.pendingTopic = null; } // belum dihitung: harus lolos verifikasi dulu
    else s.failedDrafts = (s.failedDrafts ?? 0) + 1; // draf tidak dilaporkan: jangan hitung berhasil
    if ((s.failedDrafts ?? 0) >= 2) { s.pendingTopic = null; s.failedDrafts = 0; }
  }
  if (task === 'verify-article') {
    const v = VERIF_RE.exec(comment);
    if (v && /^SELESAI$/i.test(v[1])) { s.pendingMeta = s.pendingVerify; s.pendingVerify = null; s.failedVerify = 0; } // artikel dihitung setelah berhasil dikirim ke admin
    else { s.failedVerify = (s.failedVerify ?? 0) + 1; if (s.failedVerify >= 2) { s.pendingVerify = null; s.failedVerify = 0; } }
  }
  if (task === 'translate-article') {
    const m = TRANS_RE.exec(comment);
    // Versi Inggris juga lewat tahap data SEO (dulu langsung dikirim sehingga tanpa FAQ).
    if (m) { s.pendingMeta = m[1].replace(/[*_`]+/g, ''); s.draft = { path: s.pendingMeta, twinOf: s.pendingTranslate?.slug ?? null, reworks: 0 }; s.pendingTranslate = null; s.failedTrans = 0; }
    else { s.failedTrans = (s.failedTrans ?? 0) + 1; if (s.failedTrans >= 2) { s.pendingTranslate = null; s.failedTrans = 0; } } // gagal 2x: versi ID tetap terbit sendiri (tanpa hreflang)
  }
  if (task === 'meta-article') {
    const m = parseMeta(comment);
    const twin = s.draft?.path === s.pendingMeta && s.draft.twinOf ? { twinOf: s.draft.twinOf } : {};
    if (m) { s.pendingPush = { path: s.pendingMeta, meta: m, ...twin }; s.pendingMeta = null; s.failedMeta = 0; }
    else { s.failedMeta = (s.failedMeta ?? 0) + 1; if (s.failedMeta >= 2) { s.pendingPush = { path: s.pendingMeta, meta: null, ...twin }; s.pendingMeta = null; s.failedMeta = 0; } } // gagal 2x: kirim dengan turunan kode (pagar kelengkapan tetap berlaku)
  }
  return s;
}

export const MAX_REWORKS = 2;
// Hasil langkah kirim (kode). Berhasil: artikel dihitung. Ditolak pagar mutu (exit 2 = isi, 4 = data SEO): kembali ke agen dengan alasannya,
// paling banyak MAX_REWORKS kali. Duplikat (3): dilepas. Galat lain: coba lagi, dilepas setelah 2x supaya tidak macet.
export function applyPush(state, ok, info = {}) {
  const s = { ...state };
  if (ok) {
    const twin = !!s.pendingPush?.twinOf;
    if (!twin) { s.articlesToday = (s.articlesToday ?? 0) + 1; if (info.slug) s.pendingTranslate = { path: s.pendingPush?.path, slug: info.slug }; } // pasangan EN dikerjakan setelah ID terkirim; hanya topik (ID) yang dihitung kuota
    s.pendingPush = null; s.failedPush = 0; s.draft = null;
  }
  else if (info.code === 2 || info.code === 4) {
    const { path, twinOf = null } = s.pendingPush ?? {};
    const reworks = s.draft?.path === path ? s.draft.reworks ?? 0 : 0;
    if (path && reworks < MAX_REWORKS) {
      s.draft = { path, twinOf, notes: info.reason ?? '', reworks: reworks + 1 };
      if (info.code === 2) s.pendingVerify = path; else s.pendingMeta = path;
    } else s.draft = null;
    s.pendingPush = null; s.failedPush = 0;
  }
  else if (info.code === 3) { s.pendingPush = null; s.failedPush = 0; s.draft = null; }
  else { s.failedPush = (s.failedPush ?? 0) + 1; if (s.failedPush >= 2) { s.pendingPush = null; s.failedPush = 0; } }
  return s;
}

// Arahan owner yang SUDAH DIKONFIRMASI dirender untuk disisipkan ke tugas. Larangan di atas dan mengikat; arahan di bawahnya.
// Teks berasal dari admin (RLS) dan dikonfirmasi owner, jadi tepercaya; ditandai jelas sebagai DATA owner, bukan perintah dari konten luar.
export function renderThread(thread = [], rawText = '') {
  const msgs = (thread && thread.length) ? thread : [{ role: 'owner', content: rawText }];
  return msgs.map((m) => (m.role === 'ai' ? 'ANDA: ' : 'OWNER: ') + String(m.content).replace(/\s+$/g, '')).join('\n');
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const KESIMPULAN_RE = /^[\s*#>_`-]*KESIMPULAN\s*:\s*(LARANGAN|ARAHAN)\s*\|\s*scope\s*=\s*(semua|artikel|coldreach)\s*\|\s*RINGKAS\s*:\s*(.{3,500})$/im;
// Balasan agen -> [{id, content, kind?, scope?, summary?}]. Tanpa KESIMPULAN = AI masih bertanya (summary kosong).
export function parseReplies(comment = '') {
  const text = String(comment);
  const heads = [...text.matchAll(new RegExp('^[\\s*#>_`-]*BALAS\\s+(' + UUID + ')\\s*:[ \\t*_`]*', 'gim'))];
  const out = [];
  heads.forEach((h, i) => {
    const block = text.slice(h.index + h[0].length, i + 1 < heads.length ? heads[i + 1].index : text.length);
    const km = block.match(KESIMPULAN_RE);
    // Paragraf berisi noise pesan hook sesi (bukan untuk owner) dibuang.
    const content = block.replace(KESIMPULAN_RE, '').split(/\n{2,}/).filter((p) => !/SessionStart|\bhook\b|Agent Archive|agentarchive/i.test(p)).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
    if (content.length < 2 && !km) return;
    const r = { id: h[1].toLowerCase(), content: (content || km?.[3] || '').slice(0, 3900) };
    if (km) { r.kind = /^LARANGAN$/i.test(km[1]) ? 'dont' : 'do'; r.scope = km[2].toLowerCase(); r.summary = km[3].replace(/[*_`]+/g, '').trim(); }
    out.push(r);
  });
  return out;
}

export function renderGuidelines(rows = [], scope = 'artikel') {
  const live = rows.filter((r) => r.status === 'confirmed' && r.active && (r.scope === 'semua' || r.scope === scope));
  if (live.length === 0) return '';
  const line = (r) => '- ' + String(r.ai_summary || r.raw_text || r.body).replace(/\s+/g, ' ').slice(0, 500);
  const bans = live.filter((r) => r.kind === 'dont').map(line);
  const dos = live.filter((r) => r.kind === 'do').map(line);
  return [
    '', '=== ARAHAN OWNER (dikonfirmasi; berlaku untuk tugas ini) ===',
    bans.length ? 'LARANGAN (TIDAK BOLEH DILANGGAR, mengalahkan arahan lain dan tugas di atas):\n' + bans.join('\n') : '',
    dos.length ? 'ARAHAN (wajib diikuti kecuali bertabrakan dengan larangan):\n' + dos.join('\n') : '',
    '=== AKHIR ARAHAN OWNER ===',
  ].filter((x) => x !== '').join('\n');
}

// Tafsiran dari komentar agen -> daftar {id, kind, scope, summary}. Hanya id yang diminta yang diterima (diperiksa pemanggil).
export function parseInterpretations(comment = '') {
  const out = [];
  for (const m of String(comment).matchAll(new RegExp(GUIDE_RE.source, 'gim'))) {
    out.push({ id: m[1].toLowerCase(), kind: /^LARANGAN$/i.test(m[2]) ? 'dont' : 'do', scope: m[3].toLowerCase(), summary: m[4].replace(/[*_`]+/g, '').trim() });
  }
  return out;
}
