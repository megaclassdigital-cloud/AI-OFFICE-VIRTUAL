// megaclass-ui.js — tab "Mega Class" di TV: produksi, antrean keputusan owner (pratinjau + PIN), penerbitan, hasil/eksperimen, rencana, lead.
// Teks dari server dirender lewat textContent. PIN hanya dikirim ke endpoint owner dan tidak disimpan.
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const FUNNEL = { tofu: ['TOFU · perhatian', 'run'], mofu: ['MOFU · kepercayaan', 'warn'], bofu: ['BOFU · ajakan', 'ok'] };
const OUTCOMES = ['baru', 'ngobrol', 'penawaran', 'deal', 'tidak-cocok'];
const PHASE = { queued: 'antre', running: 'dikerjakan', rendering: 'dirender kode', awaiting_owner: 'menunggu owner', approved: 'disetujui', done: 'selesai', blocked: 'TERBLOKIR' };
const STAGE = { scriptwriter: 'Scriptwriter', designer: 'Designer', 'video-editor': 'Video Editor', qa: 'QA' };
const chip = (t, tone = '') => h('span', { class: `tv-chip ${tone}` }, t);
const card = (...k) => h('div', { class: 'tv-card' }, ...k);
const imgUrl = (id, f) => `/api/inspect/image?path=${encodeURIComponent(`megaclass/runs/${id}/render/${f}`)}`;

async function post(url, body) {
  try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return { ok: r.ok, ...j }; }
  catch { return { ok: false, error: 'Koneksi gagal.' }; }
}

function pipelineBlock(d) {
  const p = d.pipeline ?? { jobs: [], planning: {} };
  const pl = p.planning ?? {};
  const planText = pl.phase === 'running' ? `Manager sedang menyusun rencana (${pl.attempts ?? 0} penolakan kode).` : pl.phase === 'blocked' ? 'Perencanaan diblokir setelah draf ditolak kode berulang; dicoba lagi otomatis nanti.' : pl.needed ? `Antrean menipis; Manager akan diminta menyusun rencana ${pl.week}.` : 'Antrean rencana cukup.';
  return card(h('h4', {}, 'Produksi'), h('p', { class: 'sub' }, planText),
    p.jobs.length ? h('ul', {}, p.jobs.map((j) => h('li', {}, chip(j.id), ' ', chip(PHASE[j.phase] ?? j.phase, j.phase === 'blocked' ? 'warn' : j.phase === 'awaiting_owner' ? 'ok' : 'run'), j.stage ? ` ${STAGE[j.stage] ?? j.stage}` : '', j.qaLoops ? ` · putaran QA ${j.qaLoops}` : '', j.blockReason ? h('div', { class: 'sub' }, j.blockReason) : null,
      j.remaining?.length ? h('div', { class: 'sub' }, 'Catatan QA tersisa: ' + j.remaining.join('; ')) : null))) : h('p', { class: 'sub' }, 'Belum ada konten di jalur produksi. Orkestrator Mega Class memulai konten dari rencana.'));
}

function queueBlock(d, reload, pinEl, msg) {
  const q = d.queue ?? []; const live = q.filter((x) => x.status === 'menunggu' || x.status === 'disetujui');
  const rows = live.map((x) => {
    const note = h('input', { type: 'text', maxlength: '800', placeholder: 'Catatan (wajib untuk revisi/tolak)', 'aria-label': `Catatan ${x.id}` });
    const to = h('select', { 'aria-label': `Revisi ${x.id} dimulai dari` }, h('option', { value: 'designer' }, 'revisi desain'), h('option', { value: 'scriptwriter' }, 'revisi naskah'));
    const act = async (decision) => {
      msg.textContent = 'Mengirim…';
      const r = await post('/api/owner/megaclass/decide', { id: x.id, decision, note: note.value, to: to.value, pin: pinEl.value });
      msg.textContent = r.ok ? `${x.id}: ${decision} tercatat.` : (r.error ?? 'Gagal.'); if (r.ok) { pinEl.value = ''; reload(); }
    };
    const media = x.video ? h('video', { src: `/api/inspect/megavideo?id=${x.id}`, controls: true, width: '180', preload: 'metadata' }) : h('div', { class: 'mc-thumbs' }, x.slides.map((f) => h('a', { href: imgUrl(x.id, f), target: '_blank', rel: 'noopener' }, h('img', { src: imgUrl(x.id, f), alt: `${x.id} ${f}`, width: '110', loading: 'lazy' }))));
    const decided = x.decision;
    return h('li', {}, chip(x.id), ' ', chip(...(FUNNEL[x.funnel] ?? [x.funnel])), ' ', chip(x.format), ' ', x.platforms.join(' + '), ' · CTA ', x.cta,
      media, h('pre', { class: 'mc-caption' }, x.caption ?? ''),
      x.errors?.length ? h('p', { class: 'sub' }, 'Paket belum layak: ' + x.errors.join('; ')) : null, x.warnings?.length ? h('p', { class: 'sub' }, 'Catatan kode: ' + x.warnings.join('; ')) : null,
      decided ? h('p', { class: 'sub' }, `Keputusan: ${decided.decision}${decided.decision === 'approve' ? (decided.current ? ' (isi paket masih sama)' : ' — isi paket BERUBAH, perlu approve ulang') : ''}${decided.note ? ' · ' + decided.note : ''}`) : null,
      x.ok ? h('div', { class: 'owner-actions' }, note, to, h('button', { type: 'button', class: 'owner-approve', onclick: () => act('approve') }, '✔ Setujui'), h('button', { type: 'button', onclick: () => act('revise') }, '↺ Revisi'), h('button', { type: 'button', class: 'owner-reject', onclick: () => act('reject') }, '✖ Tolak')) : null);
  });
  return card(h('h4', {}, `Menunggu keputusan owner (${live.length})`), live.length ? h('ul', {}, rows) : h('p', { class: 'sub' }, 'Tidak ada konten yang menunggu. Konten muncul di sini setelah lolos QA; posting hanya terjadi setelah Anda menyetujui dan saklar live dinyalakan.'));
}

function publishBlock(d, reload, pinEl, msg) {
  const v = d.publish ?? { settings: { paused: true, platforms: {} }, blocked: [], ledger: [] }; const s = v.settings;
  const setting = async (body) => { msg.textContent = 'Menyimpan…'; const r = await post('/api/owner/megaclass/publish', { ...body, pin: pinEl.value }); msg.textContent = r.ok ? 'Pengaturan tersimpan.' : (r.error ?? 'Gagal.'); if (r.ok) { pinEl.value = ''; reload(); } };
  const live = (p) => h('button', { type: 'button', onclick: () => setting({ action: 'live', platform: p, value: !s.platforms?.[p]?.live }) }, `${p}: ${s.platforms?.[p]?.live ? 'LIVE (matikan)' : 'mati (nyalakan)'}`);
  return card(h('h4', {}, 'Penerbitan'), h('p', { class: 'sub' }, `Status: ${s.paused ? 'DIJEDA' : 'berjalan'} · jeda ${s.minGapHours ?? 44} jam antar posting per platform · maksimal ${s.maxPerDayPerPlatform ?? 1} per hari. Posting butuh: approve owner + hash cocok + saklar live + tidak dijeda.`),
    h('div', { class: 'owner-actions' }, h('button', { type: 'button', onclick: () => setting({ action: s.paused ? 'resume' : 'pause' }) }, s.paused ? '▶ Lanjutkan penerbitan' : '⏸ Jeda penerbitan'), live('instagram'), live('tiktok')),
    v.next ? h('p', { class: 'sub' }, `Berikutnya diposting: ${v.next.id} → ${v.next.platform}`) : null,
    v.blocked?.length ? h('ul', {}, v.blocked.slice(0, 6).map((b) => h('li', {}, `${b.id} · ${b.platform}: ${b.reasons.join('; ')}`))) : null,
    v.ledger?.length ? h('ul', {}, v.ledger.map((e) => h('li', { class: 'sub' }, `${(e.at ?? '').slice(0, 16).replace('T', ' ')} · ${e.content} · ${e.platform} · ${e.mode} · ${e.status}${e.error ? ' · ' + e.error : ''}`))) : null);
}

function resultsBlock(d, reload, pinEl, msg) {
  const r = d.results ?? { metrics: [], diagnosis: { notes: [] }, experiments: [] };
  const f = (k) => h('input', { type: 'number', min: '0', placeholder: k, 'aria-label': k, style: 'width:78px' });
  const content = h('input', { type: 'text', placeholder: 'MC-001', 'aria-label': 'Kode konten', style: 'width:84px' });
  const platform = h('select', { 'aria-label': 'Platform' }, ['instagram', 'tiktok'].map((p) => h('option', { value: p }, p)));
  const nums = ['views', 'likes', 'comments', 'shares', 'saves'].map(f);
  const save = h('button', { type: 'button', onclick: async () => { msg.textContent = 'Menyimpan…'; const body = { content: content.value.trim(), platform: platform.value, pin: pinEl.value }; ['views', 'likes', 'comments', 'shares', 'saves'].forEach((k, i) => { body[k] = nums[i].value; }); const res = await post('/api/owner/megaclass/metrics', body); msg.textContent = res.ok ? 'Metrik tercatat.' : (res.error ?? 'Gagal.'); if (res.ok) { pinEl.value = ''; reload(); } } }, 'Catat metrik');
  const dg = r.diagnosis ?? { notes: [] };
  return card(h('h4', {}, 'Hasil dan eksperimen'),
    h('p', { class: 'sub' }, `Diagnosis kode (${dg.contents ?? 0} konten ber-metrik): ` + (dg.notes?.length ? dg.notes.join(' ') : 'tidak ada anomali.')),
    r.managerNotes ? h('p', { class: 'sub' }, `Catatan Manager (${(r.managerNotes.at ?? '').slice(0, 10)}): ${r.managerNotes.notes}`) : null,
    (r.experiments ?? []).length ? h('ul', {}, r.experiments.map((e) => h('li', {}, chip(e.id), ` variabel ${e.variable} · ${e.measured}/${e.items} terukur · `, e.decided ? e.cells.map((c) => `${c.value}=${c.verdict}`).join(', ') : (e.reason ?? 'belum diputuskan')))) : h('p', { class: 'sub' }, 'Belum ada eksperimen.'),
    (r.metrics ?? []).length ? h('ul', {}, r.metrics.slice(-10).reverse().map((m) => h('li', { class: 'sub' }, `${m.content} · ${m.platform} · views ${m.metrics.views ?? '?'} · suka ${m.metrics.likes ?? '?'} · komentar ${m.metrics.comments ?? '?'} · simpan ${m.metrics.saves ?? '?'} · ${m.source}`))) : h('p', { class: 'sub' }, 'Belum ada metrik. Kolektor membaca TikTok Studio dan Instagram setelah ada konten yang diposting; angka Instagram yang tidak terbaca bisa Anda catat di bawah.'),
    h('div', { class: 'owner-actions' }, content, platform, nums, save));
}

function planBlock(d) {
  const items = d.plan?.items ?? [];
  if (!items.length) return card(h('h4', {}, 'Rencana konten'), h('p', { class: 'sub' }, 'Belum ada rencana. Manager menyusunnya; kode menolak rencana yang melanggar aturan (komposisi funnel, minimal 1 BOFU per minggu, maksimal 4 per minggu, satu variabel per eksperimen).'));
  const weeks = [...new Set(items.map((i) => i.week))].sort();
  return weeks.map((w) => {
    const rows = items.filter((i) => i.week === w); const s = d.plan.summary?.[w] ?? {};
    return card(h('h4', {}, `${w} · ${rows.length} konten (TOFU ${s.tofu ?? 0}, MOFU ${s.mofu ?? 0}, BOFU ${s.bofu ?? 0})`),
      h('ul', {}, rows.map((i) => h('li', {}, chip(i.id), ' ', chip(...(FUNNEL[i.funnel] ?? [i.funnel])), ' ', chip(i.status ?? 'rencana'), ' ', `${i.segment} · ${i.angle} · ${i.format} · ${i.style} · CTA ${i.cta} · ${i.platforms.join('+')}`,
        i.experiment ? chip(`uji ${i.experiment.variable}`, 'warn') : null, h('div', { class: 'sub' }, i.hypothesis)))));
  });
}

function leadBlock(d, reload, pinEl, msg) {
  const sum = d.leads?.summary ?? { total: 0, qualified: 0, byContent: {}, bySegment: {} };
  const codes = (d.plan?.items ?? []).map((i) => i.id);
  const platform = h('select', { 'aria-label': 'Platform' }, ['instagram', 'tiktok', 'web', 'other'].map((p) => h('option', { value: p }, p)));
  const content = h('select', { 'aria-label': 'Kode konten' }, h('option', { value: '' }, '(tanpa kode)'), codes.map((c) => h('option', { value: c }, c)));
  const outcome = h('select', { 'aria-label': 'Hasil' }, OUTCOMES.map((o) => h('option', { value: o }, o)));
  const note = h('input', { type: 'text', maxlength: '300', placeholder: 'Catatan (mis. minta contoh company profile)', 'aria-label': 'Catatan' });
  const save = h('button', { type: 'button', onclick: async () => { msg.textContent = 'Menyimpan…'; const r = await post('/api/owner/lead', { platform: platform.value, content: content.value || null, outcome: outcome.value, note: note.value, pin: pinEl.value }); msg.textContent = r.ok ? `Tercatat (${r.id}).` : (r.error ?? 'Gagal mencatat.'); if (r.ok) { pinEl.value = ''; note.value = ''; reload(); } } }, 'Catat lead');
  return card(h('h4', {}, `Lead · ${sum.total} tercatat, ${sum.qualified} berkualitas`),
    Object.keys(sum.byContent).length ? h('p', { class: 'sub' }, 'Per konten: ' + Object.entries(sum.byContent).map(([k, v]) => `${k} ${v}`).join(', ')) : h('p', { class: 'sub' }, 'Belum ada lead. Catat tiap chat WhatsApp masuk; kode [MC-n] ada di pesan pertama.'),
    h('div', { class: 'owner-actions' }, platform, content, outcome, note, save),
    (d.leads?.recent ?? []).length ? h('ul', {}, d.leads.recent.map((l) => h('li', {}, `${(l.at ?? '').slice(0, 10)} · ${l.platform} · ${l.content ?? 'tanpa kode'} · ${l.outcome}${l.note ? ' · ' + l.note : ''}`))) : null);
}

export function megaclassTab(d, reload, ownerInfo) {
  const canAct = ownerInfo?.enabled && ownerInfo?.pinSet;
  const pin = h('input', { type: 'password', autocomplete: 'off', placeholder: 'PIN owner', class: 'owner-pin', 'aria-label': 'PIN owner' });
  const msg = h('p', { class: 'sub', role: 'status' });
  const head = h('div', {}, h('p', { class: 'sub' }, 'Mega Class Digital · konten terencana (ADR-0007). Posting tiap 2 hari = maksimal 4 per minggu. Agent tidak membaca atau membalas WhatsApp; lead dicatat owner. Agent tidak memegang approval: semua keputusan di sini milik Anda.'),
    canAct ? h('div', { class: 'owner-actions' }, pin) : h('p', { class: 'sub' }, ownerInfo?.enabled ? 'Atur PIN owner dulu (di panel keputusan konten).' : 'Tombol keputusan belum aktif: jalankan Office View dengan --enable-owner.'), msg);
  return h('div', {}, head, pipelineBlock(d), queueBlock(d, reload, pin, msg), publishBlock(d, reload, pin, msg), resultsBlock(d, reload, pin, msg), planBlock(d), leadBlock(d, reload, pin, msg));
}
