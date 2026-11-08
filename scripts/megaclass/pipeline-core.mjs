// pipeline-core.mjs — mesin status MURNI jalur produksi Mega Class Digital (tanpa I/O, tanpa LLM).
// Jalur per konten (butir rencana MC-n):  scriptwriter → designer → (render oleh KODE) → qa → menunggu owner.
// Manager menyusun rencana (di luar mesin ini; kode memvalidasi lewat plan-core). Approval TIDAK ada di sini: hanya owner (owner-gate).
// Kegagalan: percobaan ulang terbatas, putaran QA maksimal 2 lalu diteruskan ke owner dengan catatan tersisa, selebihnya blokir.

export const STAGES = ['scriptwriter', 'designer', 'video-editor', 'qa'];
export const STAGE_AGENT = { scriptwriter: 'Scriptwriter', designer: 'Designer', 'video-editor': 'Video Editor', qa: 'QA' };
/** Tahap rancangan visual: video faceless dikerjakan Video Editor (storyboard), format lain oleh Designer (desain slide). */
export const designStage = (format) => (format === 'video-faceless' ? 'video-editor' : 'designer');
export const LIMITS = Object.freeze({ stageTimeoutMs: 30 * 60_000, maxStageAttempts: 3, maxQaLoops: 2, maxInvalidOutputs: 2, maxActive: 2 });
export const STAGE_OUTPUT = Object.freeze({
  scriptwriter: { file: 'brief.json', schema: 'megaclass-brief' },
  designer: { file: 'design.json', schema: 'megaclass-design' },
  'video-editor': { file: 'storyboard.json', schema: 'megaclass-storyboard' },
  qa: { file: 'qa-result.json', schema: null },
});
export const TRANSIENT_RE = /\b50[0-4]\b|high demand|overloaded|unavailable|temporar|timed? ?out|econnreset|etimedout|rate.?limit|too many requests|\b429\b|quota|usage limit|acpx_session_init_failed|ensure_session|cannot connect|network/i;
export const isTransient = (t) => TRANSIENT_RE.test(String(t ?? ''));

export const newJob = ({ id, nowMs }) => ({ id, phase: 'queued', stageIndex: -1, stageIssueId: null, createdMs: nowMs, stageStartedMs: null, attempts: 0, invalid: 0, qaLoops: 0, remaining: [], history: [] });

const note = (j, text, nowMs) => { j.history = [...(j.history ?? []), { at: nowMs, text }].slice(-30); };
const startStage = (j, stage, facts, actions, feedback = null) => {
  j.phase = 'running'; j.stageIndex = STAGES.indexOf(stage); j.stageIssueId = null; j.stageStartedMs = facts.nowMs; j.attempts = 0; j.invalid = 0;
  actions.push({ type: 'createStage', stage, feedback });
};

export function qaFeedbackText(notes, to, round) {
  const list = (Array.isArray(notes) ? notes : [notes]).map((n, i) => `${i + 1}. ${n}`).join('\n');
  return `Putaran perbaikan ${round}/${LIMITS.maxQaLoops} dari QA untuk ${to === 'scriptwriter' ? 'naskah' : 'desain'}:\n${list}\nPerbaiki HANYA hal ini; jangan mengubah bagian lain.`;
}

/**
 * Satu keputusan. facts: { nowMs, stage: {status, failed, error}|null, output: {ok, errors, qaReturn, fatal}|null, render: {ok, errors}|null }.
 * Mengembalikan { job, actions }; action: createStage | retryStage | render | comment | awaitOwner | block.
 */
export function step(job, facts) {
  const j = { ...job }; const actions = [];
  if (j.phase === 'awaiting_owner' && facts.ownerRevision) {
    const r = facts.ownerRevision; const to = r.to === 'scriptwriter' ? 'scriptwriter' : designStage(facts.format);
    j.qaLoops = 0; j.remaining = []; note(j, 'revisi dari owner ke ' + to, facts.nowMs);
    startStage(j, to, facts, actions, `Revisi dari OWNER (wajib dipenuhi):\n${String(r.note ?? '').slice(0, 800)}\nUbah HANYA yang diminta.`);
    return { job: j, actions };
  }
  if (['awaiting_owner', 'approved', 'done', 'blocked'].includes(j.phase)) return { job: j, actions };
  if (j.phase === 'queued') { startStage(j, 'scriptwriter', facts, actions); return { job: j, actions }; }
  if (j.phase === 'rendering') {
    const r = facts.render; if (!r) return { job: j, actions };
    if (r.ok) { actions.push({ type: 'comment', text: `Render selesai.${r.warnings?.length ? ' Catatan kode: ' + r.warnings.join('; ') : ''}` }); startStage(j, 'qa', facts, actions); return { job: j, actions }; }
    // Render gagal: kembalikan ke Designer (gagal render termasuk dalam putaran QA agar tidak berputar tanpa batas).
    if (j.qaLoops >= LIMITS.maxQaLoops) { j.phase = 'blocked'; j.blockReason = `render gagal setelah ${j.qaLoops} putaran: ${(r.errors ?? []).join('; ').slice(0, 300)}`; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    j.qaLoops += 1; startStage(j, designStage(facts.format), facts, actions, `Render ditolak kode (putaran ${j.qaLoops}/${LIMITS.maxQaLoops}):\n- ${(r.errors ?? []).join('\n- ')}\nPerbaiki rancangan; tulis ulang berkas keluaranmu.`);
    return { job: j, actions };
  }
  // running
  const stage = STAGES[j.stageIndex];
  const waited = facts.nowMs - (j.stageStartedMs ?? facts.nowMs);
  if (!j.stageIssueId && !facts.stage) { return { job: j, actions }; }
  const st = facts.stage;
  const out = facts.output;
  const decided = out && (out.ok || out.qaReturn || out.fatal || out.errors?.length) && ['in_review', 'done', 'blocked'].includes(st?.status ?? 'in_review');
  if (decided) {
    if (out.ok) {
      if (stage === 'qa') { j.phase = 'awaiting_owner'; j.remaining = []; note(j, 'QA lolos', facts.nowMs); actions.push({ type: 'awaitOwner', remaining: [] }); }
      else if (stage === 'scriptwriter') startStage(j, designStage(facts.format), facts, actions);
      else { j.phase = 'rendering'; j.stageIssueId = null; actions.push({ type: 'render' }); }
      return { job: j, actions };
    }
    if (stage === 'qa' && out.qaReturn) {
      if (j.qaLoops >= LIMITS.maxQaLoops) { j.phase = 'awaiting_owner'; j.remaining = out.qaReturn.notes; note(j, 'putaran QA habis; diteruskan ke owner dengan catatan', facts.nowMs); actions.push({ type: 'awaitOwner', remaining: out.qaReturn.notes }); return { job: j, actions }; }
      j.qaLoops += 1; const to = out.qaReturn.to === 'designer' ? designStage(facts.format) : out.qaReturn.to; note(j, `QA kembali ke ${to}`, facts.nowMs);
      startStage(j, to, facts, actions, qaFeedbackText(out.qaReturn.notes, to, j.qaLoops)); return { job: j, actions };
    }
    if (out.fatal) { j.phase = 'blocked'; j.blockReason = out.errors?.[0] ?? 'vonis QA fatal'; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    // Keluaran tidak lolos pemeriksaan kode: minta perbaikan (batas jelas).
    j.invalid += 1;
    if (j.invalid > LIMITS.maxInvalidOutputs) { j.phase = 'blocked'; j.blockReason = `${STAGE_AGENT[stage]} tiga kali menghasilkan keluaran tidak valid: ${(out.errors ?? []).join('; ').slice(0, 300)}`; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    actions.push({ type: 'retryStage', stage, reason: 'keluaran tidak valid', feedback: `Keluaran ditolak kode (percobaan ${j.invalid}/${LIMITS.maxInvalidOutputs}):\n- ${(out.errors ?? []).join('\n- ')}\nTulis ulang berkas keluaran.` });
    j.stageIssueId = null; j.stageStartedMs = facts.nowMs; return { job: j, actions };
  }
  if (st?.failed) {
    j.attempts += 1;
    if (j.attempts >= LIMITS.maxStageAttempts) { j.phase = 'blocked'; j.blockReason = `${STAGE_AGENT[stage]} gagal ${j.attempts}x: ${String(st.error ?? '').slice(0, 200)}`; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    actions.push({ type: 'retryStage', stage, reason: String(st.error ?? 'gagal').slice(0, 120), transient: isTransient(st.error) });
    j.stageIssueId = null; j.stageStartedMs = facts.nowMs; return { job: j, actions };
  }
  if (waited > LIMITS.stageTimeoutMs && !['in_review', 'done'].includes(st?.status)) { j.phase = 'blocked'; j.blockReason = `${STAGE_AGENT[stage]} melewati batas waktu ${LIMITS.stageTimeoutMs / 60000} menit`; actions.push({ type: 'block', reason: j.blockReason }); }
  return { job: j, actions };
}

/** Konten pertama di antrean yang boleh mulai: batas aktif terjaga, urut kode. */
export function pickNext(planItems, jobs, limit = LIMITS.maxActive) {
  const known = new Set(jobs.map((x) => x.id));
  const live = jobs.filter((x) => ['queued', 'running', 'rendering'].includes(x.phase)).length;
  if (live >= limit) return [];
  return planItems.filter((p) => (p.status ?? 'rencana') === 'rencana' && !known.has(p.id)).sort((a, b) => a.week.localeCompare(b.week) || a.id.localeCompare(b.id)).slice(0, limit - live);
}

/** Instruksi tahap (deskripsi issue) dari butir rencana + input. Tanpa I/O. */
export function stageDescription({ stage, item, files, feedback = null, config = {} }) {
  const head = `Konten ${item.id} · ${item.funnel.toUpperCase()} · ${item.format} · segmen ${item.segment} · sudut ${item.angle} · gaya ${item.style} · CTA ${item.cta} · platform ${item.platforms.join('+')}\nHipotesis: ${item.hypothesis}${item.experiment ? `\nEksperimen ${item.experiment.id}: variabel ${item.experiment.variable} (jangan ubah variabel lain).` : ''}`;
  const rules = {
    scriptwriter: `Tulis brief inti ke ${files.output} (UTF-8) sesuai skema schemas/megaclass-brief.json (id ${item.id}, cta "${item.cta}"). Baca contoh bukti di brand/config bila perlu. Jangan menulis nomor WhatsApp, URL, atau keyword CTA; kode yang memasangnya.`,
    designer: `Baca brief ${files.brief}. Tulis ${files.output} sesuai skema schemas/megaclass-design.json dengan format "${item.format}". Hanya pilih template/isi slot/penekanan/ikon/colorVariant dari ${files.templates}; patuhi batas karakter; slide pertama "hook"${['wa', 'web'].includes(item.cta) && item.format !== 'single-design' ? ', slide terakhir "cta"' : ''}; video wajib "seconds" per slide (total 20-60 dtk). Jangan menambah isi di luar brief.`,
    'video-editor': `Baca brief ${files.brief} dan skill skills/storytelling-short/SKILL.md. Tulis ${files.output} sesuai skema schemas/megaclass-storyboard.json (id ${item.id}, format video-faceless, palette, scenes[]). Kreatiflah pada urutan cerita, tipe adegan (hook/angka/alur/perbandingan/bar/ikon/cta), subtitle bersorot, transisi, dan palet per adegan; tetapi pakai HANYA fakta dan angka dari brief. Batas dari ${files.templates} (bagian scenes dan scenePalettes). Adegan pertama hook${['wa', 'web'].includes(item.cta) ? ', adegan terakhir cta (kode memasang situs dan nomor)' : ''}; total 20-60 detik. Jangan menulis HTML/CSS/JS, nomor telepon, URL, atau keyword CTA.`,
    qa: `Periksa paket konten: brief ${files.brief}, ${item.format === 'video-faceless' ? 'storyboard ' + files.storyboard : 'desain ' + files.design}, hasil render di ${files.renderDir} (lihat gambar PNG/contact-sheet; video: berkas ${files.videoNote ?? 'video'} ). Hasil cek kode ada di ${files.checks}. Tulis ${files.output}: {"passed": true|false, "notes": [...], "llmReview": {"textOk": bool, "designOk": bool}, "designReview": {"terbaca": bool, "brand": bool, "konsisten": bool}, "returnTo": ["scriptwriter"|"designer"]}. Jika menolak, catatan harus spesifik (slide/adegan mana, perbaikannya).`,
  }[stage];
  return `${head}\n\n${rules}${feedback ? `\n\n${feedback}` : ''}\n\nSelesai: panggil done sekali dengan ringkasan, lalu berhenti (lihat protokol).`;
}
