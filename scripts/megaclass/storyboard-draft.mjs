// storyboard-draft.mjs — FORMAT BERSAMA Scriptwriter <-> Video Editor untuk video faceless 3D.
// Scriptwriter = sutradara: menulis SEMUA isi adegan (set, kamera, benda, tokoh, aksi, efek) dengan kosakata yang sama persis dengan storyboard.
// Kode menerjemahkan tulisan itu secara mekanis menjadi draf storyboard (koordinat, waktu, angka kamera diisi aturan tetap), sehingga draf
// pasti valid bila brief valid. Video Editor mengeksekusi draf itu sampai video 3D siap review; ia tidak menebak format dan tidak mengarang isi.
import { checkDunia } from './dunia-rules.mjs';
import { checkTalentDirection } from './talent-rules.mjs';

export const SETS = ['kantor', 'studio', 'luar', 'voxel_kantor', 'server_digital'];
export const KAPAN = ['awal', 'tengah', 'akhir'];
/** Posisi bernama (kiri|tengah|kanan dan/atau belakang|depan, mis. "kiri-belakang") agar Scriptwriter tidak menulis koordinat. */
const X = { kiri: -1.8, tengah: 0, kanan: 1.8 };
const Z = { belakang: -3.2, tengah: -1.6, depan: -0.5 };
export const POSISI = ['kiri', 'tengah', 'kanan', 'belakang', 'depan', 'kiri-belakang', 'kanan-belakang', 'kiri-depan', 'kanan-depan'];

/** Koordinat [x, z] dari posisi bernama; null bila tidak dikenal. */
export function slot(p) {
  if (!POSISI.includes(p)) return null;
  let x = 0; let z = Z.tengah;
  for (const w of p.split('-')) { if (w in X) x = X[w]; else if (w === 'belakang' || w === 'depan') z = Z[w]; }
  return [x, z];
}
const r1 = (n) => Math.round(n * 10) / 10;
export const needSeconds = (caption) => Math.ceil(0.5 + 0.3 * String(caption ?? '').trim().split(/\s+/).filter(Boolean).length);

/** adegan (format brief) + narasi + detik + indeks -> { data, errors }. Murni. */
export function compileAdegan(a, { seconds = 6, index = 0 } = {}) {
  const errors = []; const sec = Math.max(3, seconds);
  if (!a || typeof a !== 'object') return { data: null, errors: ['adegan hilang'] };
  const used = new Map(); // posisi -> id (tanpa tabrakan)
  const place = (id, posisi, what) => {
    const xz = slot(posisi);
    if (!xz) { errors.push(`${what} "${id}": posisi "${posisi}" tidak dikenal (pilih: ${POSISI.join(', ')})`); return null; }
    if (used.has(posisi)) errors.push(`"${id}" dan "${used.get(posisi)}" di posisi sama "${posisi}"; pindahkan salah satu`); else used.set(posisi, id);
    return xz;
  };
  const children = new Map();
  const benda = (a.benda ?? []).map((b) => {
    const o = { id: b.id, jenis: b.jenis };
    if (b.pada) { o.pada = b.pada; const k = children.get(b.pada) ?? 0; children.set(b.pada, k + 1); if (k > 0) o.geser = [r1(0.6 * k), 0.1]; }
    else if (b.posisi) { const xz = place(b.id, b.posisi, 'benda'); if (xz) o.di = xz; }
    else errors.push(`benda "${b.id}" butuh posisi atau pada:<id benda lain>`);
    if (b.label) o.label = b.label;
    if (b.jenis === 'grafik') o.nilai = b.nilai ?? [30, 55, 80];
    return o;
  });
  const aktor = (a.aktor ?? []).map((t) => {
    const o = { id: t.id, peran: t.peran, ...(t.baju ? { baju: t.baju } : {}) };
    const xz = place(t.id, t.posisi, 'aktor'); if (xz) o.di = xz;
    o.hadap = t.peran === 'robot' ? 0 : 180;
    const n = (t.aksi ?? []).length;
    o.aksi = (t.aksi ?? []).map((k, i) => {
      const s = { t: r1((i * (sec - 1)) / Math.max(n, 1)), a: k.a };
      if (k.a === 'jalan') { const ke = slot(k.ke); if (!ke) errors.push(`aktor "${t.id}": aksi jalan butuh ke: posisi bernama (${POSISI.join(', ')})`); else s.ke = ke; }
      return s;
    });
    return o;
  });
  const kapan = (k) => ({ awal: 0.5, tengah: r1(sec * 0.45), akhir: r1(sec * 0.72) })[k ?? 'awal'];
  const efek = (a.efek ?? []).map((f) => {
    if (f.kapan && !KAPAN.includes(f.kapan)) errors.push(`efek ${f.jenis}: kapan harus ${KAPAN.join('|')}`);
    const o = { jenis: f.jenis, t: kapan(f.kapan) };
    for (const k of ['target', 'dari', 'ke']) if (f[k]) o[k] = f[k];
    if (f.jenis === 'kertas') o.n = 20; if (f.jenis === 'rapikan') o.n = 18;
    if (f.jenis === 'cahaya') { o.t = 0; o.sampai = sec; }
    if (f.jenis === 'kilat') { o.t = r1(Math.max(0, sec - 1.4)); o.sampai = sec; }
    return o;
  });
  const g = a.kamera?.gaya ?? (index % 2 ? 'dorong' : 'orbit'); const flip = index % 2 ? -1 : 1;
  const fokus = a.kamera?.fokus && a.kamera.fokus !== 'tengah' ? a.kamera.fokus : null;
  const cam = g === 'dorong'
    ? { mode: 'dorong', ...(fokus ? { fokus } : {}), jarak: 9, jarak2: 6.4, dari: 14 * flip, tinggi: 2.9 }
    : { mode: 'orbit', ...(fokus ? { fokus } : {}), jarak: 9.5, dari: 25 * flip, ke: flip > 0 ? 50 : -8, tinggi: 3.0 };
  const data = { set: a.set, cam, benda, aktor, efek };
  if (!SETS.includes(a.set)) errors.push(`set "${a.set}" tidak dikenal (pilih: ${SETS.join(', ')})`);
  if (aktor.length < 1) errors.push('minimal satu aktor');
  errors.push(...checkDunia(data));
  return { data, errors };
}

/** Draf storyboard dari brief: satu adegan "dunia" per adegan brief, urutan sama. Mengembalikan { storyboard, errors[] } (errors berawalan "adegan n:"). */
export function draftStoryboard(brief, { palette = 'navy', secondsPerScene = [3, 12], totalSeconds = [20, 60] } = {}) {
  if (brief.video?.mode === 'talent-studio') return draftTalentStoryboard(brief, { palette, secondsPerScene, totalSeconds });
  const errors = []; const scenes = [];
  (brief.video?.scenes ?? []).forEach((s, i) => {
    const n = i + 1; const need = needSeconds(s.narration);
    const seconds = Math.min(secondsPerScene[1], Math.max(secondsPerScene[0], need, Math.round(s.seconds ?? 0)));
    const c = compileAdegan(s.adegan, { seconds, index: i });
    for (const e of c.errors) errors.push(`adegan ${n}: ${e}`);
    const label = String(s.narration ?? '').trim().split(/\s+/).slice(0, 3).join(' ').slice(0, 24);
    scenes.push({ type: 'dunia', seconds, label, caption: String(s.narration ?? '').trim(), highlight: [], transition: i === 0 ? 'cut' : 'fade', data: c.data ?? {} });
  });
  const total = scenes.reduce((t, s) => t + s.seconds, 0);
  if (total < totalSeconds[0] || total > totalSeconds[1]) errors.push(`durasi video ${total} dtk di luar ${totalSeconds[0]}-${totalSeconds[1]} (atur seconds tiap adegan; waktu baca narasi dihitung otomatis)`);
  return { storyboard: { id: brief.id, format: 'video-faceless', palette, scenes, notes: 'Draf mekanis dari brief Scriptwriter.' }, errors };
}

/** Draf storyboard format talent-studio: satu adegan "talent" per adegan brief (narasi = caption, shot dan kartu dari Scriptwriter). Murni. */
export function draftTalentStoryboard(brief, { palette = 'navy', secondsPerScene = [3, 12], totalSeconds = [20, 60] } = {}) {
  const errors = []; const scenes = []; const bs = brief.video?.scenes ?? [];
  bs.forEach((b, i) => {
    const n = i + 1; const need = needSeconds(b.narration);
    const seconds = Math.min(secondsPerScene[1], Math.max(secondsPerScene[0], need, Math.round(b.seconds ?? 0)));
    const st = b.studio ?? {}; const data = { talent: brief.video.talent, shot: st.shot, mood: st.mood, gesture: st.gesture, ...(st.lokasi ? { lokasi: st.lokasi } : {}), ...(st.properti ? { properti: st.properti } : {}) };
    if (st.broll) data.broll = { ...st.broll };
    const cap = String(b.narration ?? '').trim(); const label = cap.split(/\s+/).slice(0, 3).join(' ').slice(0, 24);
    const mk = String(st.broll?.mark ?? '').split(/\s+/).filter((w) => w && cap.toLowerCase().includes(w.toLowerCase())).sort((x, y) => y.length - x.length).slice(0, 1);
    scenes.push({ type: 'talent', seconds, label, caption: cap, highlight: mk, transition: 'cut', data });
  });
  const allowedText = [brief.hook, ...(brief.story ?? []), ...bs.map((b) => b.narration)].filter(Boolean).join(' ');
  for (const e of checkTalentDirection({ talent: brief.video?.talent, scenes: bs.map((b) => ({ narration: b.narration, shot: b.studio?.shot, mood: b.studio?.mood, gesture: b.studio?.gesture, lokasi: b.studio?.lokasi, properti: b.studio?.properti, broll: b.studio?.broll })), allowedText })) errors.push(e);
  const total = scenes.reduce((t, s) => t + s.seconds, 0);
  if (total < totalSeconds[0] || total > totalSeconds[1]) errors.push(`durasi video ${total} dtk di luar ${totalSeconds[0]}-${totalSeconds[1]} (atur seconds tiap adegan)`);
  const recs = (brief.soundTren ?? []).map((x) => ({ title: x.title, ...(x.artist ? { artist: x.artist } : {}), platform: 'tiktok', why: x.why, source: x.sumber, checkedAt: x.tanggal }));
  return { storyboard: { id: brief.id, format: 'video-faceless', palette, scenes, ...(recs.length ? { sound: { recommendations: recs } } : {}), notes: 'Draf mekanis talent-studio dari brief Scriptwriter.' }, errors };
}
