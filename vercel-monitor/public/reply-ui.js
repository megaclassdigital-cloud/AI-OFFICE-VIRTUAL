// reply-ui.js — tab "Komentar" di TV: data engagement + draf balasan komentar yang menunggu keputusan owner.
// Setujui = pakai draf apa adanya. Tolak = owner menulis balasan sendiri; teks itu langsung siap dikirim (tanpa putaran model baru).
// Semua teks dari server dirender lewat textContent. PIN hanya dikirim ke /api/owner/reply-decide dan tidak disimpan.
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const post = async (path, body) => {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch { return { ok: false, data: { error: 'koneksi gagal' } }; }
};
const PLATFORM_MAX = { tiktok: 150, instagram: 2200 };
const STATE = { menunggu: ['Menunggu keputusan', 'warn'], 'siap-kirim': ['Disetujui · menunggu dikirim', 'run'], 'gagal-kirim': ['Gagal dikirim', 'bad'], terkirim: ['Terkirim', 'ok'], dilewati: ['Dilewati', ''] };
const KIND = { minat: 'minat', pertanyaan: 'pertanyaan', keluhan: 'keluhan', pujian: 'pujian', spam: 'spam', lain: 'lain' };
const chip = (t, tone = '') => h('span', { class: `tv-chip ${tone}` }, t);

/** Ringkasan engagement: jumlah komentar per video (dari kolektor) + performa postingan terbaru (dari analitik). */
function overview(d) {
  const vids = d.videos ?? [];
  const rows = vids.map((v) => h('li', {}, `${v.content ?? 'di luar sistem'} · ${String(v.title ?? v.key ?? "(tanpa judul)").slice(0, 70)} — ${v.total ?? v.count ?? 0} komentar`
    + (v.byKind ? ' (' + Object.entries(v.byKind).filter(([, n]) => n).map(([k, n]) => `${KIND[k] ?? k} ${n}`).join(', ') + ')' : '')));
  const posts = (d.posts ?? []).map((p) => h('li', {}, `${p.title} — ${p.views ?? '-'} views · ${p.likes ?? '-'} suka · ${p.comments ?? '-'} komentar`));
  return h('div', { class: 'tv-grid' },
    h('div', { class: 'tv-card' }, h('h4', {}, 'Komentar per video'), rows.length ? h('ul', {}, rows) : h('p', { class: 'sub' }, 'Belum ada komentar terkumpul.'),
      d.videosAt ? h('p', { class: 'sub' }, `Dikumpulkan ${new Date(d.videosAt).toLocaleString('id-ID')}`) : null),
    h('div', { class: 'tv-card' }, h('h4', {}, 'Performa postingan terbaru'), posts.length ? h('ul', {}, posts) : h('p', { class: 'sub' }, 'Belum ada data analitik.')));
}

function item(it, ctx) {
  const [label, tone] = STATE[it.state] ?? [it.state, ''];
  const max = PLATFORM_MAX[it.platform] ?? 2200;
  const msg = h('div', { class: 'owner-msg', role: 'status' });
  const send = async (action, text) => {
    msg.textContent = ''; msg.className = 'owner-msg';
    const r = await post('/api/owner/reply-decide', { commentId: it.commentId, action, text, pin: ctx.pin.value });
    if (!r.ok) { msg.textContent = r.data?.error ?? 'Gagal'; msg.className = 'owner-msg bad'; return; }
    ctx.pin.value = ''; ctx.reload();
  };
  const head = h('div', {}, chip(label, tone), ' ', chip(it.platform), ' ', chip(KIND[it.kind] ?? it.kind), it.follow ? [' ', chip('ajak follow', 'run')] : null, it.tone ? [' ', chip(it.tone)] : null);
  const ctxLine = h('p', { class: 'sub' }, `${it.content ?? 'video di luar sistem'}${it.videoTitle ? ' · ' + it.videoTitle : ''}`);
  const body = [
    head, ctxLine,
    h('p', {}, h('b', {}, it.nickname + ': '), it.comment),
    h('p', {}, h('b', {}, it.finalText ? (it.edited ? 'Balasan kamu: ' : 'Balasan disetujui: ') : 'Draf balasan: '), it.finalText ?? it.draft),
  ];
  if (it.error) body.push(h('p', { class: 'sub' }, 'Alasan gagal: ' + it.error));
  if (it.sentAt && it.state === 'terkirim') body.push(h('p', { class: 'sub' }, 'Terkirim ' + new Date(it.sentAt).toLocaleString('id-ID')));
  if (it.state === 'menunggu' || it.state === 'gagal-kirim' || it.state === 'siap-kirim') {
    const form = h('div', { class: 'owner-form' });
    const showEdit = () => {
      const ta = h('textarea', { rows: '3', class: 'owner-note', placeholder: 'Tulis balasan versimu; langsung dikirim apa adanya', 'aria-label': 'Balasan sendiri' });
      ta.value = it.finalText ?? it.draft ?? '';
      const count = h('span', { class: 'sub' });
      const upd = () => { const n = ta.value.replace(/\s+/g, ' ').trim().length; count.textContent = `${n}/${max}`; count.style.color = n > max ? '#ef4444' : ''; };
      ta.addEventListener('input', upd); upd();
      form.replaceChildren(h('label', { class: 'sub' }, 'Balasan versi kamu (tanpa putaran model, langsung dikirim)'), ta, count,
        h('div', { class: 'owner-actions' }, h('button', { type: 'button', class: 'owner-approve', onclick: () => send('edit', ta.value) }, 'Kirim versi saya'),
          h('button', { type: 'button', class: 'ghost sm', onclick: () => form.replaceChildren() }, 'Batal')));
      ta.focus();
    };
    const btns = [];
    if (it.state !== 'siap-kirim') btns.push(h('button', { type: 'button', class: 'owner-approve', onclick: () => send('approve', it.draft) }, '✔ Setujui'));
    btns.push(h('button', { type: 'button', class: 'owner-reject', onclick: showEdit }, '✖ Tolak & tulis sendiri'));
    if (it.state === 'menunggu') btns.push(h('button', { type: 'button', class: 'ghost sm', onclick: () => send('skip') }, 'Lewati'));
    body.push(h('div', { class: 'owner-actions' }, btns), form, msg);
  }
  return h('div', { class: 'tv-card' }, body);
}

/** @returns {Node} isi tab. d = respons /api/inspect/replies, reload = muat ulang data. */
export function repliesTab(d, reload, ownerInfo) {
  const pin = h('input', { type: 'password', autocomplete: 'off', placeholder: 'PIN owner', class: 'owner-pin', 'aria-label': 'PIN owner' });
  const q = d.queue ?? [];
  const actionable = q.filter((x) => ['menunggu', 'gagal-kirim', 'siap-kirim'].includes(x.state));
  const rest = q.filter((x) => !actionable.includes(x));
  const canAct = ownerInfo?.enabled && ownerInfo?.pinSet;
  return h('div', {},
    h('p', { class: 'lead' }, 'Draf balasan komentar dibuat Haiku dan TIDAK terkirim sebelum kamu putuskan. Setujui = kirim draf. Tolak = tulis balasanmu sendiri, lalu langsung dikirim (tidak ada putaran draf ulang).'),
    overview(d),
    h('h4', {}, `Menunggu kamu (${actionable.length})`),
    !canAct && actionable.length ? h('p', { class: 'sub' }, ownerInfo?.enabled ? 'Atur PIN owner dulu (di panel keputusan konten).' : 'Tombol keputusan belum aktif: jalankan Office View dengan --enable-owner.') : null,
    canAct && actionable.length ? h('div', { class: 'owner-actions' }, pin) : null,
    actionable.length ? actionable.map((it) => item(it, { pin, reload })) : h('p', { class: 'sub' }, 'Tidak ada komentar yang menunggu.'),
    rest.length ? [h('h4', {}, `Riwayat (${rest.length})`), rest.slice(0, 15).map((it) => item(it, { pin, reload }))] : null);
}
