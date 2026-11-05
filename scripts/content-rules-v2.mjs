// content-rules-v2.mjs — aturan konten v2 yang ditegakkan KODE di gerbang Copywriter (ADR-0006, docs/CONTENT-RULES-V2.md).
// Murni: tanpa I/O. Galat berformat "slide N: [R-xx] ..." (awalan "slide N:" wajib tetap di depan; QA mem-parse-nya).
// Aturan R-ANGLE, R-HOOK, R-CTA diperiksa di sini; R-KLAIM (batas fakta angle provokatif) dinilai QA (llm) setelah semua cek kode lolos.

const FORMAL_HOOK = /^\s*(berita|update|breaking|info|kabar|laporan)\b/i;
const HOOK_MARKS = /\?\s*$|\b(kamu|anda|kalian|kita|lo|lu|gue|masih|jangan|stop)\b|\b(tapi|padahal|bukan)\b/i;
const COMPARE = /\b(atau|vs|versus|dibanding|dibandingkan|lawan)\b/i;
const OPINION = /\b(opini|pendapat kami|hot take)\b|\bmenurut (kami|gue|saya|aku)\b/i;
const UNSOURCED_NUMBER = /\d+(?:[.,]\d+)?\s*%|\b\d{2,}(?:[.,]\d+)?\s*(?:juta|ribu|ratus)?\s*(?:pekerja|orang|lowongan|pekerjaan|karyawan)\b/i;
const KEYWORD_CTA = /\b[Kk]omen(?:tar)?\s+["“'‘]?[A-Z0-9][A-Z0-9_-]{2,}\b/;

const textOf = (s) => `${s?.heading ?? ''} ${s?.body ?? ''}`;

/** Berlaku untuk carousel dibuat sejak enforceFromIso, atau yang sudah membawa contentMeta. Konten lama tidak diperiksa ulang. */
export function contentRulesApply(carousel, rules) {
  if (!rules) return false;
  if (carousel?.contentMeta) return true;
  const t = Date.parse(carousel?.createdAt ?? '');
  const from = Date.parse(rules.enforceFromIso ?? '');
  return Number.isFinite(t) && Number.isFinite(from) && t >= from;
}

/** Galat R-ANGLE / R-HOOK / R-CTA untuk satu carousel.json. Kosong = lolos (atau aturan belum berlaku untuk carousel ini). */
export function angleErrors(carousel, rules) {
  if (!contentRulesApply(carousel, rules)) return [];
  const slides = carousel?.slides ?? [];
  const first = slides.find((s) => s.index === 1) ?? slides[0];
  const last = slides.find((s) => s.role === 'cta') ?? slides[slides.length - 1];
  const idx = (s) => s?.index ?? 1;
  const meta = carousel?.contentMeta;
  if (!meta) return [`slide ${idx(first)}: [R-ANGLE] contentMeta wajib (angleType, hookType, ctaType, topic): tanpa itu hasil engagement tidak bisa diatribusikan`];
  const errors = [];
  const angleOk = (rules.angleTypes ?? []).includes(meta.angleType);
  if (!angleOk) errors.push(`slide ${idx(first)}: [R-ANGLE] angleType "${meta.angleType}" bukan salah satu dari ${(rules.angleTypes ?? []).join(', ')}`);
  if (!(rules.ctaTypes ?? []).includes(meta.ctaType)) errors.push(`slide ${idx(last)}: [R-CTA] ctaType "${meta.ctaType}" tidak diizinkan; pilih ${(rules.ctaTypes ?? []).join(', ')}`);

  // R-FUNNEL: setiap konten membawa tahap funnel (playbook agency) agar komposisi dan KPI per tahap bisa dihitung
  if ((rules.funnelStages ?? []).length && !rules.funnelStages.includes(meta.funnelStage)) errors.push(`slide ${idx(first)}: [R-FUNNEL] funnelStage "${meta.funnelStage}" tidak valid; pilih ${rules.funnelStages.join(', ')} sesuai tahap yang ditugaskan brief`);

  // R-HOOK
  const h = String(first?.heading ?? '');
  if (FORMAL_HOOK.test(h) || !HOOK_MARKS.test(h)) errors.push(`slide ${idx(first)}: [R-HOOK] heading slide 1 harus pertanyaan atau pernyataan yang menyentil audiens, bukan judul berita formal (sekarang: "${h.slice(0, 70)}")`);

  // R-ANGLE per tipe
  if (angleOk && meta.angleType === 'tribalism') {
    if (meta.ctaType !== 'ab_choice') errors.push(`slide ${idx(last)}: [R-ANGLE] angle tribalism wajib CTA ab_choice (audiens dipaksa memilih A atau B)`);
    if (!COMPARE.test(textOf(first))) errors.push(`slide ${idx(first)}: [R-ANGLE] angle tribalism wajib memuat pembanding di slide 1 (mis. "A atau B", "A vs B")`);
  }
  if (angleOk && meta.angleType === 'job_threat') {
    for (const s of slides) {
      if (s.role === 'cta') continue;
      const noSource = !Array.isArray(s.sourceRefs) || s.sourceRefs.length === 0;
      if (noSource && UNSOURCED_NUMBER.test(textOf(s))) errors.push(`slide ${idx(s)}: [R-ANGLE] ada angka tentang pekerjaan tanpa sumber (job_threat); tambahkan sourceRefs yang menyebut angka itu atau buang angkanya`);
    }
  }
  if (angleOk && meta.angleType === 'hot_take' && !slides.some((s) => OPINION.test(textOf(s)))) {
    errors.push(`slide ${idx(first)}: [R-ANGLE] hot_take wajib diberi label opini (mis. "opini kami", "menurut kami") di salah satu slide`);
  }

  // R-CTA pada slide terakhir
  if (last) {
    const t = textOf(last);
    if (KEYWORD_CTA.test(t) && !rules.ctaKeywordEnabled) errors.push(`slide ${idx(last)}: [R-CTA] CTA kata kunci ("Komen KATA buat dapat link") dilarang sampai mekanisme pemenuhannya diputuskan owner; pakai pilihan A/B, pertanyaan, atau simpan/bagikan`);
    else if ((rules.ctaTypes ?? []).includes(meta.ctaType)) {
      const ok = meta.ctaType === 'ab_choice' ? ((/\bA\b/.test(t) && /\bB\b/.test(t)) || /\batau\b/i.test(t))
        : meta.ctaType === 'question' ? /\?/.test(t)
          : /simpan|bagikan|kirim|share/i.test(t);
      if (!ok) errors.push(`slide ${idx(last)}: [R-CTA] slide terakhir tidak sesuai ctaType "${meta.ctaType}" (ab_choice: dua pilihan A/B; question: ada tanda tanya; save_share: ajakan simpan/bagikan)`);
    }
  }
  return errors;
}
