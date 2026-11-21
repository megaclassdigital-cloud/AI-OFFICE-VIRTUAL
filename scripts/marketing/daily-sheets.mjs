// daily-sheets.mjs — model harian (daily-model.mjs) -> lembar laporan bergaya ERP: tiap lembar = tumpukan tabel per hari, terbaru di atas.
// MURNI dan tanpa impor: berkas ini DISALIN apa adanya ke situs (lib/marketingDaily.js) supaya pratinjau di admin dan berkas unduhan memakai satu definisi.
// Bentuk lembar: { name, blocks: [{ title, head, rows }] }.
const pc = (n) => (n == null ? '' : `${n}%`);
const dash = (v) => (v === null || v === undefined || v === '' ? '' : v);

export function daysToSheets(days = []) {
  const stackedBy = (name, head, pick, emptyNote) => {
    const blocks = days.map((d) => ({ d, rows: pick(d) })).filter((x) => x.rows.length)
      .map(({ d, rows }) => ({ title: `${d.label} (${d.day}) — ${rows.length} baris`, head, rows }));
    return { name, blocks: blocks.length ? blocks : [{ title: null, head: ['Keterangan'], rows: [[emptyNote]] }] };
  };
  const latest = days.find((d) => d.kpi) ?? days[0];
  const kpiBlock = {
    title: latest?.kpi ? `Progres KPI (angka berjalan, ${latest.label})` : 'Progres KPI',
    head: ['KPI', 'Periode', 'Capaian', 'Target', '% tercapai', 'Status'],
    rows: latest?.kpi?.length
      ? [...latest.kpi.map((k) => [k.label, k.periode ?? '', dash(k.nilai ?? 'belum terbaca'), dash(k.target), pc(Math.min(100, k.pct ?? 0)), k.status ?? '']), ['RATA-RATA PROGRES KPI', '', '', '', pc(latest.kpiPct), '']]
      : [['KPI belum dihitung']],
  };
  const perDay = {
    title: 'Ringkasan per hari (terbaru di atas)', pdf: [0, 1, 2, 3, 4, 7, 8, 9, 10, 12, 16, 17],
    head: ['Tanggal', 'Email terkirim', 'Target email', '% target', 'Email gagal', 'Balasan email', 'Email ID / EU / US', 'WA terkirim', 'Target WA', '% target', 'WA gagal', 'Balasan WA', 'Perusahaan baru', 'Punya email', 'Punya WA', 'Baru ID / EU / US', 'Indexing diajukan', 'Aktivitas agen'],
    // Hari tanpa kejadian apa pun tidak ditampilkan (kecuali hari terbaru) supaya ringkasan tidak penuh baris nol.
    rows: days.filter((d, i) => i === 0 || d.ringkas.aktivitas || d.email.length || d.wa.length || d.database.length || d.gsc.indexing.length).map((d) => { const r = d.ringkas; return [`${d.label} (${d.day})`, r.email.terkirim, dash(r.email.target), pc(r.email.pctTarget), r.email.gagal, r.email.balasan, `${r.email.perPasar.ID} / ${r.email.perPasar.EU} / ${r.email.perPasar.US}`, r.wa.terkirim, dash(r.wa.target), pc(r.wa.pctTarget), r.wa.gagal, r.wa.balasan, r.database.baru, r.database.punyaEmail, r.database.punyaWa, `${r.database.ID} / ${r.database.EU} / ${r.database.US}`, r.indexing.diajukan, r.aktivitas]; }),
  };
  return [
    { name: 'Ringkasan', blocks: [kpiBlock, perDay] },
    stackedBy('Jadwal Harian', ['Jam (WIB)', 'Agen', 'Kegiatan terjadwal', 'Status', 'Capaian'], (d) => (d.jadwal ?? []).map((j) => [j.jam, j.agen, j.kegiatan, j.status, j.capaian]), 'Jadwal belum tersedia.'),
    stackedBy('Aktivitas Harian', ['Jam (WIB)', 'Agen', 'Aktivitas', 'Hasil'], (d) => d.aktivitas.map((a) => [a.jam, a.agen, a.aktivitas, a.hasil]), 'Belum ada aktivitas tercatat.'),
    stackedBy('Cold Reach Email', ['Jam (WIB)', 'Pasar', 'Perusahaan', 'Tujuan', 'Tahap', 'Status', 'Subjek', 'Keterangan'], (d) => d.email.map((e) => [e.jam, e.pasar, e.nama, e.tujuan, e.tahap, e.status, e.subjek, e.keterangan]), 'Belum ada email tercatat.'),
    stackedBy('Cold Reach WhatsApp', ['Jam (WIB)', 'Perusahaan', 'Nomor', 'Status', 'Keterangan'], (d) => d.wa.map((w) => [w.jam, w.nama, w.tujuan, w.status, w.keterangan]), 'Belum ada WhatsApp tercatat.'),
    stackedBy('Database Perusahaan', ['Diambil (WIB)', 'Pasar', 'Nama', 'Kategori', 'Kota', 'Website', 'WhatsApp', 'Email', 'Telepon'], (d) => d.database.map((c) => [c.jam, c.pasar, c.nama, c.kategori, c.kota, c.website, c.whatsapp, c.email, c.telepon]), 'Belum ada perusahaan baru.'),
    stackedBy('GSC dan Indexing', ['Jam (WIB)', 'URL', 'Hasil'], (d) => d.gsc.indexing.map((g) => [g.jam, g.url, g.hasil]), 'Belum ada pengajuan indexing.'),
  ];
}

/** Teks rapi untuk sel laporan: tanpa penanda markdown, istilah mesin lama diganti, dipotong di batas kalimat atau kata (tidak pernah di tengah kata). */
export function tidyText(s, max = 200) {
  const t = String(s ?? '').replace(/paperclip/gi, 'sistem agen').replace(/\*\*|`/g, '').replace(/\s+/g, ' ').replace(/:\s*$/, '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max); const sent = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '));
  if (sent > max * 0.5) return cut.slice(0, sent + 1);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:(-]+$/, '') + ' ...';
}

/** Lembar lama (head/rows) dan baru (blocks) dibaca sama. */
export const blocksOf = (sh) => sh.blocks ?? [{ title: null, head: sh.head, rows: sh.rows }];

/** CSV satu lembar: tiap blok = baris judul, baris kepala, baris data, baris kosong. BOM supaya Excel membaca UTF-8. */
export function toCsv(sheet) {
  const nl = String.fromCharCode(10); const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"'; const out = [];
  for (const b of blocksOf(sheet)) { if (b.title) out.push(cell(b.title)); out.push(b.head.map(cell).join(',')); for (const r of b.rows) out.push(r.map(cell).join(',')); out.push(''); }
  return '﻿' + out.join(nl);
}
