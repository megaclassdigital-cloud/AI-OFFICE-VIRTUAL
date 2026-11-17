// storyboard-checks.mjs — pemeriksaan DETERMINISTIK storyboard video Mega Class (tanpa LLM). Hasil: { ok, errors[], warnings[] }.
import { validate } from '../../schemas/validate.mjs';
import { briefTexts, contrast, forbiddenIn, loadTemplates } from './checks.mjs';
import { checkDunia } from './dunia-rules.mjs';
import { brollTexts, checkTalentDirection } from './talent-rules.mjs';

const schemaErrs = (v) => v.errors.map((e) => `${e.path || '/'} ${e.message}`);
const digitsOf = (s) => String(s ?? '').match(/\d[\d.,]*/g)?.map((x) => x.replace(/[^\d]/g, '')) ?? [];
const REQUIRED = { hook: ['title'], angka: ['value', 'unit'], alur: ['nodes'], perbandingan: ['left', 'right'], bar: ['bars'], ikon: ['icon'], cta: ['title'], iso: ['bars'], kubus3d: ['nodes'], dunia: ['set', 'cam', 'benda'], talent: ['talent', 'shot'] };
/** Teks yang tampil di sebuah adegan (untuk pola terlarang dan angka). */
export const sceneTexts = (s) => {
  const d = s.data ?? {};
  return [s.label, s.caption, d.title, d.subtitle, d.value, d.unit, d.source, ...(d.nodes ?? []), d.left?.title, ...(d.left?.items ?? []), d.right?.title, ...(d.right?.items ?? []), ...(d.bars ?? []).flatMap((b) => [b.label, b.text]), ...(d.callouts ?? []), ...(d.benda ?? []).map((b) => b.label), ...brollTexts(d.broll)].filter(Boolean).map(String);
};

export function checkStoryboard(sb, brief, planItem = null, tpl = loadTemplates()) {
  const errors = []; const warnings = [];
  const v = validate('megaclass-storyboard', sb);
  if (!v.ok) return { ok: false, errors: schemaErrs(v), warnings };
  if (sb.id !== brief.id) errors.push(`id storyboard ${sb.id} ≠ id brief ${brief.id}`);
  if (planItem && planItem.format !== 'video-faceless') errors.push(`butir ${planItem.id} berformat ${planItem.format}, bukan video-faceless`);
  const S = tpl.scenes; const [minS, maxS] = S.secondsPerScene; let total = 0;
  const briefNums = new Set(digitsOf(briefTexts(brief).join(' ')));
  if (sb.scenes.length > S.maxScenes) errors.push(`maksimal ${S.maxScenes} adegan`);
  sb.scenes.forEach((s, i) => {
    const n = i + 1; total += s.seconds;
    if (s.seconds < minS || s.seconds > maxS) errors.push(`adegan ${n}: seconds ${s.seconds} di luar ${minS}-${maxS}`);
    for (const k of REQUIRED[s.type] ?? []) { const val = s.data?.[k]; if (val == null || (Array.isArray(val) ? !val.length : typeof val === 'string' && !val.trim())) errors.push(`adegan ${n} (${s.type}): data.${k} wajib`); }
    // Waktu baca (skill video-quality): 0,5 dtk + 0,3 dtk per kata caption. Pembulatan ke atas ke detik bulat karena seconds berupa bilangan.
    const need = Math.ceil(0.5 + 0.3 * s.caption.trim().split(/\s+/).filter(Boolean).length);
    if (s.seconds < need) errors.push(`adegan ${n}: seconds ${s.seconds} terlalu singkat untuk caption ${s.caption.trim().split(/\s+/).length} kata (waktu baca minimal ${need} dtk; perpanjang atau ringkas caption)`);
    if (s.caption.length > S.caption.maxChars) errors.push(`adegan ${n}: caption ${s.caption.length} > ${S.caption.maxChars} karakter (ringkas; tidak dipotong diam-diam)`);
    if ((s.label ?? '').length > S.label.maxChars) errors.push(`adegan ${n}: label ${s.label.length} > ${S.label.maxChars} karakter`);
    if ((s.highlight ?? []).length > S.caption.maxHighlight) errors.push(`adegan ${n}: maksimal ${S.caption.maxHighlight} kata sorotan`);
    for (const h of s.highlight ?? []) if (!s.caption.toLowerCase().includes(h.toLowerCase())) errors.push(`adegan ${n}: kata sorotan "${h}" tidak ada di caption`);
    if (s.data?.icon && !tpl.icons.includes(s.data.icon)) errors.push(`adegan ${n}: ikon "${s.data.icon}" tidak ada di set lokal`);
    if (s.type === 'angka' && s.data?.value && !/\d/.test(s.data.value)) errors.push(`adegan ${n}: data.value harus berisi angka`);
    if (s.palette && !tpl.scenePalettes[s.palette]) errors.push(`adegan ${n}: palet "${s.palette}" tidak ada`);
    const texts = sceneTexts(s);
    for (const t of texts) for (const f of forbiddenIn(t)) errors.push(`adegan ${n}: ${f}`);
    // Angka harus berasal dari brief (anti karangan). Angka bar/persentase adalah visual dan tidak diperiksa; hanya teks yang tampil.
    for (const d of new Set(digitsOf(texts.join(' ')))) if (d.length >= 2 && !briefNums.has(d)) errors.push(`adegan ${n}: angka "${d}" tidak ada di brief (jangan menambah angka)`);
  });
  { // Caption/subtitle yang menyalin judul di layar membuang ruang: yang kedua harus MENAMBAH informasi (MC-003: 3 dari 7 adegan menampilkan kalimat yang sama dua kali).
    const wset = (t) => new Set(String(t ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
    const sim = (a, b) => { const A = wset(a); const B = wset(b); if (!A.size || !B.size) return 0; let k = 0; for (const w of A) if (B.has(w)) k++; return k / Math.min(A.size, B.size); };
    const dup = sb.scenes.map((s, i) => [i + 1, s]).filter(([, s]) => s.data?.title && sim(s.caption, s.data.title) >= 0.85).map(([n]) => n);
    if (dup.length >= 2) errors.push(`adegan ${dup.join(', ')}: caption menyalin judul di layar; caption harus MENAMBAH informasi (akibat, contoh, fakta dari brief), bukan mengulang judul`);
  }
  errors.push(...checkAgainstBrief(sb, brief));
  const isTalent = sb.scenes.some((x) => x.type === 'talent');
  if (isTalent) errors.push(...checkTalentStoryboard(sb, brief, planItem));
  if (isTalent || (brief.video?.scenes ?? []).some((x) => x.adegan)) { const cap = sb.scenes.at(-1)?.caption ?? ''; for (const [re, w] of [[/follow/i, 'follow'], [/like|suka/i, 'like'], [/komen/i, 'komen']]) if (!re.test(cap)) errors.push('adegan terakhir: caption wajib memuat "' + w + '" (CTA agresif: follow, like, komen)'); }
  if (total < tpl.scenes.totalSeconds[0] || total > tpl.scenes.totalSeconds[1]) errors.push(`durasi video ${total} dtk di luar ${tpl.scenes.totalSeconds[0]}-${tpl.scenes.totalSeconds[1]}`);
  if (sb.scenes[0] && !['hook', 'dunia', 'talent'].includes(sb.scenes[0].type)) errors.push('adegan pertama harus bertipe "hook", "dunia", atau "talent"');
  sb.scenes.forEach((s, i) => { if (s.type === 'dunia') for (const e of checkDunia(s.data ?? {})) errors.push(`adegan ${i + 1} (dunia): ${e}`); });
  if (!isTalent && planItem && ['wa', 'web'].includes(planItem.cta) && sb.scenes.at(-1)?.type !== 'cta') errors.push(`CTA ${planItem.cta}: adegan terakhir harus bertipe "cta" (kode memasang situs dan nomor)`);
  for (const k of new Set([sb.palette, ...sb.scenes.map((s) => s.palette).filter(Boolean)])) {
    const p = tpl.scenePalettes[k]; if (!p) { errors.push(`palet "${k}" tidak ada`); continue; }
    for (const [a, b, label] of [[p.text, p.bg, 'teks/latar'], [p.accent, p.bg, 'aksen/latar'], [p.subText, p.subBg, 'subtitle'], [p.hl, p.subBg, 'sorotan/subtitle'], [p.pillText, p.pillBg, 'label']]) { const c = contrast(a, b); if (c < tpl.minContrast) errors.push(`kontras ${label} ${c.toFixed(1)} < ${tpl.minContrast} pada palet ${k}`); }
  }
  if (!isTalent && !sb.scenes.some((s) => s.type === 'angka') && briefNums.size) warnings.push('brief memuat angka tetapi tidak ada adegan "angka"');
  const slow = sb.scenes.filter((s) => s.seconds > 9).length; if (slow > 2) warnings.push(`${slow} adegan lebih dari 9 detik; irama mungkin lambat`);
  const sameType = !isTalent && sb.scenes.some((s, i) => i > 1 && s.type === sb.scenes[i - 1].type && s.type === sb.scenes[i - 2].type); if (sameType) warnings.push('tiga adegan berturut-turut bertipe sama; variasikan');
  return { ok: errors.length === 0, errors, warnings };
}

export { checkDunia };

/** Video Editor mengeksekusi skrip Scriptwriter: storyboard harus setia pada isi adegan yang ditulis sutradara (set, tokoh, benda, aksi, efek, narasi). Angka kamera, waktu, sfx, dan musik boleh diatur. */
export function checkAgainstBrief(sb, brief) {
  const e = []; const bs = brief.video?.scenes ?? []; if (!bs.some((x) => x.adegan)) return e;
  if (sb.scenes.length !== bs.length) { e.push('jumlah adegan storyboard (' + sb.scenes.length + ') harus sama dengan adegan brief (' + bs.length + '), urutan sama (Scriptwriter yang menentukan adegan)'); return e; }
  const same = (p, q) => p.length === q.length && p.every((v, i) => v === q[i]);
  bs.forEach((b, i) => {
    const a = b.adegan; if (!a) return; const s = sb.scenes[i]; const n = i + 1;
    if (s.type !== 'dunia') { e.push('adegan ' + n + ': brief memberi arahan adegan 3D, tipe harus "dunia"'); return; }
    const d = s.data ?? {};
    if (s.caption.trim() !== String(b.narration ?? '').trim()) e.push('adegan ' + n + ': caption harus sama persis dengan narasi Scriptwriter (narasi = suara = caption)');
    if (d.set !== a.set) e.push('adegan ' + n + ': set harus "' + a.set + '" sesuai Scriptwriter (dapat "' + d.set + '")');
    for (const t of a.aktor) { const m = (d.aktor ?? []).find((x) => x.id === t.id); if (!m) { e.push('adegan ' + n + ': aktor "' + t.id + '" (' + t.peran + ') dari Scriptwriter tidak ada di data.aktor (id sama)'); continue; } if (m.peran !== t.peran) e.push('adegan ' + n + ': peran aktor "' + t.id + '" harus ' + t.peran); if (!same((m.aksi ?? []).map((k) => k.a), t.aksi.map((k) => k.a))) e.push('adegan ' + n + ': aksi aktor "' + t.id + '" harus urut ' + t.aksi.map((k) => k.a).join(' > ') + ' (dapat ' + (m.aksi ?? []).map((k) => k.a).join(' > ') + ')'); }
    if ((d.aktor ?? []).length !== a.aktor.length) e.push('adegan ' + n + ': jumlah aktor harus ' + a.aktor.length + ' sesuai Scriptwriter (jangan menambah atau mengurangi)');
    const ids = (d.benda ?? []).map((x) => x.id + ':' + x.jenis).sort(); const want = (a.benda ?? []).map((x) => x.id + ':' + x.jenis).sort();
    if (!same(ids, want)) e.push('adegan ' + n + ': benda harus persis ' + (want.join(', ') || '(tanpa benda)') + ' sesuai Scriptwriter');
    const fx = (d.efek ?? []).map((x) => x.jenis).sort(); const wfx = (a.efek ?? []).map((x) => x.jenis).sort();
    if (!same(fx, wfx)) e.push('adegan ' + n + ': efek harus persis ' + (wfx.join(', ') || '(tanpa efek)') + ' sesuai Scriptwriter');
  });
  return e;
}

/** Format talent-studio: satu talent per video, sama dengan brief; semua adegan bertipe talent; arahan shot/kartu lolos aturan bersama; setia pada brief (narasi = caption). */
export function checkTalentStoryboard(sb, brief, planItem = null) {
  const e = []; const sc = sb.scenes;
  if (brief.video?.mode !== 'talent-studio') e.push('storyboard bertipe talent tetapi brief.video.mode bukan "talent-studio"');
  const bad = sc.map((s, i) => [i + 1, s.type]).filter(([, t]) => t !== 'talent').map(([n]) => n);
  if (bad.length) e.push('adegan ' + bad.join(', ') + ': semua adegan harus bertipe "talent" (jangan campur format)');
  const names = new Set(sc.map((s) => s.data?.talent)); if (names.size > 1) e.push('satu video = satu talent; storyboard memuat ' + [...names].join(' dan '));
  { // R-SOUND-TREN: sound yang sedang naik di platform wajib DICARI (bukan dikarang): sound.recommendations >= 1, sumber https, dicek <= 14 hari
    const recs = sb.sound?.recommendations ?? [];
    if (!recs.length) e.push('video talent wajib punya sound.recommendations (minimal 1 sound TikTok yang sedang tren: title, artist, platform "tiktok", why, source URL halaman yang kamu buka, checkedAt YYYY-MM-DD). Cari lewat web; owner memasangnya saat upload');
    recs.forEach((r, i) => {
      let okHost = false; try { const u = new URL(r.source); okHost = u.protocol === 'https:' && u.hostname.includes('.') && !/(^|.)(example.(com|org|net)|localhost)$/i.test(u.hostname); } catch { /* url rusak */ }
      if (!okHost) e.push(`sound.recommendations[${i}].source harus URL https halaman nyata`);
      const days = (Date.now() - Date.parse(String(r.checkedAt) + 'T00:00:00Z')) / 86400000;
      if (!Number.isFinite(days) || days > 14 || days < -1) e.push(`sound.recommendations[${i}].checkedAt harus YYYY-MM-DD dalam 14 hari terakhir (dapat "${r.checkedAt ?? ''}")`);
    });
  }
  if (brief.video?.talent && !names.has(brief.video.talent)) e.push('talent harus "' + brief.video.talent + '" sesuai brief');
  const allowedText = [...briefTexts(brief), brief.hook, ...(brief.story ?? []), ...(planItem?.sumber ?? []).map((x) => (x.judul ?? '') + ' ' + (x.ringkasan ?? ''))].filter(Boolean).join(' ');
  e.push(...checkTalentDirection({ talent: [...names][0], scenes: sc.map((s) => ({ narration: s.caption, shot: s.data?.shot, mood: s.data?.mood, gesture: s.data?.gesture, broll: s.data?.broll })), allowedText }));
  const bs = brief.video?.scenes ?? [];
  if (bs.length !== sc.length) e.push('jumlah adegan storyboard (' + sc.length + ') harus sama dengan brief (' + bs.length + ')');
  else bs.forEach((b, i) => {
    const n = i + 1; const d = sc[i].data ?? {};
    if (sc[i].caption.trim() !== String(b.narration ?? '').trim()) e.push('adegan ' + n + ': caption harus sama persis dengan narasi Scriptwriter');
    if (b.studio && d.shot !== b.studio.shot) e.push('adegan ' + n + ': shot harus "' + b.studio.shot + '" sesuai Scriptwriter');
    if (!!b.studio?.broll !== !!d.broll) e.push('adegan ' + n + ': kartu B-roll ' + (b.studio?.broll ? 'harus ada' : 'tidak boleh ditambah') + ' sesuai Scriptwriter');
    else if (b.studio?.broll && ((b.studio.broll.kind !== d.broll.kind && !(b.studio.broll.kind === 'tangkapan' && d.broll.kind === 'kartu')) || b.studio.broll.title !== d.broll.title)) e.push('adegan ' + n + ': isi kartu (kind, title) harus sama dengan Scriptwriter (satu-satunya pengecualian: tangkapan yang gagal diambil boleh diganti kartu biasa dengan title sama)');
  });
  return e;
}
