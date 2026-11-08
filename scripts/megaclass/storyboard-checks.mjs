// storyboard-checks.mjs — pemeriksaan DETERMINISTIK storyboard video Mega Class (tanpa LLM). Hasil: { ok, errors[], warnings[] }.
import { validate } from '../../schemas/validate.mjs';
import { briefTexts, contrast, forbiddenIn, loadTemplates } from './checks.mjs';

const schemaErrs = (v) => v.errors.map((e) => `${e.path || '/'} ${e.message}`);
const digitsOf = (s) => String(s ?? '').match(/\d[\d.,]*/g)?.map((x) => x.replace(/[^\d]/g, '')) ?? [];
const REQUIRED = { hook: ['title'], angka: ['value', 'unit'], alur: ['nodes'], perbandingan: ['left', 'right'], bar: ['bars'], ikon: ['icon'], cta: ['title'] };
/** Teks yang tampil di sebuah adegan (untuk pola terlarang dan angka). */
export const sceneTexts = (s) => {
  const d = s.data ?? {};
  return [s.label, s.caption, d.title, d.subtitle, d.value, d.unit, d.source, ...(d.nodes ?? []), d.left?.title, ...(d.left?.items ?? []), d.right?.title, ...(d.right?.items ?? []), ...(d.bars ?? []).flatMap((b) => [b.label, b.text]), ...(d.callouts ?? [])].filter(Boolean).map(String);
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
  if (total < tpl.scenes.totalSeconds[0] || total > tpl.scenes.totalSeconds[1]) errors.push(`durasi video ${total} dtk di luar ${tpl.scenes.totalSeconds[0]}-${tpl.scenes.totalSeconds[1]}`);
  if (sb.scenes[0] && sb.scenes[0].type !== 'hook') errors.push('adegan pertama harus bertipe "hook"');
  if (planItem && ['wa', 'web'].includes(planItem.cta) && sb.scenes.at(-1)?.type !== 'cta') errors.push(`CTA ${planItem.cta}: adegan terakhir harus bertipe "cta" (kode memasang situs dan nomor)`);
  for (const k of new Set([sb.palette, ...sb.scenes.map((s) => s.palette).filter(Boolean)])) {
    const p = tpl.scenePalettes[k]; if (!p) { errors.push(`palet "${k}" tidak ada`); continue; }
    for (const [a, b, label] of [[p.text, p.bg, 'teks/latar'], [p.accent, p.bg, 'aksen/latar'], [p.subText, p.subBg, 'subtitle'], [p.hl, p.subBg, 'sorotan/subtitle'], [p.pillText, p.pillBg, 'label']]) { const c = contrast(a, b); if (c < tpl.minContrast) errors.push(`kontras ${label} ${c.toFixed(1)} < ${tpl.minContrast} pada palet ${k}`); }
  }
  if (!sb.scenes.some((s) => s.type === 'angka') && briefNums.size) warnings.push('brief memuat angka tetapi tidak ada adegan "angka"');
  const slow = sb.scenes.filter((s) => s.seconds > 9).length; if (slow > 2) warnings.push(`${slow} adegan lebih dari 9 detik; irama mungkin lambat`);
  const sameType = sb.scenes.some((s, i) => i > 1 && s.type === sb.scenes[i - 1].type && s.type === sb.scenes[i - 2].type); if (sameType) warnings.push('tiga adegan berturut-turut bertipe sama; variasikan');
  return { ok: errors.length === 0, errors, warnings };
}
