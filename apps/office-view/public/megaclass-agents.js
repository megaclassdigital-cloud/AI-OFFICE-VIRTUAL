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

export const MEGA_TABS = [['all', '📚 Semua Konten'], ['show', '🎞️ Tayangan'], ['manager', '🧭 Manager'], ['scriptwriter', '✍️ Scriptwriter'], ['designer', '🎨 Designer'], ['videoeditor', '🎬 Video Editor'], ['qa', '✅ QA'], ['publikasi', '📣 Publikasi'], ['megaclass', '🏢 Ringkasan']];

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
