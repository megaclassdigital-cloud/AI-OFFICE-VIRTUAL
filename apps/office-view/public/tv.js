import { ownerDecisionPanel } from "./owner-ui.js";
import { repliesTab } from "./reply-ui.js";
import { megaclassTab } from "./megaclass-ui.js";
import { MEGA_TABS, contentGrid, contentShow, stageBar, liveView as megaLive, VIEWS as MEGA_VIEWS } from "./megaclass-agents.js";
// tv.js — "TV" dashboard opened by clicking the Papan Tayang. One tab per division, each showing its OUTPUT in plain language
// (not logs), plus the slide viewer. Data comes from /api/inspect/production (built by code from the artifacts; no LLM).
// All agent/Paperclip text is rendered with textContent only.
const $ = (id) => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
// replaceChildren(null) menulis teks "null" di DOM: saring nilai kosong dan ratakan array.
function setKids(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false)); }
const jget = (u) => fetch(u, { cache: 'no-store' }).then((r) => r.json());
const img = (p) => `/api/inspect/image?path=${encodeURIComponent(p)}`;
const dlUrl = (p) => `${img(p)}&download=1`;
// Gambar KECIL (kartu, thumbnail, mini): PNG penuh 1080x1350 memakan ±5,8 MB memori grafis per gambar saat didekode; belasan sekaligus di GPU terintegrasi yang berbagi RAM
// membuat driver grafik kehabisan memori (layar patah-patah lalu driver di-reset). Di sini PNG didekode SATU per satu langsung ke ±360 px (createImageBitmap resize), disimpan
// sebagai JPEG kecil, dan hanya yang terlihat di layar yang dimuat. Tampilan utama slide tetap PNG penuh. Semua dilepas saat TV ditutup.
const thumbUrls = []; const thumbCache = new Map(); let thumbChain = Promise.resolve();
function thumbFor(p) {
  if (thumbCache.has(p)) return thumbCache.get(p);
  const job = (thumbChain = thumbChain.then(async () => {
    try {
      const r = await fetch(img(p)); if (!r.ok) throw new Error('http');
      const bmp = await createImageBitmap(await r.blob(), { resizeWidth: 360, resizeQuality: 'medium' });
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0); bmp.close();
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82)); c.width = c.height = 0;
      const u = URL.createObjectURL(blob); thumbUrls.push(u); return u;
    } catch { return img(p); } // cadangan: gambar penuh
  }));
  thumbCache.set(p, job); return job;
}
const thumbIO = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { thumbIO.unobserve(e.target); thumbFor(e.target.dataset.p).then((u) => { e.target.src = u; }); } }, { rootMargin: '240px' }) : null;
/** <img> kecil yang dimuat hanya saat terlihat. */
function thumbImg(p, attrs = {}) {
  const el = h('img', { ...attrs, 'data-p': p, decoding: 'async' });
  const load = () => { if (el.getAttribute('src')) return; thumbIO?.unobserve(el); thumbFor(p).then((u) => { if (!el.getAttribute('src')) el.src = u; }); };
  if (thumbIO) thumbIO.observe(el); else load();
  // Cadangan bila pengamat tidak berjalan (jendela latar belakang/tidak dirender): muat bila elemen memang berada di sekitar layar.
  setTimeout(() => { if (el.isConnected && !el.getAttribute('src')) { const r = el.getBoundingClientRect(); if (r.bottom > -240 && r.top < innerHeight + 240) load(); } }, 900);
  return el;
}
function freeThumbs() { for (const u of thumbUrls.splice(0)) URL.revokeObjectURL(u); thumbCache.clear(); thumbChain = Promise.resolve(); }
// Unduh SATU gambar per slide (bukan gabungan): tiap berkas diunduh terpisah dengan jeda singkat agar browser tidak memblokir.
async function downloadAll(slides) { for (const s of slides) { const a = document.createElement('a'); a.href = dlUrl(s.image); a.download = ''; document.body.append(a); a.click(); a.remove(); await new Promise((r) => setTimeout(r, 450)); } }
const TABS = [['all', '📚 Semua Konten'], ['show', '🎞️ Tayangan'], ['manager', '🧭 Manager'], ['researcher', '🔎 Researcher'], ['verifier', '🛡️ Verifier'], ['copywriter', '✍️ Copywriter'], ['designer', '🎨 Designer'], ['qa', '✅ QA'], ['publikasi', '📣 Publikasi'], ['komentar', '💬 Komentar'], ['megaclass', '🏢 Mega Class'], ['otonom', '🤖 Otonom'], ['token', '🔢 Token']];
const MARKETING_TABS = TABS;

// Tab yang memakai dokumen produksi (besar); 'Semua Konten', Publikasi, dan Otonom hanya butuh papan/status ringan.
const NEEDS_PROD = (tab) => !['all', 'publikasi', 'otonom', 'token', 'komentar', 'megaclass'].includes(tab);
const st = { mode: 'edu', megaId: null, prod: null, rev: '', tab: 'all', data: null, slide: 0, sig: '', board: [], marketing: null, marketingAt: 0 };
const sel = h('select', { id: 'tvProd', 'aria-label': 'Pilih produksi', onchange: () => { st.prod = sel.value; st.rev = ''; st.slide = 0; load(true); } });
const revSel = h('select', { id: 'tvRev', 'aria-label': 'Pilih versi', hidden: true, onchange: () => { st.rev = revSel.value; st.slide = 0; load(true); } });
const chip = h('span', { class: 'tv-chip' });
const main = h('main', { id: 'tvMain' });
const stages = h('footer', { id: 'tvStages' });
const retryBar = h('div', { class: 'tv-retry', hidden: true, role: 'status' });
const tabs = h('nav', { class: 'tv-tabs', role: 'tablist' });
function setTabList(list) { setKids(tabs, list.map(([k, l]) => h('button', { type: 'button', role: 'tab', 'data-tab': k, onclick: () => { st.tab = k; render(); if (st.mode === 'marketing') loadMarketing(true); else if (st.mode === 'mega') { if (k === 'token') loadUsage(); else loadMegaContent(); } else if (k === 'token') loadUsage(); else if (NEEDS_PROD(k)) load(false); } }, l))); }
setTabList(TABS);
let titleEl;
const overlay = h('div', { id: 'tv', hidden: true, role: 'dialog', 'aria-label': 'Dashboard Papan Tayang' },
  h('div', { class: 'tv-bezel' },
    h('header', {}, titleEl = h('div', { class: 'tv-title' }, '📺 PAPAN TAYANG'), sel, revSel, chip, h('button', { type: 'button', class: 'tv-x', title: 'Tutup (Esc)', onclick: () => close() }, '✕')),
    tabs, retryBar, main, stages));
document.body.append(overlay);
const tvBtn = h('button', { type: 'button', id: 'bTV', title: 'Buka dashboard Papan Tayang', onclick: () => open() }, '📺 TV');
document.querySelector('#bar .ctl')?.prepend(tvBtn);

let focusRoom = 'all';
addEventListener('office:focus', (e) => { focusRoom = e.detail?.room ?? 'all'; });
function open(room) {
  const roomId = room ?? focusRoom;
  const nextMode = roomId === 'mega' ? 'mega' : roomId === 'marketing' ? 'marketing' : 'edu';
  const mega = nextMode === 'mega';
  if (nextMode !== st.mode) { st.mode = nextMode; st.tab = 'all'; st.data = null; st.usage = null; st.usageAt = 0; st.marketing = null; st.marketingAt = 0; st.offline = false; setTabList(mega ? MEGA_TABS : nextMode === 'marketing' ? MARKETING_TABS : TABS); sel.replaceChildren(); st.prod = null; st.sig = ''; }
  sel.hidden = nextMode === 'marketing'; revSel.hidden = true; chip.textContent = ''; titleEl.textContent = mega ? '📺 PAPAN TAYANG · MEGA CLASS' : '📺 PAPAN TAYANG';
  if (nextMode === 'marketing') titleEl.textContent = '📺 PAPAN TAYANG · MARKETING';
  overlay.hidden = false; retryBar.hidden = true; load(true); if (nextMode === 'edu') loadBlocked();
}
function close() { overlay.hidden = true; main.replaceChildren(); stages.replaceChildren(); st.sig = ''; st.bsig = ''; freeThumbs(); } // melepas gambar terdekode dari memori
addEventListener('office:select', (e) => { if (e.detail?.type === 'board') open(e.detail.room ?? 'edu'); });
addEventListener('keydown', (e) => {
  if (overlay.hidden) return;
  if (e.key === 'Escape') close();
  else if (st.tab === 'show' && e.key === 'ArrowRight') go(1); else if (st.tab === 'show' && e.key === 'ArrowLeft') go(-1);
});
overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
setInterval(() => { if (!overlay.hidden && !document.hidden && st.mode !== 'mega') load(false); }, 15000);

async function load(force) {
  if (st.mode === 'marketing') { await loadMarketing(force); return; }
  if (st.mode === 'mega') { await loadMega(force); return; }
  let board = { items: [] };
  // Server tidak terjangkau/lambat: pakai daftar terakhir yang baik (memori halaman, lalu penyimpanan browser) supaya riwayat tidak hilang dari TV.
  try { board = await jget('/api/inspect/board'); st.offline = false; try { if (board.items?.length) localStorage.setItem('aao.board', JSON.stringify({ at: Date.now(), items: board.items })); } catch { /* penyimpanan browser tidak tersedia */ } }
  catch {
    st.offline = true;
    if (st.board?.length) board = { items: st.board };
    else { try { const c = JSON.parse(localStorage.getItem('aao.board') ?? 'null'); if (c?.items?.length) board = { items: c.items, cachedAt: new Date(c.at).toISOString() }; } catch { /* abaikan */ } }
  }
  st.stale = Boolean(board.stale) || st.offline;
  st.board = board.items ?? [];
  if (force || !sel.options.length) {
    setKids(sel, ...board.items.map((i) => h('option', { value: i.prod }, `${i.label ?? i.prod} · ${tgl(i.createdAt).split(',')[0]} · ${i.title}`.slice(0, 80))));
    if (!st.prod || !board.items.some((i) => i.prod === st.prod)) st.prod = board.items[0]?.prod ?? null;
    sel.value = st.prod ?? '';
  }
  const bsig = JSON.stringify(board.items);
  const boardChanged = bsig !== st.bsig; st.bsig = bsig;
  if (!st.prod) { st.data = null; render(); return; }
  if (!NEEDS_PROD(st.tab) && !force) { if (boardChanged) render(); return; } // tanpa mengambil/membandingkan dokumen produksi yang besar
  let d; try { d = await jget(`/api/inspect/production?prod=${encodeURIComponent(st.prod)}${st.rev !== '' ? `&rev=${encodeURIComponent(st.rev)}` : ''}`); } catch { d = null; }
  const sig = JSON.stringify(d);
  if (sig === st.sig && !force) return;
  st.sig = sig; st.data = d && !d.error ? d : null;
  // pemilih versi (asli / revisi N) hanya tampil bila konten punya revisi; default = versi terbaru
  const vs = st.data?.versions ?? [];
  revSel.hidden = vs.length < 2;
  if (vs.length >= 2) { setKids(revSel, ...vs.map((v) => h('option', { value: String(v.rev) }, v.label))); revSel.value = String(st.data.revision); }
  render();
}
async function loadMarketing(force = false) {
  if (st.tab === 'token') { await loadUsage(); renderMarketing(); return; }
  if (!force && st.marketingAt && Date.now() - st.marketingAt < 8000) { renderMarketing(); return; }
  st.marketingAt = Date.now();
  try { st.marketing = await jget('/api/inspect/division-summary?division=marketing'); }
  catch { st.marketing = { error: true }; }
  renderMarketing();
}

const tgl = (iso) => { const t = typeof iso === 'number' ? iso : Date.parse(iso ?? ''); return Number.isFinite(t) ? new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace('.', ':') : 'tanggal tidak diketahui'; };
const hhmm = (ms) => new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
const card = (...k) => h('div', { class: 'tv-card' }, ...k);
const empty = (t = 'Belum ada hasil dari divisi ini untuk produksi ini.') => h('p', { class: 'tv-empty' }, t);
const lead = (t) => h('p', { class: 'tv-lead' }, t);
const go = (d) => { const n = st.data?.slides?.length ?? 0; if (!n) return; st.slide = (st.slide + d + n) % n; render(); };

// LIVE: titik berdenyut lewat CSS; daftar platform dari posted.json (ditulis Admin Publikasi), bukan dikarang.
const statusText = (s) => (s?.key === 'live' ? `● LIVE · ${(s.platforms ?? []).join(' + ')}` : s?.key === 'tidak_pasti' ? `⚠ POSTING TIDAK PASTI · ${(s.unsure ?? []).join(' + ')}` : (s?.label ?? ''));
function render() {
  if (st.mode === 'marketing') { chip.textContent = ''; stages.replaceChildren(); renderMarketing(); return; }
  if (st.mode === 'mega') { renderMega(); return; }
  for (const b of tabs.children) b.classList.toggle('on', b.dataset.tab === st.tab);
  const d = st.data;
  chip.textContent = statusText(d?.status); chip.className = `tv-chip ${d?.status?.tone ?? ''}`;
  setKids(stages, ...(d?.stages ?? []).map((s) => h('div', { class: `stg ${s.state}`, title: s.label }, h('span', { class: 'dot' }), h('b', {}, s.agent), h('small', {}, s.state === 'done' && s.doneAt ? `selesai ${hhmm(s.doneAt)}` : s.state === 'running' ? 'sedang bekerja' : s.state === 'hold' ? 'menunggu gambar asli' : s.state === 'blocked' ? 'perlu keputusan' : s.label))));
  if (st.tab === 'all') { setKids(main, allContents()); return; }
  if (st.tab === 'publikasi') { setKids(main, publikasi()); loadPub(); return; }
  if (st.tab === 'otonom') { setKids(main, otonom()); loadAuto(); return; }
  if (st.tab === 'komentar') { setKids(main, komentar()); loadReplies(); return; }
  if (st.tab === 'megaclass') { setKids(main, megaclass()); loadMega(); return; }
  if (st.tab === 'token') { setKids(main, tokenTab()); loadUsage(); return; }
  if (!d) { setKids(main, empty(st.prod ? 'Memuat…' : 'Belum ada produksi yang bisa ditayangkan.')); return; }
  const view = { show, manager, researcher, verifier, copywriter, designer, qa }[st.tab];
  // replaceChildren(null) menulis teks "null": susun daftar anak tanpa nilai kosong.
  setKids(main, ...[d.paperclipOk === false ? h('div', { class: 'tv-warn' }, '⚠ Paperclip tidak terhubung: status produksi mungkin belum akurat. Hasil kerja di bawah dibaca langsung dari berkas.') : null, holdBanner(d), d.status?.key === 'terblokir' ? h('div', { class: 'tv-warn' }, h('b', {}, '⛔ Produksi ini butuh keputusan owner dan tidak berjalan.'), ' ', d.blockReason ?? 'alasan tidak tercatat', '. Butuh keputusan: lanjutkan (retry/rute revisi) atau tutup.') : null, d.slidesFrom ? h('div', { class: 'tv-warn' }, `ℹ Versi ini belum dirender. Slide yang tampil adalah milik ${d.slidesFrom}, bukan hasil terbaru.`) : null, view(d)].filter(Boolean));
}

// Produksi ditahan menunggu gambar asli: tampilkan apa yang kurang dan cara melanjutkannya (bukan sekadar "sedang bekerja").
function holdBanner(d) {
  if (!d?.hold?.missing?.length) return null;
  return h('div', { class: 'tv-warn' }, h('b', {}, `⏸ Ditahan: ${d.hold.missing.length} gambar asli belum terambil.`), ' ',
    d.hold.missing.map((m) => m.file).join(', '), '. Desain sudah selesai; produksi lanjut sendiri setelah gambarnya ada. Pencarian gambar dicoba ulang otomatis dan Chrome pencarian dibuka; atau taruh gambar di workspace/inbox/assets/', d.runKey ?? d.prod, '/.');
}

// Tab Publikasi: Admin Publikasi (kode, tanpa AI). Status dibaca dari /api/inspect/autopost; hitung mundur jeda dihitung di sini dari nextAllowedAt.
const sisa = (ms) => { if (ms <= 0) return 'siap'; const m = Math.ceil(ms / 60000); const j = Math.floor(m / 60); const mm = m % 60; return j ? `${j} jam${mm ? ` ${mm} menit` : ''}` : `${mm} menit`; };
const STATUS_LABEL = { diposting: '✔ diposting', sedang_diposting: '⏳ sedang diposting', tidak_pasti: '⚠ tidak pasti (periksa akun)', gagal: '✖ gagal sebelum terkirim', dry_run_ok: '🧪 dry-run lolos', dry_run_gagal: '🧪 dry-run gagal' };
async function loadPub() {
  if (st.pubAt && Date.now() - st.pubAt < 4000) return;
  st.pubAt = Date.now();
  try { st.pub = await jget('/api/inspect/autopost'); } catch { st.pub = { error: true }; }
  if (st.tab === 'publikasi' && !overlay.hidden) setKids(main, publikasi());
}
function publikasi() {
  const d = st.pub; if (!d) return empty('Memuat…');
  if (d.error) return empty('Tidak bisa memuat status Admin Publikasi.');
  const s = d.status;
  if (!s) return empty('Admin Publikasi belum menulis status. Pastikan komponennya berjalan.');
  const now = Date.now();
  const chip = (t, tone) => h('span', { class: `tv-chip ${tone}` }, t);
  const platformCard = ([name, p]) => {
    const remain = p.nextAllowedAt ? Math.max(0, Date.parse(p.nextAllowedAt) - now) : 0;
    return card(h('h4', {}, name === 'instagram' ? '📷 Instagram' : name === 'tiktok' ? '🎵 TikTok' : name), chip(p.live ? 'LIVE' : 'DRY-RUN', p.live ? 'ok' : 'warn'),
      h('p', {}, p.lastPostAt ? `Posting terakhir: ${tgl(p.lastPostAt)}` : 'Belum pernah memposting.'),
      h('p', {}, h('b', {}, 'Boleh posting lagi: '), remain > 0 ? `dalam ${sisa(remain)} (jeda ${s.cooldownHours} jam dari posting terakhir)` : 'siap'),
      h('p', { class: 'sub' }, `Total diposting: ${p.postedTotal}`));
  };
  const rows = (d.recent ?? []).map((e) => h('li', {}, `${tgl(e.at)} · ${e.content} → ${e.platform}${e.mode === 'dry-run' ? ' (dry-run)' : ''}: ${STATUS_LABEL[e.status] ?? e.status}${e.error ? ` · ${e.error}` : ''}`));
  return h('div', {},
    lead(`Admin Publikasi (kode, tanpa AI): memposting konten yang sudah kamu approve, dengan jeda ${s.cooldownHours} jam dari posting terakhir.`),
    h('div', { class: 'tv-warn', hidden: !s.paused }, '⏸ DIJEDA: tidak ada yang diposting sampai dilanjutkan.'),
    h('div', { class: 'tv-grid' }, Object.entries(s.platforms ?? {}).map(platformCard)),
    card(h('h4', {}, 'Antrean'), h('p', {}, `${s.approvedWaiting} konten approved menunggu giliran.`),
      s.since ? h('p', { class: 'sub' }, `Hanya approval setelah ${tgl(s.since)} yang diposting otomatis; ${s.ignoredOld} konten lama yang sudah approved diabaikan.`) : h('p', { class: 'sub' }, 'Posting otomatis belum dinyalakan (autopostSince kosong).'),
      ...(s.blocked ?? []).slice(0, 3).map((b) => h('p', { class: 'sub' }, `Ditahan ${b.content}/${b.platform}: ${b.reasons.join('; ')}`))),
    card(h('h4', {}, 'Riwayat terakhir'), rows.length ? h('ul', {}, rows) : h('p', { class: 'sub' }, 'Belum ada catatan.')));
}
setInterval(() => { if (!overlay.hidden && st.tab === 'publikasi') { st.pubAt = 0; loadPub(); } }, 15000);

// Tab Otonom: Manager mengambil inisiatif membuat brief saat kantor menganggur (status dari kode, bukan LLM). Baca-saja; pengaturan lewat settings.json.
async function loadAuto() {
  if (st.autoAt && Date.now() - st.autoAt < 4000) return;
  st.autoAt = Date.now();
  try { st.auto = await jget('/api/inspect/autonomy'); } catch { st.auto = { error: true }; }
  if (st.tab === 'otonom' && !overlay.hidden) setKids(main, otonom());
}
const AUTO_LABEL = { aktif: 'Bertindak', 'brief-dibuat': 'Brief dibuat', 'menunggu-analitik': 'Membaca analitik akun', sibuk: 'Produksi berjalan', 'antrean-owner': 'Menunggu approval owner', 'antrean-penuh': 'Antrean penuh (brief ditahan)', 'batas-harian': 'Batas harian tercapai', jeda: 'Jeda antar brief', 'jam-tenang': 'Jam tenang', pemutus: 'Berhenti sementara (gagal berturut-turut)', dijeda: 'Dijeda owner', offline: 'Offline', nonaktif: 'Dimatikan' };
function otonom() {
  const d = st.auto; if (!d) return empty('Memuat…');
  if (d.error) return empty('Tidak bisa memuat status kantor otonom.');
  const s = d.status;
  if (!s) return empty('Kantor otonom belum menulis status. Pastikan orkestrator berjalan.');
  const chip = (t, tone) => h('span', { class: `tv-chip ${tone}` }, t);
  const tone = s.code === 'brief-dibuat' || s.code === 'sibuk' ? 'ok' : ['pemutus', 'offline'].includes(s.code) ? 'bad' : 'warn';
  const a = d.insights?.analysis;
  return h('div', {},
    lead('Saat semua pekerjaan selesai dan antrean approval tipis, Manager menulis brief baru sendiri: riset tren + profil audiens dari performa akun. Owner tetap memutuskan approval akhir.'),
    h('div', { class: 'tv-grid' },
      card(h('h4', {}, 'Status sekarang'), chip(s.enabled ? (AUTO_LABEL[s.code] ?? s.code) : 'DIMATIKAN', s.enabled ? tone : 'bad'), h('p', {}, s.reason ?? ''),
        s.retryAtMs ? h('p', { class: 'sub' }, `Dicek lagi setelah ${tgl(s.retryAtMs)}`) : null,
        h('p', { class: 'sub' }, `Brief otomatis 24 jam terakhir: ${s.briefsToday} · menunggu approval owner: ${s.awaitingOwner} · disetujui, menunggu diposting: ${s.postingWaiting ?? 0} · batas antrean: ${s.maxQueued ?? '-'}`)),
      card(h('h4', {}, 'Pagar'), h('p', {}, `Maks ${s.settings?.maxPerDay} brief/hari · jeda ${s.settings?.minGapMinutes} menit · maks ${s.settings?.maxAwaitingOwner} menunggu approval`),
        h('p', { class: 'sub' }, `Jam tenang (WIB): ${(s.settings?.quietHours ?? []).join(', ') || '-'}. Ubah di workspace/agent/autonomy/settings.json (enabled: false untuk mematikan).`))),
    card(h('h4', {}, 'Profil audiens (dari performa akun)'),
      a?.n ? h('div', {}, h('ul', {}, a.notes.map((n) => h('li', {}, n))), a.best?.length ? h('p', { class: 'sub' }, 'Terbaik: ' + a.best.map((b) => `"${b.title}" (${b.views} views)`).join(' · ')) : null, h('p', { class: 'sub' }, `Sumber: ${d.insights.source} · dibaca ${tgl(d.insights.at)}`))
        : h('p', { class: 'sub' }, 'Belum ada data analitik. Dibaca otomatis sebelum brief pertama.')),
    card(h('h4', {}, 'Brief otomatis terakhir'), (d.recent ?? []).length ? h('ul', {}, d.recent.map((e) => h('li', {}, `${tgl(e.atMs)} · ${e.file}${e.withInsights ? '' : ' (tanpa profil audiens)'}`))) : h('p', { class: 'sub' }, 'Belum ada.')));
}
setInterval(() => { if (!overlay.hidden && st.tab === 'otonom') { st.autoAt = 0; loadAuto(); } }, 15000);

// Tab Komentar: data engagement + draf balasan yang menunggu keputusan owner (lihat reply-ui.js). Tidak menyegarkan otomatis saat owner sedang mengetik.
async function loadReplies(force) {
  if (!force && st.repAt && Date.now() - st.repAt < 4000) return;
  if (!force && main.querySelector('textarea, input:focus')) return;
  st.repAt = Date.now();
  try { st.rep = await jget('/api/inspect/replies'); st.repOwner = await jget('/api/owner/info').catch(() => null); } catch { st.rep = { error: true }; }
  if (st.tab === 'komentar' && !overlay.hidden) setKids(main, komentar());
}
function komentar() {
  if (!st.rep) return empty('Memuat…');
  if (st.rep.error) return empty('Tidak bisa memuat data komentar.');
  return repliesTab(st.rep, () => loadReplies(true), st.repOwner);
}
setInterval(() => { if (!overlay.hidden && st.tab === 'komentar') { st.repAt = 0; loadReplies(); } }, 20000);

// Tab Mega Class: rencana konten + buku lead (lihat megaclass-ui.js). Tidak menyegarkan otomatis saat owner sedang mengetik.
async function loadMega(force) {
  if (!force && st.megaAt && Date.now() - st.megaAt < 4000) return;
  if (!force && main.querySelector('input:focus, select:focus')) return;
  st.megaAt = Date.now();
  try { st.mega = await jget('/api/inspect/megaclass'); st.megaOwner = await jget('/api/owner/info').catch(() => null); } catch { st.mega = { error: true }; }
  if (st.mode === 'mega' && !overlay.hidden) { syncMegaSelect(); if (!['megaclass', 'all', 'live', 'token'].includes(st.tab)) await loadMegaContent(); renderMega(); }
  else if (st.tab === 'megaclass' && !overlay.hidden) setKids(main, megaclass());
}
function syncMegaSelect() {
  const items = st.mega?.plan?.items ?? []; const ids = items.map((i) => i.id).sort().reverse();
  if (sel.options.length !== ids.length) setKids(sel, ids.map((id) => h('option', { value: id }, `${id} · ${items.find((x) => x.id === id).angle}`.slice(0, 80))));
  if (!st.megaId || !ids.includes(st.megaId)) st.megaId = ids[0] ?? null; sel.value = st.megaId ?? '';
  sel.onchange = () => { st.megaId = sel.value; st.megaContent = null; loadMegaContent(); };
}
async function loadMegaContent() {
  if (!st.megaId) { st.megaContent = null; renderMega(); return; }
  try { const c = await jget(`/api/inspect/megacontent?id=${encodeURIComponent(st.megaId)}`); st.megaContent = c.error ? null : c; } catch { st.megaContent = null; }
  renderMega();
}
function renderMega() {
  if (st.tab === 'token') { setKids(main, tokenTab()); loadUsage(); return; }
  for (const b of tabs.children) b.classList.toggle('on', b.dataset.tab === st.tab);
  // Data konten tidak berubah: jangan bangun ulang (video yang sedang diputar, layar penuh, dan isian PIN tetap utuh).
  const perContent = st.tab === 'show' || Boolean(MEGA_VIEWS[st.tab]);
  const sig = perContent && st.megaContent ? JSON.stringify([st.tab, st.megaId, st.slide, st.megaContent, st.megaOwner, (st.mega?.queue ?? []).find((x) => x.id === st.megaId)]) : '';
  if (sig && sig === st.megaSig && main.firstElementChild === st.megaNode) return;
  st.megaSig = sig;
  queueMicrotask(() => { st.megaNode = main.firstElementChild; });
  chip.textContent = ''; chip.className = 'tv-chip'; setKids(stages, st.tab === 'show' ? stageBar(st.megaContent) : []);
  const mctx = { thumbImg, owner: st.megaOwner, post: megaPost, reload: () => loadMega(true), slide: st.slide, setSlide: (n) => { st.slide = n; renderMega(); } };
  if (st.tab === 'show') {
    const c = st.megaContent; const q = (st.mega?.queue ?? []).find((x) => x.id === st.megaId);
    setKids(main, c ? contentShow(c, q, mctx) : empty(st.megaId ? 'Memuat…' : 'Pilih konten di 📚 Semua Konten.')); return;
  }
  if (st.tab === 'megaclass') { setKids(main, megaclass()); return; }
  if (st.tab === 'live') { setKids(main, megaLive(st.megaLive)); if (!st.megaLive) loadMegaLive(); return; }
  if (st.tab === 'all') { setKids(main, st.mega ? contentGrid(st.mega, (id) => { st.megaId = id; sel.value = id; st.slide = 0; st.megaContent = null; st.tab = 'show'; render(); loadMegaContent(); }, mctx) : empty('Memuat…')); return; }
  const view = MEGA_VIEWS[st.tab]; const c = st.megaContent;
  setKids(main, c && view ? view(c) : empty(st.megaId ? 'Memuat…' : 'Belum ada konten di rencana.'));
}
async function megaPost(url, body) { try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return { ok: r.ok, ...j }; } catch { return { ok: false, error: 'Koneksi gagal.' }; } }
function megaclass() {
  if (!st.mega) return empty('Memuat…');
  if (st.mega.error) return empty('Tidak bisa memuat data Mega Class.');
  return megaclassTab(st.mega, () => loadMega(true), st.megaOwner);
}
setInterval(() => { if (!overlay.hidden && st.mode === 'mega') { st.megaAt = 0; loadMega(); } }, 20000);
// Tab Live Mega: agen/job/kejadian diambil tiap 4 dtk selama TV Mega terbuka di tab Live.
async function loadMegaLive() { try { st.megaLive = await jget('/api/inspect/megalive'); } catch { st.megaLive = { error: 'Tidak bisa memuat status live (Paperclip mati?)' }; } if (!overlay.hidden && st.mode === 'mega' && st.tab === 'live') renderMega(); }
setInterval(() => { if (!overlay.hidden && st.mode === 'mega' && st.tab === 'live' && !document.hidden) loadMegaLive(); }, 4000);

function renderMarketing() {
  if (st.tab === 'token') { setKids(main, tokenTab()); if (!st.usage || st.usageDivision !== 'marketing') loadUsage(); return; }
  if (!st.marketing) { setKids(main, empty('Memuat status agent Marketing…')); return; }
  if (st.marketing.error) { setKids(main, empty('Tidak bisa memuat status agent Marketing dari company yang benar.')); return; }
  const all = st.marketing.agents ?? [];
  const rolePattern = {
    manager: /manager/i, researcher: /research|prospect|lead.?finder/i, verifier: /verif|qa|quality/i,
    copywriter: /copy|writer|content/i, designer: /design|creative/i,
    publikasi: /publish|outreach|email|whats.?app|sales/i,
  }[st.tab];
  const agents = st.tab === 'all' ? all : st.tab === 'show' ? all.filter((a) => a.working) : rolePattern ? all.filter((a) => rolePattern.test(`${a.name} ${a.role ?? ''} ${a.title ?? ''}`)) : [];
  if (!agents.length) {
    const msg = ['komentar', 'megaclass', 'otonom'].includes(st.tab)
      ? 'Tab ini khusus EdukasiAI dan tidak tersedia sebagai laporan Marketing.'
      : `Belum ada agent Marketing yang cocok untuk tab ${st.tab}.`;
    setKids(main, empty(msg)); return;
  }
  const stateLabel = (s) => ({ running: 'Sedang bekerja', queued: 'Antrean', idle: 'Siap', paused: 'Dijeda', disabled: 'Nonaktif', error: 'Perlu perhatian', succeeded: 'Berhasil', failed: 'Gagal', cancelled: 'Dibatalkan', timed_out: 'Waktu habis' }[s] ?? s ?? 'Status tidak tersedia');
  setKids(main, st.offline ? h('div', { class: 'tv-warn' }, '⚠ Hub tidak terjangkau; status agent yang ditampilkan mungkin belum terbaru.') : null,
    h('p', { class: 'sub' }, `${st.marketing.company} · ${agents.length} agent ditampilkan · pembaruan ${tgl(st.marketing.generatedAt)}`),
    h('div', { class: 'tv-grid' }, agents.map((a) => card(
      h('div', { class: 'row' }, h('span', { class: `pill ${a.working ? 'run' : a.status === 'paused' ? 'warn' : 'ok'}` }, stateLabel(a.working?.status ?? a.status)), h('b', {}, a.name)),
      h('p', { class: 'sub' }, [a.title, a.adapterType, a.model].filter(Boolean).join(' · ')),
      a.issue ? h('p', {}, h('b', {}, a.issue.identifier ?? 'Tugas'), ` · ${a.issue.title}`, h('span', { class: 'sub' }, ` (${a.issue.status})`)) : h('p', { class: 'sub' }, 'Tidak ada tugas aktif.'),
      a.latestRun ? h('p', { class: 'sub' }, `Run terakhir: ${stateLabel(a.latestRun.status)} · ${tgl(a.latestRun.startedAt)}${a.latestRun.error ? ` · ${String(a.latestRun.error).slice(0, 110)}` : ''}`) : h('p', { class: 'sub' }, 'Belum ada run tercatat.'),
    ))));
}

// Tab Token: pemakaian token SEMUA divisi sejak run pertama (dihitung kode dari data run Paperclip), plus temuan pemborosan berbasis bukti. Baca-saja.
async function loadUsage() {
  const division = st.mode === 'mega' ? 'mega' : st.mode === 'marketing' ? 'marketing' : 'edukasiai';
  if (st.usageAt && st.usageDivision === division && Date.now() - st.usageAt < 20000) return;
  st.usageAt = Date.now();
  st.usageDivision = division;
  try { st.usage = await jget(`/api/inspect/usage?period=${st.usePeriod ?? 'hari'}&range=${st.useRange ?? '30'}&division=${division}`); } catch { st.usage = { error: true }; }
  if (st.tab === 'token' && !overlay.hidden) setKids(main, tokenTab());
}
const nf = (n) => Math.round(n ?? 0).toLocaleString('id-ID');
const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' jt' : n >= 1e3 ? Math.round(n / 1e3) + ' rb' : String(Math.round(n ?? 0)));
function bars(rows, labelOf, valOf, max) { return h('div', { class: 'tv-bars' }, rows.map((r) => h('div', { class: 'tv-bar-row', style: 'display:flex;align-items:center;gap:8px;margin:3px 0' }, h('span', { style: 'width:110px;flex:none' }, labelOf(r)), h('span', { style: `height:10px;border-radius:5px;background:#6aa9ff;width:${Math.max(2, Math.round((valOf(r) / (max || 1)) * 100))}%;max-width:55%` }), h('span', { class: 'sub' }, short(valOf(r)))))); }
const PERIODS = [['hari', 'Per hari'], ['minggu', 'Per minggu'], ['bulan', 'Per bulan']];
const RANGES = [['hari-ini', 'Hari ini'], ['7', '7 hari'], ['30', '30 hari'], ['semua', 'Semua']];
const filterBtns = (list, key, cur) => h('span', { style: 'display:inline-flex;gap:4px;margin-right:12px' }, list.map(([k, l]) => h('button', { type: 'button', class: k === cur ? 'on' : '', style: 'cursor:pointer;border-radius:8px;padding:4px 10px;border:1px solid #334;background:' + (k === cur ? '#2563eb' : 'transparent') + ';color:#fff', onclick: () => { st[key] = k; st.usageAt = 0; loadUsage(); } }, l)));
function tokenTab() {
  const d = st.usage; if (!d) return empty('Memuat…');
  if (d.error) return empty('Tidak bisa menghitung pemakaian token. Pastikan Paperclip hidup.');
  if (!d.divisions?.length) return empty('Belum ada run yang tercatat.');
  const per = st.usePeriod ?? 'hari'; const rng = st.useRange ?? '30';
  return h('div', {}, h('div', { style: 'margin:0 0 10px' }, filterBtns(PERIODS, 'usePeriod', per), filterBtns(RANGES, 'useRange', rng)), lead('Token dihitung dari run PERTAMA yang pernah tercatat, bukan hanya sejak hari ini. "Terbuang" = token di run yang gagal. Run langganan tertentu bisa melaporkan 0 token (tidak terukur).'),
    ...d.divisions.map((v) => {
      const t = v.total; const maxA = Math.max(...v.byAgent.map((a) => a.total), 1); const days = (v.series ?? v.byDay).slice(-31); const maxD = Math.max(...days.map((x) => x.total), 1); const ir = v.inRange ?? t;
      return h('div', {},
        h('h3', {}, `${v.division} · ${nf(t.total)} token`),
        h('div', { class: 'tv-grid' },
          card(h('h4', {}, 'Total'), h('p', {}, `Masuk ${nf(t.input)} · keluar ${nf(t.output)}`), h('p', { class: 'sub' }, `Cache dibaca ${nf(t.cached)} · ${t.runs} run · ${v.first?.slice(0, 10)} s/d ${v.last?.slice(0, 10)}`), h('p', { class: 'sub' }, `Terbuang di run gagal: ${nf(t.wastedTokens)} (${Math.round((t.wastedTokens / (t.total || 1)) * 100)}%)`)),
          card(h('h4', {}, 'Per agent'), bars(v.byAgent, (a) => a.key, (a) => a.total, maxA)),
          card(h('h4', {}, 'Per model'), bars(v.byModel, (m) => m.key.replace(/^google\//, '').replace(/^opencode\//, ''), (m) => m.total, Math.max(...v.byModel.map((m) => m.total), 1))),
          card(h('h4', {}, per === 'hari' ? 'Per hari (31 terakhir)' : per === 'minggu' ? 'Per minggu (mulai Senin)' : 'Per bulan'), bars(days, (x) => (per === 'bulan' ? x.key : x.key.slice(5)), (x) => x.total, maxD))),
        card(h('h4', {}, `Token per konten · ${RANGES.find((r) => r[0] === rng)?.[1] ?? rng} · total ${nf(ir.total)} (${ir.runs} run)`), (v.contents ?? []).length ? h('ul', {}, v.contents.map((c) => h('li', {}, `${c.key} · ${nf(c.total)} token · ${c.runs} run${c.wasted ? ` · terbuang ${nf(c.wasted)}` : ''} · ` + Object.entries(c.agents).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${short(n)}`).join(', ')))) : h('p', { class: 'sub' }, 'Tidak ada run terpetakan pada rentang ini.')),
        card(h('h4', {}, 'Yang terasa boros'), (v.findings ?? []).length ? h('ul', {}, v.findings.map((f) => h('li', {}, h('b', {}, `[${f.severity}] `), `${f.finding}. ${f.evidence}. Saran: ${f.suggestion}.`))) : h('p', { class: 'sub' }, 'Tidak ada temuan.')));
    }));
}
setInterval(() => { if (!overlay.hidden && st.tab === 'token') { st.usageAt = 0; loadUsage(); } }, 60000);

// Daftar SEMUA konten (tidak ada yang disembunyikan), terbaru dibuat di atas, lengkap dengan tanggal dibuat dan status.
function allContents() {
  const items = st.board ?? [];
  if (!items.length) return empty('Belum ada konten.');
  return h('div', {}, st.stale ? h('div', { class: 'tv-warn' }, '⚠ Koneksi ke server/Paperclip bermasalah: menampilkan daftar terakhir yang tersimpan. Semua konten tetap ada; status bisa tertinggal sampai tersambung lagi.') : null, lead(`${items.length} konten. Klik kartu untuk membuka tayangannya.`),
    h('div', { class: 'tv-all' }, items.map((i) => h('button', { type: 'button', class: 'tv-item', onclick: () => { st.prod = i.prod; st.rev = ''; st.slide = 0; st.tab = 'show'; sel.value = i.prod; load(true); }, title: i.title },
      i.cover ? h('div', { class: 'cv' }, thumbImg(i.cover, { alt: '' }), i.coverFrom ? h('span', { class: 'cvnote' }, `gambar ${i.coverFrom}`) : null) : h('div', { class: 'ph' }, 'belum ada gambar'),
      h('div', { class: 'meta' },
        h('div', { class: 'row' }, h('b', {}, i.label ?? i.prod), h('span', { class: `tv-chip ${i.status?.tone ?? ''}` }, statusText(i.status))),
        h('div', { class: 'ttl' }, i.title),
        h('div', { class: 'sub' }, `📅 Dibuat ${tgl(i.createdAt)}`),
        h('div', { class: 'sub' }, i.slides ? `${i.slides} slide` : 'belum ada slide'))))));
}

function show(d) {
  const slides = d.slides ?? [];
  if (!slides.length) return empty('Belum ada slide yang dirender.');
  const cur = slides[Math.min(st.slide, slides.length - 1)];
  const cp = d.copy?.slides?.find((s) => s.index === cur.index);
  const viewer = h('div', { class: 'tv-viewer' },
    h('button', { type: 'button', class: 'nav', onclick: () => go(-1), 'aria-label': 'Slide sebelumnya' }, '‹'),
    h('a', { href: img(cur.image), target: '_blank', rel: 'noopener', title: 'Buka ukuran penuh' }, h('img', { src: img(cur.image), alt: `Slide ${cur.index}` })),
    h('button', { type: 'button', class: 'nav', onclick: () => go(1), 'aria-label': 'Slide berikutnya' }, '›'));
  const thumbs = h('div', { class: 'tv-thumbs' }, slides.map((s, i) => h('button', { type: 'button', class: i === st.slide ? 'on' : '', onclick: () => { st.slide = i; render(); } }, thumbImg(s.image, { alt: `Slide ${s.index}` }))));
  const k = d.stats ?? {};
  const kpi = h('div', { class: 'tv-kpi' }, [['🎞️', k.slides, 'slide'], ['🔎', k.candidates, 'kandidat'], ['🛡️', `${k.verified}/${k.candidates}`, 'terverifikasi'], ['🔗', k.sources, 'sumber'], ['✅', k.qa, 'QA']].map(([i, v, l]) => h('div', {}, h('b', {}, `${i} ${v}`), h('small', {}, l))));
  const hasTags = d.caption && (d.hashtags ?? []).some((t) => d.caption.includes(t));
  const side = h('div', { class: 'tv-side' },
    h('h3', {}, d.title), kpi, decision(d),
    h('p', { class: 'sub' }, `Slide ${cur.index} dari ${slides.length}${cp ? ' · ' + cp.roleLabel : ''}`),
    cp ? card(h('b', {}, cp.heading), h('p', {}, cp.body)) : null,
    d.caption ? card(h('h4', {}, 'Caption'), h('p', { class: 'pre' }, d.caption), !hasTags && d.hashtags?.length ? h('p', { class: 'sub' }, d.hashtags.join(' ')) : null) : null,
    d.sources?.length ? card(h('h4', {}, 'Sumber'), h('ul', {}, d.sources.map((s) => h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name ?? s.url), s.title ? ` — ${s.title}` : '')))) : null);
  const dl = h('div', { class: 'tv-dl' },
    h('a', { class: 'btn', href: dlUrl(cur.image), download: '' }, `⬇ Unduh slide ${cur.index}`),
    h('button', { type: 'button', class: 'btn', onclick: () => downloadAll(slides) }, `⬇ Unduh semua ${slides.length} slide (satu per satu)`));
  return h('div', { class: 'tv-show' }, h('div', { class: 'tv-stage' }, viewer, thumbs, dl), side);
}
// Keputusan tetap dijalankan Owner di terminalnya; TV hanya menyiapkan perintah.
function decision(d) {
  if (!d.master?.hasHandoff || d.status.key !== 'menunggu_approval') return d.status.key === 'disetujui' ? card(h('b', {}, '✔ Sudah disetujui Owner')) : null;
  const cmd = (t) => h('div', { class: 'cmd' }, h('code', {}, t), h('button', { type: 'button', onclick: async (e) => { try { await navigator.clipboard.writeText(t); e.target.textContent = 'tersalin ✔'; } catch { e.target.textContent = 'salin manual'; } } }, 'salin'));
  return h('div', { class: 'tv-card decide' }, h('h4', {}, 'Menunggu keputusan Owner'), ownerDecisionPanel({ issueId: d.master.id, cmdFallback: cmd }));
}

// Kartu "Model Manager": owner memilih dan MENGUNCI model Manager (mis. ChatGPT) atau kembali ke Otomatis. Butuh PIN; server yang menegakkan.
let modelEl = null;
function modelCard() {
  if (modelEl) { refreshModels(); return modelEl; }
  const body = h('div', { class: 'model-body' }, h('p', { class: 'sub' }, 'Memuat…'));
  modelEl = h('div', { class: 'tv-card model-card' }, h('h4', {}, '🧭 Model Manager'), body);
  modelEl._body = body;
  refreshModels();
  return modelEl;
}
async function refreshModels() {
  const body = modelEl?._body; if (!body) return;
  let m = null; try { m = await jget('/api/owner/models'); } catch { /* server lama */ }
  if (!m || !m.chain) { body.replaceChildren(h('p', { class: 'sub' }, 'Pilihan model belum tersedia (Office View perlu --enable-owner dan PIN diatur).')); return; }
  const label = (id) => m.chain.find((e) => e.id === id)?.label ?? id ?? 'tidak dikenal';
  const hh = (ms) => new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
  const blocked = Object.entries(m.blocked ?? {}).map(([id, until]) => `${label(id)} dijeda sampai ${hh(until)}`);
  const sel = h('select', { class: 'owner-stage', 'aria-label': 'Pilih model Manager' },
    h('option', { value: 'auto' }, 'Otomatis (pindah sendiri saat limit/login habis)'),
    m.chain.map((e) => h('option', { value: e.id }, `Kunci ke: ${e.label}`)));
  sel.value = m.pinned ?? 'auto';
  const pin = h('input', { type: 'password', autocomplete: 'off', placeholder: 'PIN owner', class: 'owner-pin', 'aria-label': 'PIN owner' });
  const msg = h('div', { class: 'owner-msg', role: 'status' });
  const go = h('button', { type: 'button', class: 'owner-approve', onclick: async () => {
    if (!pin.value) { msg.textContent = 'Isi PIN owner dulu.'; msg.className = 'owner-msg bad'; return; }
    go.disabled = true; msg.textContent = 'Memproses…'; msg.className = 'owner-msg';
    let r; try { r = await fetch('/api/owner/switch-model', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entry: sel.value, pin: pin.value }) }); } catch { r = null; }
    const data = r ? await r.json().catch(() => ({})) : {};
    pin.value = ''; go.disabled = false;
    if (!r?.ok) { msg.textContent = data.error ?? 'Gagal mengganti model'; msg.className = 'owner-msg bad'; return; }
    msg.textContent = data.mode === 'otomatis' ? 'Kembali otomatis.' : (data.deferred ? 'Terkunci. Manager sedang bekerja; model dipasang begitu ia menganggur.' : 'Model dipasang dan dikunci.'); msg.className = 'owner-msg ok';
    setTimeout(refreshModels, 1500);
  } }, 'Terapkan');
  body.replaceChildren(
    h('p', {}, h('b', {}, label(m.current)), m.effort ? ` · effort ${m.effort}` : '', ' ', h('span', { class: `tv-chip ${m.pinned ? 'warn' : 'ok'}` }, m.pinned ? '🔒 terkunci' : 'otomatis')),
    blocked.length ? h('p', { class: 'sub bad' }, blocked.join(' · ')) : null,
    sel, pin, h('div', { class: 'owner-actions' }, go), msg);
}

function manager(d) {
  const m = d.manager; if (!m) return h('div', {}, modelCard(), empty());
  return h('div', {}, modelCard(), lead(`Manager menyusun rencana kerja "${m.title}" dan membagi tugas ke ${m.plans.length} divisi. Berikut instruksi yang diberikan:`),
    m.plans.map((p) => card(h('h4', {}, p.agent), h('p', { class: 'pre' }, p.instruction))));
}
function researcher(d) {
  const r = d.research; if (!r) return empty();
  return h('div', {}, lead(`Researcher menemukan ${r.count} kandidat berita AI dari ${r.windowDays} hari terakhir.`),
    h('div', { class: 'tv-grid' }, r.items.map((i) => card(h('div', { class: 'row' }, h('span', { class: 'pill' }, i.source), h('span', { class: 'sub' }, i.date), i.offWhitelist ? h('span', { class: 'pill warn' }, 'di luar daftar sumber tepercaya') : null),
      h('b', {}, i.title), h('p', {}, i.summary), h('a', { href: i.url, target: '_blank', rel: 'noopener' }, 'buka sumber ↗')))));
}
function verifier(d) {
  const v = d.verification; if (!v) return empty();
  return h('div', {}, lead(`${v.verified} dari ${v.total} kandidat terverifikasi (URL, tanggal, dan klaim diperiksa).`),
    v.items.map((i) => card(h('div', { class: 'row' }, h('span', { class: `pill ${i.ok ? 'ok' : 'bad'}` }, i.ok ? '✔ terverifikasi' : '✖ ditolak'), h('b', {}, i.title)),
      i.notes.length ? h('ul', { class: 'tick' }, i.notes.map((n) => h('li', {}, n))) : null, i.reason ? h('p', { class: 'sub bad' }, i.reason) : null)));
}
function copywriter(d) {
  const c = d.copy; if (!c) return empty();
  return h('div', {}, lead(`Copywriter menulis ${c.slides.length} slide. Topik: ${c.topic}`), c.angle ? h('p', { class: 'sub' }, `Sudut pandang: ${c.angle}`) : null,
    h('div', { class: 'tv-grid' }, c.slides.map((s) => card(h('div', { class: 'row' }, h('span', { class: 'pill' }, `${s.index}. ${s.roleLabel}`)), h('b', {}, s.heading), h('p', {}, s.body),
      s.emphasis.length ? h('p', { class: 'sub' }, 'Ditekankan: ' + s.emphasis.join(', ')) : null, s.sources.length ? h('p', { class: 'sub' }, 'Sumber: ' + s.sources.join(', ')) : null))));
}
function designer(d) {
  const x = d.design; if (!x) return empty();
  return h('div', {}, lead(`Designer memilih tampilan ${x.variants.join(', ')} untuk ${x.slides.length} slide (hanya dari template brand kit).`),
    h('div', { class: 'tv-grid' }, x.slides.map((s) => card(s.image ? thumbImg(s.image, { class: 'tv-mini', alt: `Slide ${s.index}` }) : null,
      h('b', {}, `${s.index}. ${s.template}`, s.image ? h('a', { class: 'dlx', href: dlUrl(s.image), download: '', title: 'Unduh gambar slide ini' }, ' ⬇') : null), h('p', { class: 'sub' }, s.variant + (s.icon ? ` · ikon ${s.icon}` : '')), s.emphasis.length ? h('p', { class: 'sub' }, 'Ditekankan: ' + s.emphasis.join(', ')) : null))));
}
function qaHistoryCards(d) {
  return (d.qaHistory ?? []).map((r) => card(h('h4', {}, `Putaran QA sebelumnya (${r.round.replace(/^qa-putaran-/, '').replace(/-/g, ' ')})`),
    h('p', {}, r.passed ? '✔ Lolos' : `✖ Ditolak${r.fromScratch ? ', diminta dibuat dari awal' : r.returnTo.length ? `, dikembalikan ke: ${r.returnTo.join(', ')}` : ''}`),
    r.notes.length ? h('ul', {}, r.notes.map((n) => h('li', {}, n))) : null));
}
function qa(d) {
  const q = d.qa; if (!q) return (d.qaHistory ?? []).length ? h('div', {}, lead('Versi ini belum diperiksa QA. Riwayat putaran sebelumnya:'), ...qaHistoryCards(d)) : empty();
  return h('div', {}, ...qaHistoryCards(d), q.official ? card(h('span', { class: 'pill ok' }, '✔ Lolos QA resmi'), h('p', {}, q.official.label), q.official.contentHash ? h('p', { class: 'sub' }, `Hash isi paket: ${q.official.contentHash.slice(0, 16)}…`) : null) : card(h('span', { class: 'pill warn' }, 'Belum ada vonis QA resmi')),
    q.checks.length ? card(h('h4', {}, 'Pemeriksaan'), h('ul', { class: 'tick' }, q.checks.map((c) => h('li', { class: c.ok ? 'ok' : 'bad' }, `${c.ok ? '✔' : '✖'} ${c.label}`)))) : null,
    q.notes.length ? card(h('h4', {}, 'Catatan QA'), h('ul', {}, q.notes.map((n) => h('li', {}, n)))) : null);
}

// Konten terblokir (merah): satu tombol konfirmasi untuk mengulang semuanya. Hanya mengantrekan retry (aman, tanpa PIN); orkestrator menerapkannya saat ada slot.
let retrySkip = ''; let leaveNote = '';
async function loadBlocked() {
  if (st.mode !== 'edu') { retryBar.hidden = true; return; } // blokir EdukasiAI hanya tampil pada TV EdukasiAI
  let d = null; try { d = await jget('/api/owner/blocked'); } catch { /* owner belum aktif */ }
  const todo = (d?.blocked ?? []).filter((b) => !b.queued); const waiting = (d?.blocked ?? []).filter((b) => b.queued);
  const sig = todo.map((b) => b.identifier).join(',');
  if (!todo.length && !waiting.length) { retryBar.hidden = true; return; }
  if (!todo.length) { retryBar.hidden = false; setKids(retryBar, h('span', {}, '🔁 Retry diantrekan untuk ' + waiting.map((b) => b.identifier).join(', ') + ': dimulai otomatis saat ada slot kosong.')); return; }
  if (sig === retrySkip) { retryBar.hidden = true; return; }
  const msg = h('span', { class: 'sub' }); msg.textContent = leaveNote;
  const yes = h('button', { type: 'button', class: 'owner-approve', onclick: async () => {
    yes.disabled = true; msg.textContent = 'Mengantrekan…';
    try {
      const r = await fetch('/api/owner/retry-blocked', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifiers: todo.map((b) => b.identifier) }) });
      const j = await r.json().catch(() => ({}));
      msg.textContent = r.ok ? 'Diantrekan: ' + (j.queued ?? []).join(', ') : (j.error ?? 'Gagal (' + r.status + ')');
      if (r.ok) setTimeout(loadBlocked, 1500);
    } catch { msg.textContent = 'Gagal menghubungi server.'; }
    yes.disabled = false;
  } }, 'Ya, retry semua (' + todo.length + ')');
  // "Biarkan" = tidak diulang agen; konten dibawa ke antrean approval owner dengan seluruh isinya (naskah, desain, hasil QA) bila paketnya lengkap. Owner yang memutuskan.
  const no = h('button', { type: 'button', onclick: async () => {
    no.disabled = true; yes.disabled = true; msg.textContent = 'Membawa ke approval…';
    try {
      const r = await fetch('/api/owner/leave-blocked', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifiers: todo.map((b) => b.identifier) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { msg.textContent = j.error ?? 'Gagal (' + r.status + ')'; no.disabled = false; yes.disabled = false; return; }
      const lines = [];
      if ((j.toApproval ?? []).length) lines.push('✔ Dibawa ke antrean approval (isi lengkap bisa ditinjau di tab Approval): ' + j.toApproval.join(', '));
      for (const n of j.notEligible ?? []) lines.push('✖ ' + n.identifier + ' tidak bisa dibawa ke approval: ' + n.why + '. Pilih "Ya, retry" untuk konten ini.');
      msg.textContent = leaveNote = lines.join(' · ');
      if (!(j.notEligible ?? []).length) { retrySkip = sig; leaveNote = ''; }
      setTimeout(() => { if (!(j.notEligible ?? []).length) loadBlocked(); }, 3000);
    } catch { msg.textContent = 'Gagal menghubungi server.'; no.disabled = false; yes.disabled = false; }
  } }, 'Tidak, biarkan (ke approval owner)');
  retryBar.hidden = false;
  setKids(retryBar, h('b', {}, '⛔ ' + todo.length + ' konten terblokir: ' + todo.map((b) => b.identifier).join(', ') + '. '), 'Ulangi tahap yang macet?', ' ', yes, ' ', no, ' ', msg);
}
setInterval(() => { if (!overlay.hidden && !document.hidden) loadBlocked(); }, 15000);
