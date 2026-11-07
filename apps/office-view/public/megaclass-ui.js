// megaclass-ui.js — tab "Mega Class" di TV: rencana konten per minggu (funnel), buku lead, dan catat lead satu klik (PIN).
// Teks server dirender lewat textContent. PIN hanya dikirim ke /api/owner/lead dan tidak disimpan.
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
const chip = (t, tone = '') => h('span', { class: `tv-chip ${tone}` }, t);
const card = (...k) => h('div', { class: 'tv-card' }, ...k);

function planBlock(d) {
  const items = d.plan?.items ?? [];
  if (!items.length) return card(h('h4', {}, 'Rencana konten'), h('p', { class: 'sub' }, 'Belum ada rencana. Manager menyusunnya; kode menolak rencana yang melanggar aturan (komposisi funnel, minimal 1 BOFU per minggu, maksimal 4 per minggu, satu variabel per eksperimen).'));
  const weeks = [...new Set(items.map((i) => i.week))].sort();
  return weeks.map((w) => {
    const rows = items.filter((i) => i.week === w);
    const s = d.plan.summary?.[w] ?? {};
    return card(h('h4', {}, `${w} · ${rows.length} konten (TOFU ${s.tofu ?? 0}, MOFU ${s.mofu ?? 0}, BOFU ${s.bofu ?? 0})`),
      h('ul', {}, rows.map((i) => h('li', {}, chip(i.id), ' ', chip(...(FUNNEL[i.funnel] ?? [i.funnel])), ' ', `${i.segment} · ${i.angle} · ${i.format} · ${i.style} · CTA ${i.cta}`,
        i.experiment ? chip(`uji ${i.experiment.variable}`, 'warn') : null, h('div', { class: 'sub' }, i.hypothesis)))));
  });
}

function leadBlock(d, reload, ownerInfo) {
  const sum = d.leads?.summary ?? { total: 0, qualified: 0, byContent: {}, bySegment: {} };
  const canAct = ownerInfo?.enabled && ownerInfo?.pinSet;
  const codes = (d.plan?.items ?? []).map((i) => i.id);
  const platform = h('select', { 'aria-label': 'Platform' }, ['instagram', 'tiktok', 'web', 'other'].map((p) => h('option', { value: p }, p)));
  const content = h('select', { 'aria-label': 'Kode konten' }, h('option', { value: '' }, '(tanpa kode)'), codes.map((c) => h('option', { value: c }, c)));
  const outcome = h('select', { 'aria-label': 'Hasil' }, OUTCOMES.map((o) => h('option', { value: o }, o)));
  const note = h('input', { type: 'text', maxlength: '300', placeholder: 'Catatan (mis. minta contoh company profile)', 'aria-label': 'Catatan' });
  const pin = h('input', { type: 'password', autocomplete: 'off', placeholder: 'PIN owner', class: 'owner-pin', 'aria-label': 'PIN owner' });
  const msg = h('p', { class: 'sub', role: 'status' });
  const save = h('button', { type: 'button', onclick: async () => {
    msg.textContent = 'Menyimpan…';
    try {
      const r = await fetch('/api/owner/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ platform: platform.value, content: content.value || null, outcome: outcome.value, note: note.value, pin: pin.value }) });
      const j = await r.json().catch(() => ({}));
      msg.textContent = r.ok ? `Tercatat (${j.id}).` : (j.error ?? 'Gagal mencatat.');
      if (r.ok) { pin.value = ''; note.value = ''; reload(); }
    } catch { msg.textContent = 'Koneksi gagal.'; }
  } }, 'Catat lead');
  return card(h('h4', {}, `Lead · ${sum.total} tercatat, ${sum.qualified} berkualitas`),
    Object.keys(sum.byContent).length ? h('p', { class: 'sub' }, 'Per konten: ' + Object.entries(sum.byContent).map(([k, v]) => `${k} ${v}`).join(', ')) : h('p', { class: 'sub' }, 'Belum ada lead. Catat tiap chat WhatsApp masuk; kode [MC-n] ada di pesan pertama.'),
    canAct ? h('div', { class: 'owner-actions' }, platform, content, outcome, note, pin, save)
      : h('p', { class: 'sub' }, ownerInfo?.enabled ? 'Atur PIN owner dulu (di panel keputusan konten).' : 'Pencatatan belum aktif: jalankan Office View dengan --enable-owner.'),
    msg,
    (d.leads?.recent ?? []).length ? h('ul', {}, d.leads.recent.map((l) => h('li', {}, `${(l.at ?? '').slice(0, 10)} · ${l.platform} · ${l.content ?? 'tanpa kode'} · ${l.outcome}${l.note ? ' · ' + l.note : ''}`))) : null);
}

export function megaclassTab(d, reload, ownerInfo) {
  return h('div', {}, h('p', { class: 'sub' }, 'Mega Class Digital · konten terencana (ADR-0007). Posting tiap 2 hari = maksimal 4 per minggu. Agent tidak membaca atau membalas WhatsApp; lead dicatat owner.'),
    planBlock(d), leadBlock(d, reload, ownerInfo));
}
