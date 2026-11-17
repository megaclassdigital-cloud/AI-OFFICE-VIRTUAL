// dunia-rules.mjs — aturan adegan "dunia" (3D) yang dipakai bersama oleh pemeriksa storyboard dan pemeriksa brief Scriptwriter. Tanpa impor lain (menghindari impor melingkar).
/** Pemeriksaan adegan "dunia" (3D): referensi id harus ada, objek di area aman, aksi berurutan. Kode menolak, bukan menebak. */
export function checkDunia(d) {
  const e = []; const ids = new Set(); const all = [...(d.aktor ?? []).map((a) => a.id), ...(d.benda ?? []).map((b) => b.id)];
  for (const i of all) { if (ids.has(i)) e.push('id ganda "' + i + '"'); ids.add(i); }
  for (const b of d.benda ?? []) { if (!b.di && !b.pada) e.push('benda "' + b.id + '" butuh di:[x,z] atau pada:<id>'); if (b.pada && !(d.benda ?? []).some((q) => q.id === b.pada && q.di)) e.push('benda "' + b.id + '": pada "' + b.pada + '" harus benda lain yang punya di:[x,z]'); if (b.jenis === 'grafik' && !b.nilai) e.push('benda grafik "' + b.id + '" butuh nilai:[..]'); }
  const ref = (x, w) => { if (x != null && !ids.has(x)) e.push(w + ' merujuk id "' + x + '" yang tidak ada'); };
  if (typeof d.cam?.fokus === 'string' && d.cam.fokus !== 'tengah') ref(d.cam.fokus, 'cam.fokus');
  for (const f of d.efek ?? []) { ref(f.target, 'efek ' + f.jenis + '.target'); ref(f.dari, 'efek ' + f.jenis + '.dari'); ref(f.ke, 'efek ' + f.jenis + '.ke'); if (['panah', 'sorot'].includes(f.jenis) && !f.target) e.push('efek ' + f.jenis + ' butuh target'); if (f.jenis === 'aliran' && !(f.dari && f.ke)) e.push('efek aliran butuh dari dan ke'); if (f.jenis === 'rapikan' && !f.ke) e.push('efek rapikan butuh ke (lemari/server/kotak tujuan)'); }
  for (const a of d.aktor ?? []) { let prev = -1; for (const s of a.aksi ?? []) { if (s.t < prev) e.push('aktor "' + a.id + '": aksi harus berurutan menurut t'); prev = s.t; if (s.a === 'jalan' && !s.ke) e.push('aktor "' + a.id + '": aksi jalan butuh ke:[x,z]'); } }
  return e;
}
