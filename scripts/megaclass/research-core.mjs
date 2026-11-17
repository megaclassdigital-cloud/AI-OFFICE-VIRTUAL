// research-core.mjs — logika MURNI riset Mega Class Digital (meniru Researcher EdukasiAI). Tanpa LLM, jaringan, atau berkas.
// Researcher (LLM) hanya MENGUSULKAN kandidat berita; KODE yang menilai: terbit <= 120 jam, tanggal terbaca, URL sah dan unik,
// maksimal 2 per domain, minimal 3 domain. Manager memilih dari kolam ini; Scriptwriter menerima fakta dari kolam yang sama.
export const SOURCE_WINDOW_HOURS = 120; // 17 Nov 2026: niche UMKM/WhatsApp Business jarang punya berita <=48 jam; riset diblokir berulang. Edukasi tetap 48 jam.
export const RESEARCH = Object.freeze({ minCandidates: 3, maxCandidates: 8, minDomains: 2, maxPerDomain: 2, maxAttempts: 3, timeoutMs: 30 * 60_000, freshMs: 20 * 3_600_000, retryAfterBlockMs: 90 * 60_000 });

/** Niche EdukasiAI (berita AI) tidak boleh masuk kolam Mega Class: domain lab AI dan kata kunci khas berita AI ditolak oleh KODE. */
export const EDUKASI_DOMAINS = Object.freeze(['openai.com', 'anthropic.com', 'deepmind.google', 'deepmind.com', 'ai.google', 'ai.meta.com', 'huggingface.co']);
export const EDUKASI_NICHE = /\b(openai|anthropic|chatgpt|gpt-?\d|claude|gemini|deepmind|llama|mistral|nvidia|hugging ?face|large language models?|llms?|generative ai|ai models?|model ai|foundation models?|copilot|sora|midjourney)\b/i;
export const nicheViolation = (c, h) => {
  if (h && EDUKASI_DOMAINS.some((d) => h === d || h.endsWith('.' + d))) return `domain ${h} milik niche EdukasiAI (berita AI), bukan niche Mega Class`;
  const hit = EDUKASI_NICHE.exec([c?.judul, c?.ringkasan, c?.relevansi].filter(Boolean).join(' '));
  return hit ? `bertema berita AI ("${hit[0]}"): itu niche EdukasiAI, pilih berita bisnis digital/UMKM/platform` : null;
};

const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

/** Nilai draf Researcher. Mengembalikan { ok, errors[], candidates[] } dengan id r01.. dan field yang sudah dirapikan. */
export function validateResearch(draft, nowMs = Date.now(), cfg = RESEARCH, windowHours = SOURCE_WINDOW_HOURS) {
  const errors = [];
  const list = Array.isArray(draft) ? draft : draft?.candidates;
  if (!Array.isArray(list) || !list.length) return { ok: false, errors: ['draf tanpa array "candidates"'], candidates: [] };
  const seen = new Set(); const perDomain = new Map(); const out = [];
  list.forEach((c, i) => {
    const tag = `kandidat ${i + 1}`;
    const url = String(c?.url ?? ''); const h = host(url); const t = Date.parse(c?.terbit ?? '');
    const bad = [];
    if (!c?.judul || String(c.judul).length > 200) bad.push('judul kosong atau >200 karakter');
    if (!/^https?:\/\//i.test(url) || !h) bad.push('URL bukan http(s) yang sah');
    else if (seen.has(url)) bad.push('URL ganda (satu berita = satu kandidat)');
    if (!Number.isFinite(t)) bad.push(`tanggal terbit tidak terbaca ("${c?.terbit ?? ''}"); tanpa tanggal = buang`);
    else if (t - nowMs > 3_600_000) bad.push('tanggal terbit di masa depan');
    else if (nowMs - t > windowHours * 3_600_000) bad.push(`terbit ${Math.round((nowMs - t) / 3_600_000)} jam lalu (batas ${windowHours} jam)`);
    if (!c?.ringkasan || String(c.ringkasan).length < 40) bad.push('ringkasan kosong atau <40 karakter (ambil dari isi halaman)');
    if (!c?.relevansi) bad.push('relevansi kosong (hubungkan ke layanan/audiens Mega Class)');
    { const nv = nicheViolation(c, h); if (nv) bad.push(nv); }
    if (bad.length) { errors.push(`${tag} (${String(c?.judul ?? url).slice(0, 60)}): ${bad.join('; ')}`); return; }
    const n = (perDomain.get(h) ?? 0) + 1;
    if (n > cfg.maxPerDomain) { errors.push(`${tag}: domain ${h} sudah ${cfg.maxPerDomain} kandidat (maks ${cfg.maxPerDomain} per domain)`); return; }
    perDomain.set(h, n); seen.add(url);
    out.push({ id: `r${String(out.length + 1).padStart(2, '0')}`, judul: String(c.judul).trim(), url, terbit: new Date(t).toISOString(), sumberNama: String(c.sumberNama ?? h).slice(0, 80), ringkasan: String(c.ringkasan).trim().slice(0, 500), relevansi: String(c.relevansi).trim().slice(0, 200), ...(c.sistem ? { sistem: String(c.sistem).slice(0, 40) } : {}), ...(c.tanggalTerverifikasi === false ? { tanggalTerverifikasi: false } : {}) });
  });
  const domains = new Set(out.map((c) => host(c.url)));
  if (out.length < cfg.minCandidates) errors.push(`hanya ${out.length} kandidat sah (minimal ${cfg.minCandidates})`);
  if (domains.size < cfg.minDomains) errors.push(`hanya ${domains.size} domain berbeda (minimal ${cfg.minDomains})`);
  return { ok: errors.length === 0 || (out.length >= cfg.minCandidates && domains.size >= cfg.minDomains), errors, candidates: out.slice(0, cfg.maxCandidates), rejected: errors };
}

/** Kolam riset masih segar dan masih dalam jendela 120 jam? */
export function researchReady(pool, nowMs = Date.now(), cfg = RESEARCH) {
  if (!pool?.generatedAt || !Array.isArray(pool.candidates)) return false;
  if (nowMs - Date.parse(pool.generatedAt) > cfg.freshMs) return false;
  const fresh = pool.candidates.filter((c) => nowMs - Date.parse(c.terbit) <= SOURCE_WINDOW_HOURS * 3_600_000);
  return fresh.length >= cfg.minCandidates;
}

/** Sumber butir rencana harus diambil dari kolam (Manager tidak boleh mengarang URL); kolam mengisi judul/terbit/ringkasan yang sahih. */
export function bindSumberToPool(items, pool) {
  const errors = []; const byUrl = new Map((pool?.candidates ?? []).map((c) => [c.url, c]));
  const bound = (items ?? []).map((it) => {
    if (!Array.isArray(it?.sumber)) return it;
    const sumber = it.sumber.map((s) => {
      const c = byUrl.get(s?.url);
      if (!c) { errors.push(`${it.id}: URL sumber ${s?.url} tidak ada di kolam riset (pilih dari kandidat Researcher, jangan menambah sendiri)`); return s; }
      return { judul: c.judul, url: c.url, terbit: c.terbit, ringkasan: c.ringkasan, ...(c.tanggalTerverifikasi === false ? { tanggalTerverifikasi: false } : {}) };
    });
    if (sumber.length && sumber.every((s) => s.tanggalTerverifikasi === false)) errors.push(`${it.id}: semua sumber bertanda "tanggal tidak terverifikasi" (halaman tidak memuat tanggal terbit); pilih minimal satu sumber yang tanggalnya terbukti di halaman`);
    return { ...it, sumber };
  });
  return { errors, items: bound };
}

/** Teks kolam untuk konteks Manager. */
export function renderPool(pool) {
  if (!pool?.candidates?.length) return '';
  return ['KANDIDAT BERITA (terverifikasi kode, terbit ≤120 jam; pilih dari sini untuk "sumber", salin URL persis):', ...pool.candidates.map((c) => `- [${c.id}] ${c.judul} — ${c.sumberNama}, ${c.terbit.slice(0, 16)}Z${c.tanggalTerverifikasi === false ? ' (TANGGAL TIDAK TERVERIFIKASI di halaman: jangan jadi sumber tunggal)' : ''}\n  URL: ${c.url}\n  Ringkasan: ${c.ringkasan}\n  Relevansi: ${c.relevansi}${c.sistem ? ` (sistem: ${c.sistem})` : ''}`)].join('\n');
}

export function researchDescription({ files, feedback = null, topics = [] }) {
  return [`Riset berita segar untuk Mega Class Digital. Tulis ${files.draft} (UTF-8) berbentuk {"candidates":[{judul, url, terbit, sumberNama, ringkasan, relevansi, sistem?}]} dengan ${RESEARCH.minCandidates}-${RESEARCH.maxCandidates} kandidat.`,
    `ATURAN (sama seperti Researcher EdukasiAI; KODE menolak yang melanggar): terbit maksimal ${SOURCE_WINDOW_HOURS} JAM lalu; ambil tanggal dari halaman itu sendiri (byline/tag time/metadata), tanggal tak terbaca = buang; cari lalu BUKA setiap halaman, jangan memakai cuplikan hasil pencarian; utamakan sumber primer (blog/newsroom resmi platform atau regulator), berita turunan sebagai pendamping; URL disalin persis dari halaman yang terbuka, dilarang menebak; satu berita satu kandidat; maksimal ${RESEARCH.maxPerDomain} per domain dan minimal ${RESEARCH.minDomains} domain; ringkasan HANYA dari isi halaman (tanpa angka atau klaim tambahan).`,
    `BATAS NICHE: berita AI (OpenAI, Anthropic, Gemini, ChatGPT, model/LLM, lab AI) adalah niche EdukasiAI dan DITOLAK kode di sini; jangan dimasukkan. `,
    `TOPIK (satu-satunya pembeda dari EdukasiAI): berita yang relevan dengan layanan dan audiens Mega Class: ${topics.join(', ') || 'pembaruan WhatsApp Business/Meta/Instagram/TikTok (fitur, algoritma, kebijakan), Google (Search, Core Web Vitals, SEO, Business Profile), marketplace dan e-commerce Indonesia (Shopee, Tokopedia, kebijakan seller), UMKM digital dan pajak/regulasi usaha online, UU PDP dan keamanan data pelanggan, tren belanja online, pembayaran digital (QRIS, e-wallet), CRM/otomasi follow-up, pembuatan website dan toko online (Shopify, WordPress, hosting, domain), kegagalan umum bisnis tanpa sistem'}; perubahan platform (WhatsApp Business, Meta, Google, TikTok, marketplace), regulasi atau perilaku belanja yang memengaruhi lead dan operasional bisnis B2B/UMKM Indonesia. Isi "relevansi" (satu kalimat: masalah audiens apa yang disentuh berita ini) dan "sistem" (sistem yang menjadi jawabannya).`,
    `ANGGARAN: maksimal 8 pencarian dan 10 halaman dibuka; berhenti segera setelah punya ${RESEARCH.minCandidates}-6 kandidat sah dari minimal ${RESEARCH.minDomains} domain. Cari dalam bahasa Indonesia DAN Inggris (berita global tentang platform tetap relevan bila dampaknya ke bisnis Indonesia jelas); jangan berhenti di satu kueri. Halaman gagal dibuka sekali = buang. Bila berita segar yang relevan memang kurang, serahkan yang sah saja dan jelaskan di "notes"; jangan mengarang.`,
    feedback ? `\n${feedback}` : '', '\nSelesai: panggil done sekali dengan ringkasan, lalu berhenti.'].filter(Boolean).join('\n');
}

export function researchFeedback(errors, attempt) {
  return `Draf riset ditolak kode (percobaan ${attempt}/${RESEARCH.maxAttempts}):\n- ${errors.slice(0, 12).join('\n- ')}\nGanti kandidat bermasalah dengan berita yang benar-benar terbit dalam ${SOURCE_WINDOW_HOURS} jam, lalu tulis ulang berkas draf yang SAMA.`;
}

/**
 * Mesin status riset (murni). rs: { phase: 'idle'|'running'|'blocked', startedMs, attempts, blockedMs, issueId }.
 * facts: { nowMs, needed (perencanaan butuh kolam baru), stage: {status, failed, error}|null, draft: {ok, errors}|null }.
 * Aksi: createResearch {feedback?} | saveResearch | block {reason}.
 */
export function decideResearch(rs, facts) {
  const p = { phase: 'idle', attempts: 0, ...rs }; const actions = [];
  if (p.phase === 'blocked') { if (facts.nowMs - (p.blockedMs ?? 0) >= RESEARCH.retryAfterBlockMs) { p.phase = 'idle'; p.attempts = 0; } else return { rs: p, actions }; }
  if (p.phase === 'idle') { if (facts.needed) { p.phase = 'running'; p.startedMs = facts.nowMs; p.attempts = 0; p.issueId = null; actions.push({ type: 'createResearch' }); } return { rs: p, actions }; }
  const st = facts.stage; const d = facts.draft;
  if (d && ['in_review', 'done', 'blocked'].includes(st?.status ?? 'in_review')) {
    if (d.ok) { p.phase = 'idle'; p.issueId = null; actions.push({ type: 'saveResearch' }); return { rs: p, actions }; }
    p.attempts += 1;
    if (p.attempts >= RESEARCH.maxAttempts) { p.phase = 'blocked'; p.blockedMs = facts.nowMs; actions.push({ type: 'block', reason: `draf riset ditolak ${p.attempts}x: ${(d.errors ?? []).join('; ').slice(0, 300)}` }); return { rs: p, actions }; }
    p.issueId = null; p.startedMs = facts.nowMs; actions.push({ type: 'createResearch', feedback: researchFeedback(d.errors ?? [], p.attempts) }); return { rs: p, actions };
  }
  if (st?.failed) {
    p.attempts += 1;
    if (p.attempts >= RESEARCH.maxAttempts) { p.phase = 'blocked'; p.blockedMs = facts.nowMs; actions.push({ type: 'block', reason: `Researcher gagal ${p.attempts}x: ${String(st.error ?? '').slice(0, 200)}` }); return { rs: p, actions }; }
    p.issueId = null; p.startedMs = facts.nowMs; actions.push({ type: 'createResearch' }); return { rs: p, actions };
  }
  if (facts.nowMs - (p.startedMs ?? facts.nowMs) > RESEARCH.timeoutMs && !['in_review', 'done'].includes(st?.status)) { p.phase = 'blocked'; p.blockedMs = facts.nowMs; actions.push({ type: 'block', reason: 'Researcher melewati batas waktu riset' }); }
  return { rs: p, actions };
}
