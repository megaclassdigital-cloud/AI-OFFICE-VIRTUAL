// quality-rules.mjs — SATU katalog standar mutu yang sama untuk semua agent (Researcher, Copywriter, Designer, QA).
// Aturan yang bisa dicek mesin ditegakkan KODE di gerbang agent yang bersangkutan (sebelum QA), supaya QA tidak menolak hal yang seharusnya sudah tertangkap lebih hulu.
// Pesan galat berformat "slide N: [R-xx] ...", dan QA wajib menulis penolakan dengan ID yang sama (lihat divisions/edukasiai/agents/qa.md).

export const RULES = Object.freeze([
  { id: 'R-WAKTU', owner: 'copywriter', check: 'kode', text: 'Tidak memakai frasa waktu yang kaku di teks slide: "terbaru", "terkini", "terhangat", "48 jam", "minggu ini".' },
  { id: 'R-SUMBER', owner: 'designer', check: 'kode', text: 'Setiap slide yang templatenya punya slot source wajib mengisinya ("Sumber: <media dari daftar sumber carousel>").' },
  { id: 'R-VARIAN', owner: 'designer', check: 'kode', text: 'Satu colorVariant yang sama untuk semua slide, dari daftar patokan.' },
  { id: 'R-KELUARGA', owner: 'designer', check: 'kode', text: 'Slide pembuka dan penutup sekeluarga template.' },
  { id: 'R-JUMLAH', owner: 'designer', check: 'kode', text: '6-10 slide; jumlah slide desain sama dengan carousel.json.' },
  { id: 'R-EMFASIS', owner: 'designer', check: 'kode', text: 'Maksimal 2 kata penekanan per slide, dan kata itu ada di teks slot.' },
  { id: 'R-FAKTA', owner: 'designer', check: 'kode', text: 'Teks desain tidak menambah angka, nama, atau fakta di luar carousel.json (boleh memendekkan).' },
  { id: 'R-SUMBER-FAKTA', owner: 'researcher', check: 'kode', text: 'Setiap klaim punya sumber terverifikasi dengan URL dan tanggal dalam rentang brief.' },
  { id: 'R-ASET', owner: 'designer', check: 'kode', text: 'Gambar berasal dari tangkapan kode; logo/produk asli untuk merek yang disebut (kind brand/product).' },
  { id: 'R-ANGLE', owner: 'copywriter', check: 'kode', text: 'Satu angle per konten (tribalism, job_threat, hot_take) sesuai penugasan brief; syarat per angle ditegakkan scripts/content-rules-v2.mjs.' },
  { id: 'R-HOOK', owner: 'copywriter', check: 'kode', text: 'Slide 1 pertanyaan atau pernyataan yang menyentil audiens, bukan judul berita formal.' },
  { id: 'R-CTA', owner: 'copywriter', check: 'kode', text: 'Slide terakhir sesuai ctaType; CTA kata kunci dilarang sampai owner memutuskan.' },
  { id: 'R-FUNNEL', owner: 'copywriter', check: 'kode', text: 'contentMeta.funnelStage (tofu, mofu, bofu) wajib dan valid; dasar komposisi funnel dan KPI per tahap.' },
  { id: 'R-KLAIM', owner: 'qa', check: 'llm', text: 'Angle provokatif tidak melewati batas fakta (tanpa serangan personal, tanpa menakut-nakuti tanpa sumber, opini berlabel).' },
  { id: 'R-SLOP', owner: 'copywriter', check: 'kode', text: 'Anti AI-slop: tanpa frasa klise/khas mesin, tanda pisah dan tanda seru terbatas, tanpa emoji klise; klaim spesifik.' },
  { id: 'R-KLISE-VISUAL', owner: 'designer', check: 'kode', text: 'Saran visual bukan klise AI generik; pakai bukti nyata (tangkapan layar, foto sumber, grafik).' },
  { id: 'R-SUDUT-LUAR', owner: 'qa', check: 'llm', text: 'Uji sudut pandang orang luar: berhenti, paham, beraksi, beda; skor 1-5, di bawah 3 = revisi.' },
  { id: 'R-VISUAL', owner: 'qa', check: 'llm', text: 'Layout, foto, dan font cocok dengan gambar acuan owner (hanya dinilai QA setelah semua cek kode lolos).' },
]);

export const RULE_IDS = RULES.map((r) => r.id);

// "hari ini" sengaja tidak termasuk: terlalu wajar di kalimat berita dan bukan frasa kaku.
const TIME_PHRASES = [
  { re: /\bterbaru\b/i, label: 'terbaru' },
  { re: /\bterkini\b/i, label: 'terkini' },
  { re: /\bterhangat\b/i, label: 'terhangat' },
  { re: /\b48\s*jam\b/i, label: '48 jam' },
  { re: /\bminggu\s+ini\b/i, label: 'minggu ini' },
];

const cleanSlot = (slot) => !/^(image|source|sources|.*Icon|icon|number|action|kicker|caption)$/i.test(slot); // kicker/caption: label dekoratif, bukan judul atau isi

/** R-WAKTU pada carousel.json (Copywriter) dan, bila ada, slot teks carousel-design.json (Designer). Murni. */
export function timePhraseErrors({ carousel, design } = {}) {
  const errors = [];
  for (const s of carousel?.slides ?? []) {
    for (const [field, value] of [['heading', s.heading], ['body', s.body]]) {
      for (const p of TIME_PHRASES) if (p.re.test(String(value ?? ''))) errors.push(`slide ${s.index}: [R-WAKTU] ${field} memuat frasa waktu kaku "${p.label}"; tulis ulang tanpa frasa itu`);
    }
  }
  for (const d of design?.slides ?? []) {
    for (const [slot, value] of Object.entries(d.slots ?? {})) {
      if (!cleanSlot(slot)) continue;
      for (const p of TIME_PHRASES) if (p.re.test(String(value ?? ''))) errors.push(`slide ${d.index}: [R-WAKTU] slot ${slot} memuat frasa waktu kaku "${p.label}"; pakai teks carousel.json tanpa frasa itu`);
    }
  }
  return errors;
}

/** R-SUMBER: slide yang templatenya punya slot source harus mengisinya. `templates` = isi templates.json (objek nama -> {slots}). */
export function footerSourceErrors({ design, templates }) {
  const errors = [];
  for (const d of design?.slides ?? []) {
    const hasSlot = !!templates?.[d.template]?.slots?.source;
    if (hasSlot && !String(d.slots?.source ?? '').trim()) errors.push(`slide ${d.index}: [R-SUMBER] slot source kosong; isi "Sumber: <media dari daftar sumber carousel>" (template ${d.template})`);
  }
  return errors;
}
