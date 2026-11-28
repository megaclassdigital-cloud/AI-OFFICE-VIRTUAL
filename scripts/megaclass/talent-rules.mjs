// talent-rules.mjs — aturan format talent-studio yang dipakai bersama pemeriksa brief (Scriptwriter) dan pemeriksa storyboard (Video Editor). Tanpa impor lain.
export const TALENTS = ['cowok', 'cewek', 'stickman', 'mograf'];
/** mograf = tanpa tokoh: motion graphic berpewaktu kata mengikuti audio (uji format 20 Nov 2026). Tiap adegan WAJIB satu kartu, shot/mood/gesture diabaikan. */
export const isMograf = (t) => t === 'mograf';
/** stickman = DRAMA monolog (bukan presenter studio): satu tokoh bulat bercerita di berbagai lokasi dengan properti; kartu data hanya bila perlu. */
export const isStickman = (t) => t === 'stickman';
export const LOKASI = ['kantor', 'kafe', 'pasar', 'rumah', 'jalan', 'toko', 'malam'];
export const PROPERTI = ['laptop', 'ponsel', 'uang', 'dokumen', 'keranjang', 'grafik', 'gembok', 'jam'];
export const SHOTS = ['wide', 'mcu', 'cu'];
export const BROLL_KINDS = ['kartu', 'angka', 'daftar', 'pertanyaan', 'ikon', 'mockup', 'grafik', 'fakta', 'perbandingan', 'tangkapan'];
/** Footage nyata (screenshot hasil pencarian/halaman web, diambil KODE lewat browser; lihat footage.mjs). */
export const FOOTAGE_OBJEK = ['foto', 'produk', 'merek', 'halaman'];
/** Ekspresi dan gerak tubuh talent (14 Nov 2026; sebelumnya talent hanya mengangguk dan membuka mulut). */
export const MOODS = ['netral', 'senyum', 'kaget', 'serius', 'mikir', 'antusias'];
export const GESTURES = ['diam', 'tunjuk', 'buka', 'tegas', 'dada', 'angguk'];
export const MOCKUPS = ['web', 'chat', 'dashboard', 'ponsel'];
export const ICONS = ['uang', 'jam', 'alert', 'web', 'chat', 'keranjang', 'target', 'kunci', 'grafik', 'orang'];
export const LATARS = ['terang', 'gelap', 'biru', 'hangat'];
export const TRANSISI = ['cut', 'slide', 'zoom', 'flash'];
/** Kartu yang memuat DATA: wajib bersumber (nama + url https) supaya angka bisa ditelusuri; tidak boleh karangan. */
export const DATA_KINDS = ['angka', 'fakta', 'grafik'];
const digits = (s) => String(s ?? '').match(/\d[\d.,]*/g)?.map((x) => x.replace(/[^\d]/g, '')).filter(Boolean) ?? [];
export const brollTexts = (b) => (b ? [b.title, b.sub, b.mark, b.value, b.unit, b.left, b.right, ...(b.items ?? []), ...(b.choices ?? []), ...(b.values ?? []).map(String)].filter((x) => x != null && x !== '').map(String) : []);
const okUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !/(^|\.)(example\.(com|org|net)|localhost)$/i.test(x.hostname) && x.hostname.includes('.'); } catch { return false; } };

/**
 * talent: 'cowok'|'cewek'. scenes: [{ narration, shot, broll? }] urut adegan. allowedText: teks hook/cerita/narasi/sumber (untuk angka di kartu).
 * Mengembalikan daftar galat (string). Kode menolak, tidak menebak.
 */
export function checkTalentDirection({ talent, scenes, allowedText = '' }) {
  const e = [];
  if (!TALENTS.includes(talent)) e.push(`talent harus salah satu dari ${TALENTS.join('|')} (satu video = satu talent; dapat "${talent ?? ''}")`);
  const n = scenes.length; const allowed = new Set(digits(allowedText));
  const mog = isMograf(talent); const stk = isStickman(talent);
  scenes.forEach((s, i) => {
    const k = i + 1;
    if (mog) { if (!s.broll) e.push(`adegan ${k}: format mograf wajib satu kartu (broll) di setiap adegan; tidak ada tokoh yang bisa mengisi layar`); }
    else if (!SHOTS.includes(s.shot)) e.push(`adegan ${k}: shot harus ${SHOTS.join('|')} (dapat "${s.shot ?? ''}")`);
    if (!mog && !MOODS.includes(s.mood)) e.push(`adegan ${k}: mood wajib salah satu dari ${MOODS.join('|')} (ekspresi wajah; dapat "${s.mood ?? ''}")`);
    if (mog) { /* tidak ada tokoh */ } else if (!GESTURES.includes(s.gesture)) e.push(`adegan ${k}: gesture wajib salah satu dari ${GESTURES.join('|')} (gerak tangan/tubuh; dapat "${s.gesture ?? ''}")`);
    else if (s.shot === 'cu' && !['diam', 'angguk'].includes(s.gesture)) e.push(`adegan ${k}: shot cu hanya menampilkan wajah; gesture tangan (${s.gesture}) tidak terlihat, pakai diam/angguk atau shot mcu/wide`);
    if (!mog && i > 0 && s.shot && s.shot === scenes[i - 1].shot) e.push(`adegan ${k}: shot sama dengan adegan sebelumnya ("${s.shot}"); ganti ukuran shot agar terasa potongan (jump cut)`);
    if (stk) {
      if (!LOKASI.includes(s.lokasi)) e.push(`adegan ${k}: stickman drama wajib lokasi salah satu dari ${LOKASI.join('|')} (latar cerita; dapat "${s.lokasi ?? ''}")`);
      if (s.properti != null && (!Array.isArray(s.properti) || s.properti.length > 2 || s.properti.some((p) => !PROPERTI.includes(p)))) e.push(`adegan ${k}: properti harus daftar maksimal 2 dari ${PROPERTI.join('|')}`);
    }
    const b = s.broll; if (!b) return;
    if (!BROLL_KINDS.includes(b.kind)) { e.push(`adegan ${k}: broll.kind harus ${BROLL_KINDS.join('|')}`); return; }
    const words = String(s.narration ?? '').trim().split(/\s+/).filter(Boolean).length;
    const after = b.after ?? 3;
    if (!mog && (!Number.isInteger(after) || after < 1 || after >= words)) e.push(`adegan ${k}: broll.after (${after}) harus bilangan bulat 1..${Math.max(1, words - 1)} (jumlah kata A-roll sebelum potong ke kartu)`);
    if (b.kind === 'kartu' && !b.title) e.push(`adegan ${k}: kartu butuh title`);
    if (b.kind === 'angka' && !(b.value && b.unit)) e.push(`adegan ${k}: angka butuh value dan unit`);
    if (b.kind === 'daftar' && (!b.title || (b.items ?? []).length < 2)) e.push(`adegan ${k}: daftar butuh title dan 2-3 items`);
    if (b.kind === 'pertanyaan' && (!b.title || (b.choices ?? []).length !== 2)) e.push(`adegan ${k}: pertanyaan butuh title dan tepat 2 choices (pilihan A/B, bukan keyword)`);
    if (b.kind === 'ikon' && (!b.title || !ICONS.includes(b.icon))) e.push(`adegan ${k}: ikon butuh title dan icon salah satu dari ${ICONS.join('|')}`);
    if (b.kind === 'mockup' && (!MOCKUPS.includes(b.jenis) || !b.title || (b.items ?? []).length < 2)) e.push(`adegan ${k}: mockup butuh jenis (${MOCKUPS.join('|')}), title, dan 2-3 items`);
    if (b.kind === 'grafik' && (!b.title || (b.items ?? []).length < 2 || (b.values ?? []).length !== (b.items ?? []).length)) e.push(`adegan ${k}: grafik butuh title, 2-4 items (label), dan values sama banyak (angka)`);
    if (b.kind === 'fakta' && !(b.value && b.unit && b.title)) e.push(`adegan ${k}: fakta butuh value, unit, dan title`);
    if (b.kind === 'perbandingan' && !(b.title && b.left && b.right)) e.push(`adegan ${k}: perbandingan butuh title, left, dan right`);
    if (b.kind === 'tangkapan') {
      if (!b.title) e.push(`adegan ${k}: tangkapan butuh title (keterangan singkat gambar)`);
      if (!FOOTAGE_OBJEK.includes(b.objek)) e.push(`adegan ${k}: tangkapan butuh objek salah satu dari ${FOOTAGE_OBJEK.join('|')} (dapat "${b.objek ?? ''}")`);
      else if (b.objek === 'halaman') { if (!okUrl(b.url)) e.push(`adegan ${k}: tangkapan objek halaman butuh url https yang valid (halaman yang benar-benar ada; bukan example.com)`); }
      else { if (String(b.query ?? '').trim().length < 3) e.push(`adegan ${k}: tangkapan butuh query pencarian gambar (min 3 huruf, istilah umum dan spesifik)`); if (b.objek === 'merek' && !b.merek) e.push(`adegan ${k}: tangkapan objek merek butuh nama merek resmi di field merek`); }
      if (b.url && !okUrl(b.url)) e.push(`adegan ${k}: url tangkapan harus https yang valid`);
    }
    if (DATA_KINDS.includes(b.kind)) { if (!b.sumber?.nama || !okUrl(b.sumber?.url)) e.push(`adegan ${k}: kartu ${b.kind} memuat data, wajib sumber {nama, url https} dari halaman yang benar-benar dibuka (cari dan buka sumbernya; jangan mengarang atau memakai example.com)`); }
    else if (b.sumber && !okUrl(b.sumber.url)) e.push(`adegan ${k}: sumber.url harus https yang valid`);
    if (b.latar && !LATARS.includes(b.latar)) e.push(`adegan ${k}: latar harus ${LATARS.join('|')}`);
    if (b.transisi && !TRANSISI.includes(b.transisi)) e.push(`adegan ${k}: transisi harus ${TRANSISI.join('|')}`);
    if (b.mark && !String(b.title ?? '').toLowerCase().includes(String(b.mark).toLowerCase())) e.push(`adegan ${k}: broll.mark "${b.mark}" tidak ada di title`);
    for (const d of new Set(digits(brollTexts(b).join(' ')))) if (d.length >= 1 && !allowed.has(d)) e.push(`adegan ${k}: angka "${d}" di kartu tidak ada di narasi/hook/cerita/sumber (jangan mengarang angka)`);
  });
  if (n && !mog && !['cu', 'mcu'].includes(scenes[0].shot)) e.push('adegan 1: shot pembuka harus cu atau mcu (wajah dekat, hook)');
  const withB = scenes.filter((s) => s.broll).length;
  if (!mog && !stk && n >= 4 && withB < Math.ceil(n / 2)) e.push(`kartu B-roll kurang: ${withB} dari ${n} adegan (minimal ${Math.ceil(n / 2)}); selingi talent dengan kartu pendukung`);
  if (!mog && !stk) for (let i = 2; i < n; i++) if (!scenes[i].broll && !scenes[i - 1].broll && !scenes[i - 2].broll) { e.push(`adegan ${i - 1}-${i + 1}: tiga adegan berturut-turut tanpa kartu B-roll; monoton`); break; }
  if (stk) { const lk = new Set(scenes.map((x) => x.lokasi)); if (n >= 5 && lk.size < 2) e.push('stickman drama: lokasi tidak pernah berganti; cerita harus berpindah minimal ke 2 lokasi'); const pr = scenes.filter((x) => x.properti?.length).length; if (n >= 4 && pr < Math.ceil(n / 2)) e.push(`properti kurang (${pr} dari ${n} adegan; minimal ${Math.ceil(n / 2)}): benda di atas meja membuat cerita terlihat`); if (withB > 3) e.push(`stickman drama: kartu maksimal 3 per video (dapat ${withB}); cerita dibawa tokoh dan properti`); }
  if (withB > (mog ? 9 : stk ? 3 : 6)) e.push(`terlalu banyak kartu (${withB}); maksimal ${mog ? 9 : 6} per video`);
  { // VARIASI (L5, 14 Nov 2026): semua kartu sejenis = monoton
    const kinds = scenes.map((s) => s.broll?.kind).filter(Boolean); const distinct = new Set(kinds);
    if (withB >= 3 && distinct.size < Math.min(3, withB)) e.push(`jenis kartu kurang beragam (${[...distinct].join(', ') || '-'}); pakai minimal 3 jenis berbeda dari ${BROLL_KINDS.join('|')}`);
    for (const kd of distinct) if (kinds.filter((x) => x === kd).length > (mog ? 3 : 2)) e.push(`kartu "${kd}" dipakai lebih dari ${mog ? 3 : 2} kali; variasikan jenis kartu`);
    for (let i = 1; i < n; i++) if (scenes[i].broll && scenes[i - 1].broll && scenes[i].broll.kind === scenes[i - 1].broll.kind) { e.push(`adegan ${i}-${i + 1}: dua kartu berturut-turut sejenis (${scenes[i].broll.kind})`); break; }
    if (n >= 5 && !mog) {
      const mo = new Set(scenes.map((s) => s.mood)); if (mo.size < 3) e.push(`mood kurang beragam (${[...mo].join(', ')}); ekspresi harus berubah mengikuti emosi cerita (minimal 3 jenis)`);
      const ge = new Set(scenes.map((s) => s.gesture)); if (ge.size < 3) e.push(`gesture kurang beragam (${[...ge].join(', ')}); minimal 3 jenis agar tubuh talent tidak kaku`);
      for (let i = 2; i < n; i++) if (scenes[i].gesture === 'diam' && scenes[i - 1].gesture === 'diam' && scenes[i - 2].gesture === 'diam') { e.push(`adegan ${i - 1}-${i + 1}: tiga gesture 'diam' berturut-turut; kaku`); break; }
    }
  }
  return e;
}
