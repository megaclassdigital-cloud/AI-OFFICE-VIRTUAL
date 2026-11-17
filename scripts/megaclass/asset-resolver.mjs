// asset-resolver.mjs — pencerna naskah/konteks adegan 3D: dari teks (caption, label, judul) memilih set, benda, dan efek yang SESUAI isi cerita.
// Murni dan deterministik (tanpa LLM, tanpa acak): Video Editor boleh memilih bebas; kode ini melengkapi dan memperkaya aset yang kurang,
// hanya dari kosakata yang dikenal mesin world3d (schemas/megaclass-storyboard.json). Aset yang diminta Video Editor tidak pernah ditimpa.

import { checkDunia } from './storyboard-checks.mjs';

export const KINDS = Object.freeze(['meja', 'kursi', 'laptop', 'monitor', 'rak', 'lemari', 'server', 'papan', 'tanaman', 'kotak', 'tumpukan', 'kopi', 'grafik']);

/** Konsep -> pola kata (Indonesia/Inggris) -> benda yang menggambarkannya + bobot. */
const CONCEPTS = [
  { id: 'kekacauan', re: /\b(berantakan|kacau|chaos|tercecer|tersebar|hilang|lupa|telat|manual|numpuk|menumpuk|lembur|burnout|kewalahan|ribet)\b/i, items: ['tumpukan', 'kotak', 'kopi'], effect: 'kacau' },
  { id: 'dokumen', re: /\b(dokumen|berkas|arsip|kontrak|invoice|faktur|laporan|catatan|surat|proposal)\b/i, items: ['tumpukan', 'rak', 'lemari'] },
  { id: 'website', re: /\b(website|situs|web|landing|halaman|toko online|katalog|domain|hosting|seo|google)\b/i, items: ['monitor', 'laptop', 'grafik'] },
  { id: 'otomasi', re: /\b(otomasi|otomatis|automasi|automation|sistem|crm|bot|ai|follow[- ]?up|pengingat|terintegrasi)\b/i, items: ['server', 'rak', 'monitor'], effect: 'nyala' },
  { id: 'chat', re: /\b(whatsapp|wa|chat|pesan|balas|dm|pelanggan|calon pelanggan|lead|prospek|follow)\b/i, items: ['laptop', 'papan'] },
  { id: 'data', re: /\b(data|angka|persen|%|naik|turun|tren|omzet|penjualan|konversi|biaya|harga|rp|statistik|performa|analitik)\b/i, items: ['grafik', 'papan', 'monitor'] },
  { id: 'rencana', re: /\b(rencana|strategi|langkah|tahap|alur|proses|checklist|target|jadwal)\b/i, items: ['papan', 'meja'] },
  { id: 'tim', re: /\b(tim|karyawan|staf|rapat|meeting|kolaborasi|kerja sama|pemilik|owner)\b/i, items: ['meja', 'kursi', 'kopi'] },
  { id: 'tumbuh', re: /\b(tumbuh|berkembang|sukses|berhasil|hasil|growth|untung|laba|rapi|tenang)\b/i, items: ['tanaman', 'grafik', 'kopi'] },
  { id: 'kirim', re: /\b(kirim|pengiriman|paket|stok|gudang|barang|produk|pesanan|order)\b/i, items: ['kotak', 'rak', 'tumpukan'] },
];

const SET_BY = [
  { re: /\b(kantor|tim|rapat|meeting|dokumen|sistem|meja|komputer|laptop|website)\b/i, set: 'kantor' },
  { re: /\b(studio|konten|video|kamera|desain|kreatif|edit)\b/i, set: 'studio' },
  { re: /\b(luar|toko|pasar|jalan|lapangan|outdoor|taman|ruko|umkm|warung)\b/i, set: 'luar' },
];

const slug = (kind, n) => `${kind}${n}`.slice(0, 16);
// Tata letak tetap (grid) di dalam batas skema: x -2.6..2.6, z -4.5..2.
const SLOTS = [[-1.6, -2.4], [1.6, -2.4], [0, -3.6], [-2.2, -0.8], [2.2, -0.8], [0, -1.4], [-1.2, -4.2], [1.2, -4.2], [2.4, -2.9], [-2.4, -2.9], [0.8, 0.4], [-0.8, 0.4]];

/** Konsep yang terdeteksi dari teks, berurutan menurut kemunculan paling awal. */
export function detectConcepts(text) {
  const t = String(text ?? '');
  return CONCEPTS.map((c) => ({ c, at: t.search(c.re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).map((x) => x.c);
}

/**
 * Lengkapi satu adegan "dunia". scene: { caption, label, data: { set?, benda?, efek? } }.
 * Mengembalikan data baru: set terisi bila kosong, benda diperkaya sampai `target` (default 6, maks 12), efek 'kacau'/'nyala' dari konteks.
 * Benda dari Video Editor dipertahankan apa adanya; jenis yang sudah ada tidak digandakan kecuali perlu menambah variasi tumpukan.
 */
export function enrichWorldScene(scene, { target = 6 } = {}) {
  const text = [scene?.caption, scene?.label, scene?.data?.title, ...(scene?.data?.nodes ?? [])].filter(Boolean).join(' . ');
  const data = { ...(scene?.data ?? {}) };
  const concepts = detectConcepts(text);
  if (!data.set) data.set = SET_BY.find((s) => s.re.test(text))?.set ?? 'kantor';
  const benda = [...(data.benda ?? [])];
  const have = new Set(benda.map((b) => b.jenis));
  const used = new Set(benda.map((b) => b.id)); const taken = benda.filter((b) => b.di).length;
  const wanted = [];
  for (const c of concepts) for (const k of c.items) if (!have.has(k) && !wanted.includes(k)) wanted.push(k);
  if (data.set === 'kantor') for (const k of ['meja', 'laptop', 'tanaman']) if (!have.has(k) && !wanted.includes(k)) wanted.push(k); // dasar set kantor
  let n = 0;
  for (const kind of wanted) {
    if (benda.length >= Math.min(target, 12)) break;
    let id = slug(kind, ++n); while (used.has(id)) id = slug(kind, ++n); used.add(id);
    const free = SLOTS.find((p) => benda.every((b) => !b.di || Math.hypot(b.di[0] - p[0], b.di[1] - p[1]) >= 1.0));
    if (!free) break; // tidak ada tempat kosong: jangan menumpuk benda
    const entry = { id, jenis: kind, di: free };
    if (kind === 'grafik') entry.nilai = [30, 55, 80];
    benda.push(entry);
  }
  if (benda.length) data.benda = benda;
  const eff = concepts.find((c) => c.effect)?.effect;
  const efek = [...(data.efek ?? [])];
  if (eff && efek.length < 5 && !efek.some((e) => e.jenis === eff)) efek.push({ t: 0.3, jenis: eff });
  if (efek.length) data.efek = efek;
  return data;
}

/** Perkaya semua adegan "dunia" sebuah storyboard. Hasil per adegan dipakai hanya bila tetap lolos checkDunia; selain itu adegan asli dipertahankan. */
export function enrichStoryboard(sb, opts = {}) {
  const notes = [];
  const scenes = sb.scenes.map((s, i) => {
    if (s.type !== 'dunia') return s;
    const data = enrichWorldScene(s, opts);
    const errs = checkDunia(data);
    if (errs.length) { notes.push(`adegan ${i + 1}: pengayaan aset dibatalkan (${errs[0]})`); return s; }
    const added = (data.benda?.length ?? 0) - (s.data?.benda?.length ?? 0);
    if (added > 0) notes.push(`adegan ${i + 1}: +${added} benda sesuai isi naskah`);
    return { ...s, data };
  });
  return { storyboard: { ...sb, scenes }, notes };
}
