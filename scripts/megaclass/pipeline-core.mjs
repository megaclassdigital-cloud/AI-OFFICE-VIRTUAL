// pipeline-core.mjs — mesin status MURNI jalur produksi Mega Class Digital (tanpa I/O, tanpa LLM).
// Jalur per konten (butir rencana MC-n):  scriptwriter → designer → (render oleh KODE) → qa → menunggu owner.
// Manager menyusun rencana (di luar mesin ini; kode memvalidasi lewat plan-core). Approval TIDAK ada di sini: hanya owner (owner-gate).
// Kegagalan: percobaan ulang terbatas, putaran QA maksimal 2 lalu diteruskan ke owner dengan catatan tersisa, selebihnya blokir.

export const STAGES = ['scriptwriter', 'designer', 'video-editor', 'qa'];
export const STAGE_AGENT = { scriptwriter: 'Scriptwriter', designer: 'Designer', 'video-editor': 'Video Editor', qa: 'QA' };
/** Tahap rancangan visual: video faceless dikerjakan Video Editor (storyboard), format lain oleh Designer (desain slide). */
export const designStage = (format) => (format === 'video-faceless' ? 'video-editor' : 'designer');
export const LIMITS = Object.freeze({ stageTimeoutMs: 60 * 60_000, maxStageAttempts: 3, maxQaLoops: 2, maxInvalidOutputs: 2, maxActive: 2 });
export const STAGE_OUTPUT = Object.freeze({
  scriptwriter: { file: 'brief.json', schema: 'megaclass-brief' },
  designer: { file: 'design.json', schema: 'megaclass-design' },
  'video-editor': { file: 'storyboard.json', schema: 'megaclass-storyboard' },
  qa: { file: 'qa-result.json', schema: null },
});
export const TRANSIENT_RE = /\b50[0-4]\b|high demand|overloaded|unavailable|temporar|timed? ?out|econnreset|etimedout|rate.?limit|too many requests|\b429\b|quota|usage limit|acpx_session_init_failed|ensure_session|cannot connect|network/i;
/** Model kena batas pemakaian/kuota: BUKAN kegagalan tahap. Tidak menghabiskan percobaan; tahap ditahan sebentar sampai failover memindahkan agen ke model cadangan. */
// Galat sisi penyedia model (server error/permintaan tinggi/protokol Gemini) diperlakukan sama: bukan kesalahan tahap, tunggu failover memindahkan ke model yang hidup (bug 25 Nov: MC-021/MC-023 habis percobaan saat Claude limit).
export const LIMIT_RE = /session limit|usage limit|hit your .{0,20}limit|exceeded .{0,30}quota|quota|rate.?limit|too many requests|429|resets d|credit balance|out of credits|insufficient|unexpected server error|internal error|high demand|spikes in demand|overloaded|resource_exhausted|requests ending with a model turn|model.{0,40}(not found|not available|unavailable|does not exist)/i;
export const HOLD_MS = 4 * 60_000; export const MAX_LIMIT_HITS = 8;
export const isTransient = (t) => TRANSIENT_RE.test(String(t ?? ''));

export const newJob = ({ id, nowMs }) => ({ id, phase: 'queued', stageIndex: -1, stageIssueId: null, createdMs: nowMs, stageStartedMs: null, attempts: 0, invalid: 0, qaLoops: 0, remaining: [], history: [] });

const note = (j, text, nowMs) => { j.history = [...(j.history ?? []), { at: nowMs, text }].slice(-30); };
const startStage = (j, stage, facts, actions, feedback = null) => {
  j.phase = 'running'; j.stageIndex = STAGES.indexOf(stage); j.stageIssueId = null; j.stageStartedMs = facts.nowMs; j.attempts = 0; j.invalid = 0; j.limitHits = 0; j.pendingRetry = null; j.holdUntilMs = null;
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
import { stageHold } from '../capacity-core.mjs';
/**
 * Penahan kapasitas (15 Nov 2026): bila agen tahap ini kehilangan SEMUA model kuatnya (Claude/Gemini/ChatGPT habis), jangan memaksa model lemah
 * menghasilkan keluaran tidak valid. Tahap DITAHAN (tanpa menghabiskan percobaan, tanpa blokir) sampai model kuat pertama pulih.
 */
export function step(job, facts) {
  const cap = facts?.capacity;
  if (cap && job.phase === 'running' && !job.pendingRetry) {
    const stage0 = STAGES[job.stageIndex]; const h = stage0 ? stageHold(cap, STAGE_AGENT[stage0], facts.nowMs) : { hold: false };
    const bad = facts.stage?.failed || (facts.output && !facts.output.ok && !facts.output.qaReturn && !facts.output.fatal && facts.output.errors?.length);
    const viaDraft = stage0 === 'video-editor' && facts.draftFallback;
    if (h.hold && bad && !viaDraft) { const j = { ...job }; note(j, `${STAGE_AGENT[stage0]}: ${h.reason}`, facts.nowMs); j.pendingRetry = { stage: stage0, reason: 'menunggu model kuat pulih' }; j.holdUntilMs = h.untilMs; j.stageIssueId = null; return { job: j, actions: [] }; }
  }
  const r = stepInner(job, facts);
  if (!cap) return r;
  const kept = []; let held = null;
  for (const a of r.actions) { const viaDraft = a.stage === 'video-editor' && facts.draftFallback && (!a.feedback || /^Keluaran ditolak kode/.test(String(a.feedback)));
    const h = (a.type === 'createStage' || a.type === 'retryStage') && !viaDraft ? stageHold(cap, STAGE_AGENT[a.stage], facts.nowMs) : { hold: false }; if (h.hold) held = { a, h }; else kept.push(a); }
  if (!held) return r;
  const j = { ...r.job }; note(j, `${STAGE_AGENT[held.a.stage]}: ${held.h.reason}`, facts.nowMs);
  j.phase = 'running'; j.stageIndex = STAGES.indexOf(held.a.stage); j.pendingRetry = { stage: held.a.stage, reason: 'menunggu model kuat pulih', feedback: held.a.feedback ?? null }; j.holdUntilMs = held.h.untilMs; j.stageIssueId = null; j.stageStartedMs = facts.nowMs;
  return { job: j, actions: kept };
}

function stepInner(job, facts) {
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
  if (j.pendingRetry) { // sedang menunggu failover memindahkan model (batas pemakaian)
    if (facts.nowMs < (j.holdUntilMs ?? 0)) return { job: j, actions };
    const pr = j.pendingRetry; j.pendingRetry = null; j.holdUntilMs = null; j.stageStartedMs = facts.nowMs;
    actions.push({ type: 'retryStage', stage: pr.stage, reason: pr.reason, transient: false, ...(pr.feedback ? { feedback: pr.feedback } : {}) }); return { job: j, actions };
  }
  const stage = STAGES[j.stageIndex];
  const waited = facts.nowMs - (j.stageStartedMs ?? facts.nowMs);
  if (!j.stageIssueId && !facts.stage) {
    // Tahap berjalan tetapi issue-nya tidak pernah tercatat (proses mati di antara menyimpan status dan membuat issue): buat ulang, jangan macet selamanya (MC-002, 11-12 Nov 2026).
    if (waited > 3 * 60_000) { note(j, 'tahap tanpa issue; dibuat ulang oleh kode', facts.nowMs); j.stageStartedMs = facts.nowMs; actions.push({ type: 'createStage', stage, feedback: null }); }
    return { job: j, actions };
  }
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
  if (st?.failed && LIMIT_RE.test(String(st.error ?? ''))) {
    j.limitHits = (j.limitHits ?? 0) + 1;
    if (j.limitHits > MAX_LIMIT_HITS) { j.phase = 'blocked'; j.blockReason = `${STAGE_AGENT[stage]}: semua model kena batas pemakaian (${j.limitHits}x): ${String(st.error ?? '').slice(0, 160)}`; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    note(j, `${STAGE_AGENT[stage]} kena batas pemakaian; menunggu model cadangan (${j.limitHits}/${MAX_LIMIT_HITS})`, facts.nowMs);
    j.pendingRetry = { stage, reason: 'batas pemakaian; model cadangan' }; j.holdUntilMs = facts.nowMs + HOLD_MS; j.stageIssueId = null; return { job: j, actions };
  }
  if (st?.failed) {
    j.attempts += 1;
    if (j.attempts >= LIMITS.maxStageAttempts) { j.phase = 'blocked'; j.blockReason = `${STAGE_AGENT[stage]} gagal ${j.attempts}x: ${String(st.error ?? '').slice(0, 200)}`; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    actions.push({ type: 'retryStage', stage, reason: String(st.error ?? 'gagal').slice(0, 120), transient: isTransient(st.error) });
    j.stageIssueId = null; j.stageStartedMs = facts.nowMs; return { job: j, actions };
  }
  // Issue tahap sudah selesai/ditinjau tetapi TIDAK ada keluaran sah sampai batas waktu: agen menutup tahap tanpa menulis berkas (MC-019 macet 4 hari, 21-25 Nov 2026). Anggap gagal dan ulang, jangan menunggu selamanya.
  if (waited > LIMITS.stageTimeoutMs && ['in_review', 'done'].includes(st?.status) && !out) {
    j.attempts += 1;
    if (j.attempts >= LIMITS.maxStageAttempts) { j.phase = 'blocked'; j.blockReason = `${STAGE_AGENT[stage]} menutup tahap ${j.attempts}x tanpa menulis keluaran`; actions.push({ type: 'block', reason: j.blockReason }); return { job: j, actions }; }
    note(j, `${STAGE_AGENT[stage]} menutup tahap tanpa keluaran; diulang (${j.attempts}/${LIMITS.maxStageAttempts})`, facts.nowMs);
    actions.push({ type: 'retryStage', stage, reason: 'tahap selesai tanpa keluaran' }); j.stageIssueId = null; j.stageStartedMs = facts.nowMs; return { job: j, actions };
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
/** Arahan funnel per tahap untuk Scriptwriter (bahan dari Manager: funnel, segmen, sudut, gaya, CTA, hipotesis, sumber). */
export const FUNNEL_BRIEF = Object.freeze({
  tofu: 'TOFU = PERHATIAN. Hook membuka LUKA yang dirasakan segmen (bahasa "kamu"), bukan menjual. Edukasi ringan, satu masalah satu ide. CTA hanya follow/like/komen; dilarang menjual langsung, menyebut harga, atau mengajak WhatsApp.',
  mofu: 'MOFU = KEPERCAYAAN. Tunjukkan CARA KERJA dan alasan (sebab-akibat, template vs custom, biaya sebenarnya) disertai bukti nyata atau contoh fiktif yang ditandai. Posisikan Mega Class sebagai pihak yang paham, tanpa memaksa beli. Ajakan lembut ke konten/profil.',
  bofu: 'BOFU = TINDAKAN. Sebelum/sesudah yang konkret, kurangi keraguan, ajakan tegas sesuai CTA rencana (WhatsApp/situs; kode yang memasang tautan dan nomor, kamu hanya menulis ajakannya). Tetap tutup dengan follow, like, komen.',
});
export function stageDescription({ stage, item, files, feedback = null, config = {} }) {
  const head = `Konten ${item.id} · ${item.funnel.toUpperCase()} · ${item.format} · segmen ${item.segment} · sudut ${item.angle} · gaya ${item.style} · CTA ${item.cta} · platform ${item.platforms.join('+')}\nHipotesis: ${item.hypothesis}${item.experiment ? `\nEksperimen ${item.experiment.id}: variabel ${item.experiment.variable} (jangan ubah variabel lain).` : ''}${item.sumber?.length ? `\nSUMBER BERITA SEGAR (terverifikasi kode, terbit ≤48 jam; satu-satunya fakta eksternal yang boleh dipakai):\n${item.sumber.map((s) => `- ${s.judul} (${String(s.terbit).slice(0, 16)}Z) ${s.url}${s.ringkasan ? `\n  Isi: ${s.ringkasan}` : ''}`).join('\n')}` : ''}`;
  const ruleSet = {
    scriptwriter: `IKUTI BAHAN DARI MANAGER (rencana di atas) PERSIS: funnel, segmen (siapa yang diajak bicara), sudut cerita, gaya, CTA, hipotesis, dan sumber berita; jangan mengganti salah satunya. ${FUNNEL_BRIEF[item.funnel] ?? ''} Hipotesis harus bisa diuji dari brief ini: satu ide utama, satu perubahan variabel.\nTulis brief inti ke ${files.output} (UTF-8) sesuai skema schemas/megaclass-brief.json (id ${item.id}, cta "${item.cta}"). Baca contoh bukti di brand/config bila perlu. Jangan menulis nomor WhatsApp, URL, atau keyword CTA; kode yang memasangnya.${item.format === 'video-faceless' ? ' KONSEP MARKETING (skill marketing-agresif): gaya edukasi = jelaskan PENTINGNYA sistem dengan kalimat jembatan ke sistem ("Inilah pentingnya <sistem>" atau padanan "Karena itu/Makanya/Itulah kenapa", variasikan antar konten) dan isi fokusSistem; pakai masalahAudiens/tren dari butir rencana; adegan terakhir (narasi) wajib memuat follow, like, dan komen berupa PERTANYAAN pemancing komen (bukan keyword). FAKTA DARI SUMBER: bila butir rencana memuat "sumber" (berita segar ≤48 jam), jadikan itu pijakan hook dan isi: sebut sumbernya di narasi (mis. "menurut <nama sumber>"), jangan menambah angka atau klaim di luar sumber, dan hubungkan berita itu ke masalah audiens serta sistem yang dibahas. NASKAH YANG MATANG: hook 3 detik = luka/berita yang terasa; tiap adegan satu ide; narasi pendek dan lisan (±8-11 kata per adegan dan MAKSIMAL 80 KARAKTER, kalimat aktif); urutan luka → penyebab → jembatan ke sistem (variasikan, bukan selalu "Inilah pentingnya") → gambaran sesudah → CTA. KAMU ADALAH SUTRADARA: tiap adegan video wajib punya "adegan" yang menulis SEMUA yang tampil, dengan kosakata SAMA PERSIS dengan storyboard: set (kantor|studio|luar|voxel_kantor|server_digital), konteks, kamera {gaya orbit|dorong, fokus id}, aktor[] (id, peran pria|wanita|robot, baju, posisi, aksi[{a, ke}] dengan ke wajib bila a = jalan), benda[] (id, jenis, posisi atau pada:<id benda>, label maks 18 karakter), efek[] (jenis; panah dan sorot wajib target; aliran wajib dari dan ke; rapikan wajib ke; kapan awal|tengah|akhir). Posisi bernama: kiri|tengah|kanan|belakang|depan|kiri-belakang|kanan-belakang|kiri-depan|kanan-depan, dan dua hal tidak boleh berposisi sama. Narasi tiap adegan MAKSIMAL 80 KARAKTER (jadi suara dan caption sekaligus). Visual harus MENJELASKAN narasi dan membentuk cerita masalah → proses → hasil dengan tokoh yang sama berlanjut. Video Editor mengeksekusi tulisanmu jadi video 3D dan TIDAK boleh menambah atau mengubah isinya, jadi tulis lengkap; kode menerjemahkannya ke draf storyboard dan menolak brief bila ada yang tidak bisa diterjemahkan. Contoh lengkap ada di instruksi agenmu.' : ''}`,
    designer: `Baca brief ${files.brief}. Tulis ${files.output} sesuai skema schemas/megaclass-design.json dengan format "${item.format}". Hanya pilih template/isi slot/penekanan/ikon/colorVariant dari ${files.templates}; patuhi batas karakter; slide pertama "hook"${['wa', 'web'].includes(item.cta) && item.format !== 'single-design' ? ', slide terakhir "cta"' : ''}; video wajib "seconds" per slide (total 20-60 dtk). Baca divisions/megaclassdigital/skills/anti-slop-design/SKILL.md dan jalankan audit mandirinya sebelum menyerahkan; copy generik ditolak kode.${item.format === 'single-design' ? ' SINGLE-DESIGN = POSTER KOMERSIAL: baca divisions/megaclassdigital/skills/poster-referensi/SKILL.md, pakai template "poster" layout "putih" dan pilih hero (ponsel|laptop|grafik); judul HARUS bertolak dari hook brief (masalah/hasil konkret), bukan label topik.' : ''} Jangan menambah isi di luar brief.`,
    'video-editor': `Baca brief ${files.brief} dan skill ${files.skill}${files.skill2 ? ` serta ${files.skill2} (waktu baca: kode menolak adegan yang terlalu singkat untuk captionnya)` : ''}${files.skill3 ? ` Video bersuara: baca ${files.skill3} (caption = naskah yang dibacakan kode lewat VoiceStudio). Backsound: baca ${files.skill4} lalu RISET sound tren platform tujuan dengan pencarian web dan isi bidang opsional "sound" di storyboard (hanya yang benar-benar kamu temukan, lengkap dengan sumber dan tanggal; kamu BOLEH mengunduh satu sound ke D:/Video-Agent/music/<ID>/ dan mengisi sound.file, musicVolume (0,10-0,25) agar klop dengan narasi; kode yang mencampur).` : ''}. ${files.draft ? `PERAN: kamu EKSEKUTOR skrip. Scriptwriter sudah menulis semua isi video (set, tokoh, benda, aksi, efek, narasi) di brief, dan kode sudah menerjemahkannya mekanis ke draf valid di ${files.draft}. Tugasmu mengubah skrip itu menjadi video 3D siap review: salin draf ke ${files.output}, lalu eksekusi bagian wewenang editor saja: gerak kamera (angka), ritme dan durasi adegan, sfx, sound/musik, sorotan kata, transisi, dan palet. Isi adegan (set, aktor, benda, efek, aksi, caption) FINAL dari Scriptwriter: jangan menambah, mengganti, atau menulis ulang. ` : ''} Tulis ${files.output} sesuai skema schemas/megaclass-storyboard.json (id ${item.id}, format video-faceless, palette, scenes[]). Kreatiflah pada urutan cerita, tipe adegan (hook/angka/alur/perbandingan/bar/ikon/cta/iso/kubus3d; iso = batang isometrik 3D dari data.bars, kubus3d = kubus 3D berputar dengan data.nodes mengorbit; pakai keduanya bila cocok supaya visual tidak datar), efek suara per adegan lewat "sfx" ([{name: whoosh|pop|click|impact|riser|ding, at: detik}], maks 4 per adegan, hemat), subtitle bersorot, transisi, dan palet per adegan; tetapi pakai HANYA fakta dan angka dari brief. Batas dari ${files.templates} (bagian scenes dan scenePalettes). Karena brief memuat video.scenes[].adegan, WAJIB setia: satu adegan storyboard per adegan brief (urutan sama), tipe "dunia", set, aktor (id, peran, urutan aksi), benda (id, jenis), efek, dan caption (= narasi) persis yang ditulis Scriptwriter; yang boleh kamu atur hanya kamera, koordinat, waktu (t), sfx, dan musik. Baca skill dunia-3d. Adegan pertama hook${['wa', 'web'].includes(item.cta) ? ', adegan terakhir cta (kode memasang situs dan nomor)' : ''}; total 20-60 detik. Jangan menulis HTML/CSS/JS, nomor telepon, URL, atau keyword CTA. BATAS KERAS (kode menolak bila dilanggar; hitung sebelum menulis): caption maksimal 80 karakter dan label maksimal 36; seconds minimal 0,5 + 0,3 x jumlah kata caption (bulatkan ke atas; caption 10 kata = 4 dtk); adegan "angka" wajib punya data.value dan data.unit; kata di "highlight" harus ada persis di caption; angka yang tampil harus ada di brief.`,
    qa: `Periksa paket konten: brief ${files.brief}, ${item.format === 'video-faceless' ? 'storyboard ' + files.storyboard : 'desain ' + files.design}, hasil render di ${files.renderDir} (lihat gambar PNG/contact-sheet; untuk video bertalent WAJIB lihat juga talent-sheet.png (wajah talent besar: nilai bibir, mata, posisi) dan baca render-result.json bagian video: narrated, meanDb, audio; video: berkas ${files.videoNote ?? 'video'} ). Hasil cek kode ada di ${files.checks}. Tulis ${files.output}: {"passed": true|false, "notes": [...], "llmReview": {"textOk": bool, "designOk": bool}, "designReview": {"terbaca": bool, "brand": bool, "konsisten": bool}, "returnTo": ["scriptwriter"|"designer"]}. Jika menolak, catatan harus spesifik (slide/adegan mana, perbaikannya).`,
  };
  if (item.format === 'video-faceless' && item.talent) { // format talent-studio (13 Nov 2026): talent 2D di studio + kartu B-roll, satu talent per video
    const sw = ruleSet.scriptwriter; const cut = sw.indexOf(' KAMU ADALAH SUTRADARA:');
    ruleSet.scriptwriter = (cut > 0 ? sw.slice(0, cut) : sw) + ` FORMAT TALENT-STUDIO (WAJIB; baca skill ${files.skillTalent ?? 'skills/talent-studio/SKILL.md'}): video ini memakai SATU talent 2D di studio Mega Class. Isi video.mode = "talent-studio" dan video.talent = "${item.talent}" (ditetapkan Manager, jangan diganti; dilarang dua talent). JANGAN menulis "adegan" 3D. Tiap adegan: narration (MAKSIMAL 80 karakter, jadi suara dan caption), visual (kalimat biasa: apa yang dilakukan talent), seconds, dan studio {shot: wide|mcu|cu, mood (WAJIB: netral|senyum|kaget|serius|mikir|antusias; berubah sepanjang cerita), gesture (WAJIB: diam|tunjuk|buka|tegas|dada|angguk; shot cu hanya diam atau angguk), broll?: {kind, title, sub, mark, value, unit, items, choices, after, ...}}. Jenis kartu: kartu|angka|daftar|pertanyaan|ikon|mockup|grafik|fakta|perbandingan|tangkapan; pakai minimal 3 jenis berbeda, satu jenis maks 2 kali, tidak berturut sejenis; kartu data (angka/fakta/grafik) wajib "sumber"; "tangkapan" = screenshot nyata yang diambil kode (objek foto|produk|merek|halaman + query/url/merek; maks 2 per video; detail di skill). Caption jangan menyalin judul kartu. Aturan (kode menolak): adegan 1 shot cu atau mcu; shot tiap adegan BEDA dari adegan sebelumnya; minimal setengah adegan punya kartu B-roll (maks 6) dan tidak ada 3 adegan beruntun tanpa kartu; broll.after = jumlah kata sebelum potong ke kartu (1 sampai jumlah kata minus 1); kartu harus menjelaskan atau membuktikan narasi, angka di kartu hanya yang ada di narasi, hook, cerita, atau sumber (kartu otomatis berlabel ILUSTRASI); kartu pertanyaan = tepat 2 pilihan A/B, bukan keyword; 6-9 adegan, total 20-60 detik. Adegan terakhir memuat follow, like, dan komen berupa pertanyaan. SOUND TREN (OPSIONAL, hanya saran): bila cepat ketemu lewat web, isi brief.soundTren (maks 3) {title, artist, why, sumber = URL halaman yang memuat judul sound itu, tanggal YYYY-MM-DD maks 14 hari}; bila tidak ketemu atau halaman memblokir bot, LEWATI saja. Butir tak terverifikasi dibuang kode dan tidak pernah menolak brief. Yang wajib hanya narasi dan efek suara; backsound sekadar pelengkap pelan. TREN SAAT INI (WAJIB, kode menolak): isi brief.tren {rujukan, sumber, tanggal}: cari lewat web tren/format TikTok yang sedang naik, BUKA halamannya, salin URL persis dari yang kamu buka (kode membuka URL itu: 404 atau dialihkan ke beranda = ditolak), tanggal terbit maks 45 hari lalu; hook dan gaya adegan harus mengikuti tren itu.`;
    ruleSet['video-editor'] = `Baca brief ${files.brief} dan skill ${files.skillTalent ?? 'skills/talent-studio/SKILL.md'}${files.skill2 ? ` serta ${files.skill2} (waktu baca: kode menolak adegan yang terlalu singkat untuk captionnya)` : ''}. PERAN: kamu EKSEKUTOR format talent-studio (talent ${item.talent}). Kode sudah menerjemahkan brief Scriptwriter ke draf valid di ${files.draft ?? '(draf)'}: salin ke ${files.output} (sesuai skema schemas/megaclass-storyboard.json, id ${item.id}, format video-faceless, tiap adegan type "talent") lalu atur HANYA bagian wewenang editor: seconds (>= 0,5 + 0,3 x jumlah kata caption; beri napas 0,4 dtk), sfx per adegan (whoosh|pop|click|impact|riser|ding, maks 4; bila kosong kode memasang efek suara otomatis pada potongan ke kartu), highlight (kata yang ADA di caption, maks 3), dan JANGAN mengubah bidang "sound" (sudah diisi kode dari brief: rekomendasi sound tren; backsound dipasang kode). DILARANG menambah properti seperti musik/musikVolume/musikSumber atau mengisi sound.file. TIDAK BOLEH mengubah talent (satu video = satu talent), shot, isi kartu (kind, title), caption, atau jumlah dan urutan adegan. Jangan menulis HTML/CSS/JS, nomor telepon, URL, atau keyword CTA. Total 20-60 detik. Setelah storyboard lolos, KODE merender studio, talent, dan kartu ke MP4 bersuara.`;
    ruleSet.qa = ruleSet.qa + ` FORMAT TALENT-STUDIO: lihat contact-sheet dan slide per adegan. Nilai dengan mata: (1) talent konsisten satu orang dan terbaca di layar ponsel; (2) kartu B-roll muncul tepat saat kata yang dibuktikan, berlabel ILUSTRASI, tidak menutupi caption, tidak ada teks terpotong atau tertimpa; (3) shot berganti (tidak monoton) dan penempatan tidak kaku; (4) caption pil terbaca dan sinkron; (5) tidak ada klaim, angka, atau klien karangan; (6) kualitas suara (ada narasi, tidak pecah). Masalah isi/naskah/kartu: returnTo "scriptwriter"; masalah susunan shot, durasi, sfx: returnTo "designer" (diarahkan ke Video Editor).`;
  }
  const rules = ruleSet[stage];
  const selfCheck = files.checker && ['scriptwriter', 'designer', 'video-editor'].includes(stage) ? `\n\nPEMERIKSA MANDIRI (WAJIB sebelum selesai): setelah menulis berkas keluaran, jalankan di terminal: node ${files.checker} ${stage} ${item.id}\nIa memakai kode yang sama dengan penolak resmi dan mencetak SEMUA masalah sekaligus. Perbaiki semuanya, jalankan lagi, ulangi sampai tercetak LOLOS. JANGAN memanggil done sebelum LOLOS: tiap penolakan resmi memakan percobaan dan kuota.` : '';
  const learn = ['scriptwriter', 'designer', 'video-editor'].includes(stage) ? `\n\nBELAJAR DARI KEGAGALAN (WAJIB): baca reports/megaclass/KEGAGALAN-AGEN.md (kesalahan berulang yang ditolak kode) dan skill divisions/megaclassdigital/skills/bahasa-audiens/SKILL.md (bahasa yang dipahami pemilik usaha, daftar boleh/jangan) sebelum menulis. Jangan mengulang pola yang tercatat.` : '';
  return `${head}\n\n${rules}${learn}${selfCheck}${feedback ? `\n\n${feedback}` : ''}\n\nSelesai: panggil done sekali dengan ringkasan, lalu berhenti (lihat protokol).`;
}
