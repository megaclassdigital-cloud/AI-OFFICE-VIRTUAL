// megaclass-agents.js — tab per agen di TV Mega Class: Semua Konten, Manager, Scriptwriter, Designer, Video Editor, QA, Publikasi.
// Hanya membaca /api/inspect/megacontent (dibangun kode dari berkas keluaran). Semua teks dirender lewat textContent.
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const chip = (t, tone = '') => h('span', { class: `tv-chip ${tone}` }, t);
const card = (...k) => h('div', { class: 'tv-card' }, ...k);
const empty = (t) => h('p', { class: 'tv-empty' }, t);
const img = (id, f) => `/api/inspect/image?path=${encodeURIComponent(`megaclass/runs/${id}/render/${f}`)}`;
const PHASE = { queued: 'antre', running: 'dikerjakan', rendering: 'dirender kode', awaiting_owner: 'menunggu owner', approved: 'disetujui', done: 'selesai', blocked: 'TERBLOKIR' };
const STAGE_NAME = { scriptwriter: 'Scriptwriter', designer: 'Designer', 'video-editor': 'Video Editor', qa: 'QA' };
const ST_TONE = { rencana: '', produksi: 'run', menunggu: 'ok', disetujui: 'ok', ditolak: 'warn', tayang: 'ok', dinilai: 'ok' };

export const MEGA_TABS = [['all', '📚 Semua Konten'], ['show', '🎞️ Tayangan'], ['live', '🔴 Live'], ['manager', '🧭 Manager'], ['scriptwriter', '✍️ Scriptwriter'], ['designer', '🎨 Designer'], ['videoeditor', '🎬 Video Editor'], ['qa', '✅ QA'], ['publikasi', '📣 Publikasi'], ['megaclass', '🏢 Ringkasan'], ['token', '🔢 Token']];

function statusBar(c) {
  const j = c.job;
  return h('div', { class: 'tv-card' }, chip(c.id), ' ', chip(c.item.status ?? 'rencana', ST_TONE[c.item.status ?? 'rencana'] ?? ''), ' ', chip(`${c.item.funnel?.toUpperCase()} · ${c.item.format}`), ' ',
    j ? [chip(PHASE[j.phase] ?? j.phase, j.phase === 'blocked' ? 'warn' : 'run'), j.stage ? ` sedang: ${STAGE_NAME[j.stage] ?? j.stage}` : '', j.qaLoops ? ` · putaran QA ${j.qaLoops}` : ''] : h('span', { class: 'sub' }, ' belum masuk jalur produksi'),
    j?.blockReason ? h('div', { class: 'tv-warn' }, '⛔ ' + j.blockReason) : null);
}
const kv = (k, v) => (v == null || v === '' ? null : h('p', {}, h('b', {}, k + ': '), String(v)));

export function allContents(plan, onPick, board = []) {
  const items = plan?.items ?? [];
  if (!items.length) return empty('Belum ada rencana konten. Manager menyusun otomatis, atau minta lewat chat Manager.');
  const cover = new Map(board.filter((x) => x.cover).map((x) => [x.id, x.cover]));
  return h('div', {}, h('p', { class: 'tv-lead' }, `${items.length} konten di rencana. Klik satu untuk melihat hasil tiap agen.`),
    h('ul', { class: 'mega-all' }, items.slice().sort((a, b) => b.id.localeCompare(a.id)).map((i) => h('li', {},
      cover.has(i.id) ? h('img', { src: `/api/inspect/image?path=${encodeURIComponent(cover.get(i.id))}`, alt: i.id, width: 54, loading: 'lazy', style: 'vertical-align:middle;border-radius:6px;margin-right:8px' }) : null,
      h('button', { type: 'button', class: 'ghost', onclick: () => onPick(i.id) }, i.id), ' ', chip(i.status ?? 'rencana', ST_TONE[i.status ?? 'rencana'] ?? ''), ' ', chip(`${i.funnel} · ${i.format}`), ` ${i.week} · ${i.angle} · ${i.platforms.join('+')}`))));
}

function managerView(c) {
  const i = c.item;
  return h('div', {}, statusBar(c), card(h('h4', {}, 'Rencana Manager'), kv('Minggu', i.week), kv('Funnel / segmen', `${i.funnel} / ${i.segment}`), kv('Sudut', i.angle), kv('Gaya', i.style), kv('CTA', i.cta), kv('Platform', i.platforms.join(' + ')), kv('Hipotesis', i.hypothesis),
    i.experiment ? kv('Eksperimen', `${i.experiment.id} (variabel ${i.experiment.variable})`) : null));
}
function scriptView(c) {
  const b = c.brief; if (!b) return h('div', {}, statusBar(c), empty('Scriptwriter belum menulis brief untuk konten ini.'));
  return h('div', {}, statusBar(c), card(h('h4', {}, 'Brief inti'), kv('Hook', b.hook), h('ol', {}, (b.story ?? []).map((s) => h('li', {}, s))), kv('Bukti', `${b.proof?.source ?? '-'}${b.proof?.ref ? ' · ' + b.proof.ref : ''}`), kv('CTA', b.cta)),
    b.video?.scenes?.length ? card(h('h4', {}, 'Adegan video (usulan naskah)'), h('ol', {}, b.video.scenes.map((s) => h('li', {}, `${s.narration} — ${s.visual} (${s.seconds ?? '?'} dtk)`)))) : null,
    b.design ? card(h('h4', {}, 'Teks desain'), kv('Judul', b.design.headline), h('ul', {}, (b.design.points ?? []).map((p) => h('li', {}, p))), kv('Caption', b.design.caption)) : null);
}
function frames(c) {
  const files = c.render?.files ?? []; if (!files.length) return null;
  return h('div', { class: 'mega-frames' }, files.map((f) => h('img', { src: img(c.id, f), alt: f, loading: 'lazy', width: 180 })));
}
function designerView(c) {
  if (c.item.format === 'video-faceless') return h('div', {}, statusBar(c), empty('Konten ini video faceless: rancangannya dikerjakan Video Editor (tab 🎬).'));
  const d = c.design; if (!d) return h('div', {}, statusBar(c), empty('Designer belum menulis rancangan untuk konten ini.'));
  return h('div', {}, statusBar(c), card(h('h4', {}, `Rancangan (${d.colorVariant})`), h('ol', {}, d.slides.map((s) => h('li', {}, chip(s.template), ' ', Object.values(s.slots).flat().join(' · ')))), d.notes ? kv('Catatan', d.notes) : null), frames(c));
}
function videoEditorView(c) {
  if (c.item.format !== 'video-faceless') return h('div', {}, statusBar(c), empty('Konten ini bukan video faceless; Video Editor tidak terlibat.'));
  const s = c.storyboard; if (!s) return h('div', {}, statusBar(c), empty('Video Editor belum menulis storyboard untuk konten ini.'));
  const total = s.scenes.reduce((a, x) => a + x.seconds, 0);
  return h('div', {}, statusBar(c), card(h('h4', {}, `Storyboard · palet ${s.palette} · ${s.scenes.length} adegan · ${total} dtk`),
    h('ol', {}, s.scenes.map((x) => h('li', {}, chip(x.type), ' ', chip(`${x.seconds} dtk`), x.transition ? ' ' + x.transition + ' · ' : ' ', x.label ? h('b', {}, x.label + ' — ') : '', x.caption))), s.notes ? kv('Catatan', s.notes) : null),
    c.video ? card(h('h4', {}, 'Hasil render'), h('video', { src: `/api/inspect/megavideo?id=${encodeURIComponent(c.id)}`, controls: true, preload: 'metadata', style: 'max-width:320px;border-radius:12px' })) : null, frames(c));
}
function qaView(c) {
  const q = c.qa; const ck = c.checks;
  return h('div', {}, statusBar(c),
    ck ? card(h('h4', {}, 'Pemeriksaan kode'), chip(ck.ok ? 'lolos' : 'GAGAL', ck.ok ? 'ok' : 'warn'), (ck.errors ?? []).length ? h('ul', {}, ck.errors.map((e) => h('li', {}, e))) : null, (ck.warnings ?? []).length ? h('ul', { class: 'sub' }, ck.warnings.map((e) => h('li', {}, e))) : null) : null,
    q ? card(h('h4', {}, 'Vonis QA'), chip(q.passed ? 'lolos' : 'ditolak', q.passed ? 'ok' : 'warn'), h('ul', {}, (q.notes ?? []).map((n) => h('li', {}, n))), q.returnTo ? kv('Kembali ke', q.returnTo) : null) : empty('QA belum memeriksa konten ini.'),
    c.job?.remaining?.length ? card(h('h4', {}, 'Catatan tersisa untuk owner'), h('ul', {}, c.job.remaining.map((n) => h('li', {}, n)))) : null,
    c.archive?.length ? h('p', { class: 'sub' }, 'Putaran sebelumnya diarsipkan: ' + c.archive.join(', ')) : null);
}
function publishView(c) {
  const dec = c.decisions ?? []; const led = c.ledger ?? [];
  return h('div', {}, statusBar(c),
    card(h('h4', {}, 'Keputusan owner'), dec.length ? h('ul', {}, dec.map((d) => h('li', {}, `${String(d.at).slice(0, 16).replace('T', ' ')} · ${d.decision}${d.note ? ' — ' + d.note : ''}`))) : h('p', { class: 'sub' }, 'Belum ada keputusan owner.')),
    card(h('h4', {}, 'Riwayat posting'), led.length ? h('ul', {}, led.map((e) => h('li', {}, `${String(e.at).slice(0, 16).replace('T', ' ')} · ${e.platform} · ${e.mode} · ${e.status}${e.error ? ' — ' + e.error : ''}`))) : h('p', { class: 'sub' }, 'Belum pernah diposting. Penerbitan hanya setelah approval owner dan saklar live dinyalakan.')));
}
function showView(c) {
  const fr = frames(c); const v = c.video ? card(h('h4', {}, 'Video'), h('video', { src: `/api/inspect/megavideo?id=${encodeURIComponent(c.id)}`, controls: true, preload: 'metadata', style: 'max-width:320px;border-radius:12px' })) : null;
  return h('div', {}, statusBar(c), v, fr ?? (v ? null : empty('Belum ada hasil render untuk konten ini.')));
}
export const VIEWS = { show: showView, manager: managerView, scriptwriter: scriptView, designer: designerView, videoeditor: videoEditorView, qa: qaView, publikasi: publishView };

// ── LIVE: siapa mengerjakan apa sekarang (dibaca dari /api/inspect/megalive; diperbarui tiap 4 dtk oleh tv.js) ──
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clock = (ms) => new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const SHORT_MODEL = (a) => (a.adapter === 'claude_local' ? `Claude ${String(a.model ?? '').replace('claude-', '')}` : a.adapter === 'codex_local' ? 'ChatGPT (codex)' : String(a.model ?? a.adapter ?? '').replace(/^(opencode|google)\//, ''));
const AGENT_ICON = { Manager: '🧭', Researcher: '🔎', Scriptwriter: '✍️', Designer: '🎨', 'Video Editor': '🎬', QA: '✅' };
const STAGE_LABEL = { scriptwriter: 'Scriptwriter', designer: 'Designer', 'video-editor': 'Video Editor', qa: 'QA' };

function agentCard(a, nowMs) {
  const working = a.status === 'working';
  const tone = working ? 'run' : a.status === 'error' ? 'bad' : a.status === 'paused' ? 'warn' : '';
  const label = working ? 'SEDANG BEKERJA' : a.status === 'error' ? 'ERROR' : a.status === 'paused' ? 'DIJEDA' : 'menganggur';
  return h('div', { class: `tv-card live-agent ${working ? 'on' : ''}` },
    h('div', { class: 'row' }, h('b', {}, `${AGENT_ICON[a.name] ?? '🤖'} ${a.name}`), chip(label, tone), working && a.startedAt ? h('span', { class: 'live-timer', 'data-since': Date.parse(a.startedAt) }, mmss(nowMs - Date.parse(a.startedAt))) : null),
    h('p', { class: 'sub' }, SHORT_MODEL(a)),
    working && a.task ? h('p', {}, a.task) : null,
    working ? h('ul', { class: 'live-act' }, (a.activity.length ? a.activity.slice(-4) : [{ ts: nowMs, tool: 'berpikir', label: 'menunggu keluaran pertama dari model…' }]).map((x) => h('li', {}, h('span', { class: 'sub' }, clock(x.ts) + ' '), `${x.tool}${x.label ? ' · ' + x.label : ''}`.slice(0, 110)))) : null,
    !working && a.last ? h('p', { class: 'sub' }, `Terakhir: ${a.last.status === 'succeeded' ? 'selesai' : a.last.status} ${clock(Date.parse(a.last.at))}`, a.last.error ? ` · ${a.last.error}` : '') : null);
}
function jobCard(j, nowMs) {
  const order = ['scriptwriter', 'designer', 'qa'];
  const cur = j.stage;
  return h('div', { class: 'tv-card' },
    h('div', { class: 'row' }, chip(j.id), chip(PHASE[j.phase] ?? j.phase, j.phase === 'blocked' ? 'warn' : 'run'), j.stageStartedMs && j.phase === 'running' ? h('span', { class: 'live-timer', 'data-since': j.stageStartedMs }, mmss(nowMs - j.stageStartedMs)) : null,
      j.qaLoops ? chip(`putaran QA ${j.qaLoops}`) : null, j.invalid ? chip(`ditolak kode ${j.invalid}×`, 'warn') : null),
    h('div', { class: 'row live-steps' }, ['scriptwriter', 'designer/video', 'render', 'qa', 'owner'].map((s, i) => {
      const idx = { 0: 0, 1: 1, 2: 1.5, 3: 2, 4: 3 }[i];
      const here = j.phase === 'rendering' ? s === 'render' : j.phase === 'awaiting_owner' || j.phase === 'approved' || j.phase === 'done' ? s === 'owner' : (cur === 'scriptwriter' && s === 'scriptwriter') || ((cur === 'designer' || cur === 'video-editor') && s === 'designer/video') || (cur === 'qa' && s === 'qa');
      const done = !here && (j.phase === 'awaiting_owner' || j.phase === 'approved' || j.phase === 'done' ? s !== 'owner' : idx < ({ scriptwriter: 0, designer: 1, 'video-editor': 1, qa: 2 }[cur] ?? (j.phase === 'rendering' ? 1.5 : 0)));
      return chip(`${done ? '✓ ' : here ? '▶ ' : ''}${s}`, here ? 'run' : done ? 'ok' : '');
    })),
    j.qaLoops ? h('div', { class: 'sub' }, `QA menolak ${j.qaLoops}× → pekerjaan kembali ke Designer/Video (maks 2 putaran). Setelah revisi: render → QA lagi.`) : null,
    (j.history ?? []).length ? h('div', { class: 'sub' }, j.history.map((x) => `${new Date(x.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} ${x.text}`).join(' · ')) : null,
    j.blockReason ? h('div', { class: 'tv-warn' }, '⛔ ' + j.blockReason) : null);
}
export function liveView(d) {
  if (!d) return empty('Memuat…');
  if (d.error) return empty(d.error);
  const nowMs = d.nowMs; const busy = d.agents.filter((a) => a.status === 'working');
  return h('div', { class: 'mega-live' },
    h('p', { class: 'tv-lead' }, busy.length ? `🔴 ${busy.length} agen sedang bekerja: ${busy.map((a) => a.name).join(', ')}.` : (d.jobs.some((j) => ['running', 'rendering'].includes(j.phase)) ? '⏳ Kode sedang memproses (render/pemeriksaan); belum ada agen yang menjalankan run.' : 'Tidak ada produksi berjalan.')),
    d.jobs.length ? h('div', {}, d.jobs.map((j) => jobCard(j, nowMs))) : null,
    h('div', { class: 'tv-grid' }, d.agents.map((a) => agentCard(a, nowMs))),
    h('div', { class: 'tv-card' }, h('h4', {}, 'Kejadian terbaru'), d.events.length ? h('ul', { class: 'live-feed' }, d.events.slice(0, 18).map((e) => h('li', {}, h('span', { class: 'sub' }, clock(e.at) + ' '), chip(e.src === 'model' ? 'model' : 'alur', e.src === 'model' ? 'warn' : ''), ' ' + e.text))) : empty('Belum ada kejadian.')));
}
// Penghitung waktu berjalan: memperbarui semua .live-timer tiap detik tanpa memuat ulang data.
setInterval(() => { for (const el of document.querySelectorAll('.live-timer')) { const s = Number(el.dataset.since); if (s) el.textContent = mmss(Date.now() - s); } }, 1000);

// ── GAYA EDUKASIAI: grid kartu konten, tayangan (slide/video) + keputusan owner di samping ──
const ownerWord = { approve: 'disetujui', revise: 'dikirim revisi', reject: 'ditolak' };

/** Grid kartu (seperti 📚 Semua Konten EdukasiAI). onPick(id) membuka tayangan. ctx.thumbImg memuat gambar kecil. */
export function contentGrid(mega, onPick, ctx) {
  const items = (mega?.plan?.items ?? []).slice().sort((a, b) => b.id.localeCompare(a.id));
  if (!items.length) return empty('Belum ada rencana konten. Manager menyusun otomatis, atau minta lewat chat Manager.');
  const cover = new Map((mega.board ?? []).filter((x) => x.cover).map((x) => [x.id, x.cover]));
  const jobs = new Map((mega.pipeline?.jobs ?? []).map((j) => [j.id, j]));
  const queue = new Map((mega.queue ?? []).map((q) => [q.id, q]));
  const wait = items.filter((i) => queue.get(i.id)?.status === 'menunggu').length;
  return h('div', {},
    wait ? h('div', { class: 'tv-warn' }, h('b', {}, `✋ ${wait} konten menunggu keputusan Anda.`), ' Klik kartunya untuk melihat isi dan menyetujui.') : null,
    h('p', { class: 'tv-lead' }, `${items.length} konten. Klik kartu untuk membuka tayangannya.`),
    h('div', { class: 'tv-all' }, items.map((i) => {
      const j = jobs.get(i.id); const q = queue.get(i.id);
      const stat = q?.status === 'menunggu' ? ['✋ MENUNGGU APPROVAL ANDA', 'ok'] : j?.phase === 'running' ? [`▶ ${STAGE_NAME[j.stage] ?? 'dikerjakan'}${j.qaLoops ? ` · putaran QA ${j.qaLoops}` : ''}`, 'run'] : j?.phase === 'blocked' ? ['⛔ TERBLOKIR', 'warn'] : [i.status ?? 'rencana', ST_TONE[i.status ?? 'rencana'] ?? ''];
      return h('button', { type: 'button', class: 'tv-item', onclick: () => onPick(i.id), title: i.angle },
        cover.has(i.id) ? h('div', { class: 'cv' }, ctx.thumbImg(cover.get(i.id), { alt: '' })) : h('div', { class: 'ph' }, i.format === 'video-faceless' ? 'video faceless' : 'belum ada gambar'),
        h('div', { class: 'meta' },
          h('div', { class: 'row' }, h('b', {}, i.id), chip(stat[0], stat[1])),
          h('div', { class: 'ttl' }, i.angle), h('div', { class: 'sub' }, `${(i.funnel ?? '').toUpperCase()} · ${i.format} · ${i.platforms.join('+')}`), h('div', { class: 'sub' }, i.week)));
    })));
}

/** Footer tahap seperti bar tahap EdukasiAI. */
export function stageBar(c) {
  const j = c?.job; if (!j) return [];
  const video = c.item?.format === 'video-faceless';
  const order = [['scriptwriter', 'Scriptwriter'], [video ? 'video-editor' : 'designer', video ? 'Video Editor' : 'Designer'], ['render', 'Render (kode)'], ['qa', 'QA'], ['owner', 'Owner']];
  const at = j.phase === 'rendering' ? 'render' : ['awaiting_owner', 'approved', 'done'].includes(j.phase) ? 'owner' : j.stage;
  const pos = order.findIndex(([k]) => k === at);
  return order.map(([k, label], i) => h('div', { class: `stg ${i < pos ? 'done' : i === pos ? (k === 'owner' ? 'blocked' : 'running') : ''}`, title: label }, h('span', { class: 'dot' }), h('b', {}, label), h('small', {}, i < pos ? 'selesai' : i === pos ? (k === 'owner' ? 'menunggu keputusan Anda' : 'sedang bekerja') : 'menunggu')));
}

function decisionPanel(c, q, ctx) {
  if (!q) return null;
  if (q.status === 'disetujui' && q.decision?.current) return h('div', { class: 'tv-card' }, h('b', {}, '✔ Sudah disetujui Owner'), h('p', { class: 'sub' }, 'Posting hanya jalan bila saklar live platform menyala (tab 📣 Publikasi).'));
  if (!['menunggu', 'disetujui'].includes(q.status)) return null;
  const owner = ctx.owner; const canAct = owner?.enabled && owner?.pinSet;
  const msg = h('div', { class: 'owner-msg', role: 'status' });
  const pin = h('input', { type: 'password', autocomplete: 'off', placeholder: 'PIN owner', class: 'owner-pin', 'aria-label': 'PIN owner' });
  const note = h('textarea', { rows: '3', class: 'owner-note', placeholder: 'Catatan (wajib untuk Revisi/Tolak): sebut slide/bagian yang salah', 'aria-label': 'Catatan keputusan' });
  const to = h('select', { class: 'owner-stage', 'aria-label': 'Revisi dimulai dari' }, h('option', { value: 'designer' }, c.item?.format === 'video-faceless' ? 'Revisi mulai dari: Video Editor/desain' : 'Revisi mulai dari: Designer (visual)'), h('option', { value: 'scriptwriter' }, 'Revisi mulai dari: Scriptwriter (naskah)'));
  const form = h('div', { class: 'owner-form' });
  const btns = () => form.parentNode.querySelectorAll('button');
  const send = async (decision) => {
    if (!pin.value) { msg.textContent = 'Isi PIN owner dulu.'; msg.className = 'owner-msg bad'; return; }
    if (decision !== 'approve' && !note.value.trim()) { msg.textContent = 'Catatan wajib untuk revisi/tolak.'; msg.className = 'owner-msg bad'; return; }
    msg.textContent = 'Memproses…'; msg.className = 'owner-msg';
    for (const b of btns()) b.disabled = true;
    const r = await ctx.post('/api/owner/megaclass/decide', { id: c.id, decision, note: note.value, to: to.value, pin: pin.value });
    pin.value = '';
    if (!r.ok) { msg.textContent = r.error ?? 'Gagal.'; msg.className = 'owner-msg bad'; for (const b of btns()) b.disabled = false; return; }
    msg.textContent = `${c.id} ${ownerWord[decision]}.`; msg.className = 'owner-msg ok'; ctx.reload();
  };
  const ask = (decision, label, cls) => h('button', { type: 'button', class: cls, onclick: () => {
    form.replaceChildren(...[decision !== 'approve' ? note : null, decision === 'revise' ? to : null, pin, h('div', { class: 'owner-actions' }, h('button', { type: 'button', class: cls, onclick: () => send(decision) }, `Konfirmasi: ${label}`), h('button', { type: 'button', class: 'ghost sm', onclick: () => { form.replaceChildren(); msg.textContent = ''; } }, 'Batal'))].filter(Boolean));
    (decision === 'approve' ? pin : note).focus();
  } }, label);
  return h('div', { class: 'tv-card decide' }, h('h4', {}, 'Menunggu keputusan Owner'),
    q.decision && !q.decision.current ? h('p', { class: 'sub' }, `Keputusan sebelumnya: ${q.decision.decision} — isi paket BERUBAH, perlu keputusan baru.`) : null,
    q.errors?.length ? h('p', { class: 'tv-warn' }, 'Paket belum layak: ' + q.errors.join('; ')) : null,
    q.warnings?.length ? h('p', { class: 'sub' }, 'Catatan kode: ' + q.warnings.join('; ')) : null,
    canAct && q.ok ? h('div', { class: 'owner-panel' }, h('p', { class: 'sub' }, 'Paket lolos QA. Keputusan Anda dicatat dan terikat pada isi paket saat ini.'),
      h('div', { class: 'owner-actions' }, ask('approve', '✔ Setujui', 'owner-approve'), ask('revise', '↺ Revisi', ''), ask('reject', '✖ Tolak', 'owner-reject')), form, msg)
      : h('p', { class: 'sub' }, !q.ok ? 'Tombol nonaktif sampai paket layak.' : owner?.enabled ? 'Atur PIN owner dulu (panel keputusan di TV EdukasiAI).' : 'Tombol keputusan belum aktif: jalankan Office View dengan --enable-owner.'));
}

let player = null; // satu <video> per hasil render
function videoPlayer(c) {
  const key = `${c.id}|${c.render?.renderedAt ?? ''}`;
  if (player?.key !== key) {
    const first = c.render?.files?.[0];
    player = { key, el: h('video', { class: 'tv-video', src: `/api/inspect/megavideo?id=${encodeURIComponent(c.id)}`, controls: true, playsinline: true, preload: 'metadata', poster: first ? img(c.id, first) : '' }) };
  }
  return player.el;
}

/** Tayangan satu konten: penampil slide/video di kiri, keputusan + isi di kanan (mirip tab 🎞️ Tayangan EdukasiAI). */
export function contentShow(c, q, ctx) {
  const files = c.render?.files ?? [];
  const idx = Math.min(ctx.slide ?? 0, Math.max(0, files.length - 1));
  const nav = (d) => ctx.setSlide((idx + d + files.length) % files.length);
  const stage = c.video
    ? h('div', { class: 'tv-viewer' }, videoPlayer(c))
    : files.length ? h('div', { class: 'tv-viewer' }, h('button', { type: 'button', class: 'nav', onclick: () => nav(-1), 'aria-label': 'Sebelumnya' }, '‹'), h('a', { href: img(c.id, files[idx]), target: '_blank', rel: 'noopener', title: 'Buka ukuran penuh' }, h('img', { src: img(c.id, files[idx]), alt: `Slide ${idx + 1}` })), h('button', { type: 'button', class: 'nav', onclick: () => nav(1), 'aria-label': 'Berikutnya' }, '›'))
      : h('div', { class: 'tv-empty' }, c.job?.phase === 'running' ? `Belum ada render: ${STAGE_NAME[c.job.stage] ?? 'agen'} sedang bekerja.` : 'Belum ada hasil render untuk konten ini.');
  const thumbs = !c.video && files.length > 1 ? h('div', { class: 'tv-thumbs' }, files.map((f, i) => h('button', { type: 'button', class: i === idx ? 'on' : '', onclick: () => ctx.setSlide(i) }, ctx.thumbImg(`megaclass/runs/${c.id}/render/${f}`, { alt: `Slide ${i + 1}` })))) : null;
  const b = c.brief; const sb = c.storyboard; const d = c.design; const qa = c.qa;
  const kpi = h('div', { class: 'tv-kpi' }, [['🎞️', files.length || (sb?.scenes?.length ?? 0), c.video ? 'file/adegan' : 'slide'], ['🔁', c.job?.qaLoops ?? 0, 'putaran QA'], ['✅', qa ? (qa.passed ? 'lolos' : 'ditolak') : '–', 'QA'], ['📣', (c.item?.platforms ?? []).length, 'platform']].map(([i, v, l]) => h('div', {}, h('b', {}, `${i} ${v}`), h('small', {}, l))));
  const side = h('div', { class: 'tv-side' },
    h('h3', {}, `${c.id} · ${b?.hook ?? c.item?.angle ?? ''}`.slice(0, 120)), kpi, decisionPanel(c, q, ctx),
    c.job?.blockReason ? h('div', { class: 'tv-warn' }, '⛔ ' + c.job.blockReason) : null,
    c.job?.phase === 'running' ? h('div', { class: 'tv-warn' }, `⏳ Masih dikerjakan: ${STAGE_NAME[c.job.stage] ?? c.job.stage}${c.job.qaLoops ? ` (putaran QA ${c.job.qaLoops}/2: QA menolak → kembali ke ${c.item?.format === 'video-faceless' ? 'Video Editor' : 'Designer'} → render → QA lagi)` : ''}.`) : null,
    q?.decision ? h('p', { class: 'sub' }, `Keputusan terakhir: ${q.decision.decision}${q.decision.note ? ' — ' + q.decision.note : ''}`) : null,
    b ? card(h('h4', {}, 'Isi konten'), kv('Hook', b.hook), h('ol', {}, (b.story ?? []).map((s) => h('li', {}, s))), kv('Bukti', `${b.proof?.source ?? '-'}${b.proof?.ref ? ' · ' + b.proof.ref : ''}`), kv('CTA', b.cta)) : null,
    q?.caption ? card(h('h4', {}, 'Caption'), h('p', { class: 'pre' }, q.caption)) : (b?.design?.caption ? card(h('h4', {}, 'Caption'), h('p', { class: 'pre' }, b.design.caption)) : null),
    sb ? card(h('h4', {}, `Storyboard · ${sb.scenes.length} adegan`), h('ol', {}, sb.scenes.map((x) => h('li', {}, chip(x.type), ` ${x.seconds} dtk · `, x.label ? h('b', {}, x.label + ' — ') : '', x.caption)))) : d ? card(h('h4', {}, 'Rancangan slide'), h('ol', {}, d.slides.map((s) => h('li', {}, chip(s.template), ' ', Object.values(s.slots).flat().join(' · '))))) : null,
    sb?.sound ? card(h('h4', {}, '🎵 Backsound tren (dipasang owner saat posting)'), sb.sound.mood ? kv('Mood', `${sb.sound.mood}${sb.sound.bpm ? ' · ' + sb.sound.bpm + ' BPM' : ''}`) : null, (sb.sound.recommendations ?? []).length ? h('ol', {}, sb.sound.recommendations.map((r) => h('li', {}, h('b', {}, `${r.title}${r.artist ? ' — ' + r.artist : ''}`), ` (${r.platform}) · ${r.why} · sumber: ${r.source}, dicek ${r.checkedAt}`))) : h('p', { class: 'sub' }, 'Tidak ada sound tren yang bisa diverifikasi.'), sb.sound.fallback ? kv('Cadangan', sb.sound.fallback) : null) : (sb ? card(h('h4', {}, '🎵 Backsound'), h('p', { class: 'sub' }, 'Video Editor belum mengisi rekomendasi sound tren.')) : null),
    qa ? card(h('h4', {}, 'Vonis QA'), chip(qa.passed ? 'lolos' : 'ditolak', qa.passed ? 'ok' : 'warn'), (qa.notes ?? []).length ? h('ul', {}, qa.notes.map((n) => h('li', {}, n))) : h('p', { class: 'sub' }, 'Tanpa catatan.')) : null,
    c.job?.remaining?.length ? card(h('h4', {}, 'Catatan QA tersisa'), h('ul', {}, c.job.remaining.map((n) => h('li', {}, n)))) : null,
    c.archive?.length ? h('p', { class: 'sub' }, 'Putaran sebelumnya diarsipkan: ' + c.archive.join(', ')) : null);
  return h('div', { class: 'tv-show' }, h('div', { class: 'tv-stage' }, stage, thumbs), side);
}
