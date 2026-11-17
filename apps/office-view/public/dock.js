import { ownerDecisionPanel } from "./owner-ui.js";
// dock.js — right-hand dock of the Office View: Chat with Manager, Agent "memory" inspector, Approval inbox, plus the internet banner.
// All text from agents/Paperclip is data: it is only ever rendered with textContent (never innerHTML).
const $ = (id) => document.getElementById(id);
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* penyimpanan tidak tersedia: abaikan */ } },
};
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
const hhmm = (ms) => (ms ? new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':') : '');
const hhmmss = (ms) => (ms ? new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).replaceAll('.', ':') : '');
const ago = (ms) => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 90 ? `${s} dtk lalu` : s < 5400 ? `${Math.round(s / 60)} mnt lalu` : `${Math.round(s / 3600)} jam lalu`; };
const AGENT_ICON = { 'Admin Publikasi': '📮', Manager: '🧭', Researcher: '🔎', Verifier: '🛡️', Copywriter: '✍️', Scriptwriter: '✍️', 'Video Editor': '🎬', Designer: '🎨', QA: '✅', OB: '🧹', Owner: '👤', 'Marketing Manager': '🧭', 'Researcher Artikel': '🔎', 'Copywriter Artikel': '✍️', 'Leads Analyst': '📊', 'CS WhatsApp': '💬', 'Prospek Email Luar Negeri': '✉️', 'Prospek LinkedIn': '🔗', 'Prospek Maps dan WhatsApp': '📍', 'Konsolidator Prospek': '🗂️' };
const RUN_COLOR = { running: 'run', succeeded: 'ok', failed: 'bad', timed_out: 'bad', error: 'bad', cancelled: 'mut' };

// ───────── internet banner (read-only, always on) ─────────
{
  const bar = h('div', { id: 'netbanner', hidden: true });
  $('stage')?.append(bar);
  const tick = async () => {
    const n = await jget('/api/network').catch(() => null);
    if (!n || !n.offline) { bar.hidden = true; return; }
    bar.textContent = `🔌 Internet terputus${n.since ? ' sejak ' + hhmm(n.since) : ''} — pekerjaan agent ditahan, lanjut otomatis saat online`;
    bar.hidden = false;
  };
  tick(); setInterval(() => { if (!document.hidden) tick(); }, 10000);
}

// ───────── dock shell ─────────
const info = await jget('/api/talk/info').catch(() => ({ enabled: false }));
const state = { open: ls.get('dock.open', true), tab: ls.get('dock.tab', 'chat'), agent: ls.get('dock.agent', null), adiv: ['mega', 'marketing'].includes(ls.get('dock.adiv', 'edu')) ? ls.get('dock.adiv', 'edu') : 'edu', appr: null };

const tabs = [['chat', '💬 Manager'], ['agent', '🧑 Agen'], ['appr', '📥 Approval']];
const badge = h('span', { class: 'badge', hidden: true });
const dock = h('aside', { id: 'dock', 'aria-label': 'Panel samping' },
  h('header', {},
    h('nav', { class: 'tabs', role: 'tablist' }, tabs.map(([k, label]) => h('button', { type: 'button', role: 'tab', 'data-tab': k, onclick: () => setTab(k) }, label, k === 'appr' ? badge : null))),
    h('button', { type: 'button', class: 'x', title: 'Sembunyikan panel', 'aria-label': 'Sembunyikan panel', onclick: () => setOpen(false) }, '⟩')),
  h('section', { id: 'tab-chat' }), h('section', { id: 'tab-agent' }), h('section', { id: 'tab-appr' }));
const opener = h('button', { type: 'button', id: 'dockOpen', title: 'Buka panel', onclick: () => setOpen(true) }, '💬', h('span', { class: 'badge', id: 'openBadge', hidden: true }));
document.body.append(dock, opener);

function setOpen(v) {
  state.open = v; ls.set('dock.open', v);
  dock.classList.toggle('closed', !v); opener.hidden = v;
  document.documentElement.style.setProperty('--dockw', v ? 'min(420px, 38vw)' : '0px');
  if (v) refreshCurrent();
}
function setTab(k) {
  state.tab = k; ls.set('dock.tab', k);
  for (const b of dock.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === k);
  for (const [t] of tabs) $(`tab-${t}`).hidden = t !== k;
  refreshCurrent();
}
const refreshCurrent = () => { if (!state.open) return; if (state.tab === 'agent') loadAgent(); else if (state.tab === 'appr') loadAppr(); };

// ───────── Chat with Manager ─────────
const chat = $('tab-chat');
let division = ls.get('dock.division', 'edu') === 'mega' ? 'mega' : 'edu';
const divSel = h('select', { id: 'cdiv', 'aria-label': 'Manager divisi', onchange: (e) => setDivision(e.target.value) }, h('option', { value: 'edu' }, 'Manager EdukasiAI'), h('option', { value: 'mega' }, 'Manager Mega Class'));
divSel.value = division;
const pipe = h('div', { id: 'pipe', class: 'pipe' }, '🏭 …');
const thread = h('div', { id: 'thread', class: 'thread', 'aria-live': 'polite' });
const status = h('div', { id: 'cstatus', class: 'cstatus' });
const ta = h('textarea', { id: 'cta', rows: 1, maxlength: 4000, placeholder: info.enabled ? 'Tulis pesan untuk Manager…' : 'Chat tidak aktif (jalankan npm run office:talk)', disabled: !info.enabled });
const fileIn = h('input', { type: 'file', accept: '.md,.txt,.json', hidden: true });
const sendBtn = h('button', { type: 'button', class: 'send', onclick: () => send(), disabled: !info.enabled }, 'Kirim ➤');
chat.append(divSel, pipe, thread, status,
  h('div', { class: 'composer' }, ta,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'ghost', id: 'cbrief', title: 'Unggah brief produksi (.md/.txt)', onclick: () => fileIn.click(), disabled: !info.enabled }, '📎 Brief'),
      h('button', { type: 'button', class: 'ghost prod', id: 'cprod', title: 'Kirim isi kotak sebagai brief produksi penuh', onclick: () => produce(), disabled: !info.enabled }, '▶ Produksi'),
      sendBtn)), fileIn);

function msg(kind, who, text, at) {
  const m = h('div', { class: `msg ${kind}` }, h('div', { class: 'meta' }, who, at ? ` · ${hhmm(at)}` : ''), h('div', { class: 'body' }, text));
  thread.append(m); thread.scrollTop = thread.scrollHeight; return m;
}
msg('system', 'Manager', 'Halo, saya Manager. Tanyakan "sampai mana?" untuk status instan, atau beri arahan. ▶ Produksi memulai produksi penuh dari brief.');
ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } e.stopPropagation(); });

let issueId = null; let pollTimer = null; const seen = new Set();
async function pollThread() {
  if (!issueId) return;
  try {
    const t = await jget(`/api/talk/thread?issue=${issueId}`);
    for (const c of t.comments) {
      const key = `${c.at}|${c.from}|${c.body}`; if (seen.has(key) || c.kind === 'owner') continue;
      seen.add(key); msg(c.kind === 'system' ? 'system' : 'agent', c.from, c.body, Date.parse(c.at));
    }
    status.textContent = `${t.issue.identifier} · ${t.issue.status}`;
  } catch { /* coba lagi pada tick berikut */ }
}
async function send() {
  const text = ta.value.trim(); if (!text || !info.enabled) return;
  if (division === 'mega') return sendMega(text);
  sendBtn.disabled = true; status.textContent = 'Mengirim…';
  const r = await fetch('/api/talk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, issueId }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) { status.textContent = `Gagal: ${j.error ?? 'tidak terhubung'}`; sendBtn.disabled = false; return; }
  msg('me', 'Anda', text, Date.now()); ta.value = ''; ta.style.height = 'auto';
  if (j.kind === 'plan') { msg('system', 'Manager (kode)', j.answer, Date.now()); status.textContent = 'Keputusan diproses kode; Manager tidak dibangunkan.'; sendBtn.disabled = false; return; }
  if (j.kind === 'status') { msg('system', 'Status (instan)', j.answer, Date.now()); status.textContent = 'Jawaban instan dari data nyata, tanpa kuota.'; sendBtn.disabled = false; return; }
  issueId = j.issueId; status.textContent = 'Terkirim. Manager dibangunkan; balasan muncul di sini.';
  clearInterval(pollTimer); pollTimer = setInterval(pollThread, 4000); setTimeout(pollThread, 1500);
  setTimeout(() => { sendBtn.disabled = false; }, 5000);
}
let megaPoll = null;
function pollMega(issue) {
  clearInterval(megaPoll); const seen = new Set(); let n = 0;
  megaPoll = setInterval(async () => {
    if (++n > 150) { clearInterval(megaPoll); status.textContent = 'Belum ada jawaban Manager (model mungkin sibuk/ganti model). Coba lagi nanti.'; return; }
    const t = await fetch('/api/mega-talk/thread?issue=' + encodeURIComponent(issue)).then((r) => r.json()).catch(() => null); if (!t?.comments) return;
    for (const c of t.comments) if (c.kind === 'agent' && !seen.has(c.at + c.body)) { seen.add(c.at + c.body); msg('agent', 'Manager Mega', c.body, Date.parse(c.at) || Date.now()); status.textContent = 'Manager menjawab.'; }
    if (t.status === 'done' && seen.size) clearInterval(megaPoll);
  }, 4000);
}
async function sendMega(text) {
  sendBtn.disabled = true; status.textContent = 'Mengirim…';
  const r = await fetch('/api/mega-talk/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  sendBtn.disabled = false;
  if (!r || !r.ok) { status.textContent = `Gagal: ${j.error ?? 'tidak terhubung'}`; return; }
  msg('me', 'Anda', text, Date.now()); ta.value = ''; ta.style.height = 'auto';
  msg('system', j.kind === 'status' ? 'Status (instan)' : j.kind === 'issue' ? 'Sistem' : 'Manager Mega (kode)', j.answer, Date.now());
  if (j.kind === 'issue') { status.textContent = 'Terkirim ke Manager Mega; menunggu jawaban…'; pollMega(j.issueId); return; }
  status.textContent = 'Dijawab/dicatat kode; tanpa kuota LLM.';
}
function setDivision(d) {
  division = d === 'mega' ? 'mega' : 'edu'; ls.set('dock.division', division); divSel.value = division;
  for (const id of ['cbrief', 'cprod']) $(id).hidden = division === 'mega';
  ta.placeholder = division === 'mega' ? 'Arahan untuk Manager Mega Class (dicatat; atau tanya "sampai mana?")…' : 'Tulis pesan untuk Manager…';
  pollPipe();
}
async function sendBrief(name, text) {
  status.textContent = 'Mengirim brief produksi…';
  const r = await fetch('/api/talk/brief', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, text }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  status.textContent = r && r.ok ? `✔ ${j.note}` : `Gagal: ${j.error ?? 'tidak terhubung'}`;
  if (r && r.ok) { msg('system', 'Orkestrator', `Brief masuk antrean: ${j.file}`, Date.now()); if (j.ack) msg('system', 'Manager (otomatis)', j.ack, Date.now()); }
  return !!(r && r.ok);
}
async function produce() {
  const text = ta.value.trim(); if (!text) { status.textContent = 'Tulis brief di kotak dulu.'; return; }
  if (!confirm('Ini memulai PRODUKSI PENUH (semua agent bekerja berurutan dan memakai kuota). Untuk sekadar bicara dengan Manager, pakai Kirim. Lanjutkan produksi?')) return;
  if (await sendBrief('brief-panel', text)) { msg('me', 'Anda (brief produksi)', text, Date.now()); ta.value = ''; ta.style.height = 'auto'; }
}
fileIn.addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.size > 150000) { status.textContent = 'File terlalu besar (maks 150 KB).'; return; }
  if (!confirm(`Unggah "${f.name}" sebagai BRIEF PRODUKSI? Semua agent akan bekerja berurutan dan memakai kuota.`)) return;
  await sendBrief(f.name, await f.text());
});
const STAGE_NAMES = ['Researcher', 'Verifier', 'Copywriter', 'Designer', 'QA'];
async function pollPipe() {
  if (division === 'mega') { const t = await jget('/api/mega-talk/status').catch(() => null); if (t) { pipe.textContent = '🏭 ' + t.text; pipe.dataset.phase = 'mega'; } return; }
  const p = await jget('/api/talk/pipeline').catch(() => null); if (!p) return;
  const stage = p.job && p.job.stageIndex >= 0 ? ` · tahap ${p.job.stageIndex + 1}/5 ${STAGE_NAMES[p.job.stageIndex]}` : '';
  pipe.textContent = p.job ? `🏭 ${p.job.identifier}: ${p.job.phase}${stage}${p.followers ? ` · +${p.followers} paralel` : ''}${p.queue ? ` · antrean ${p.queue}` : ''}` : `🏭 Tidak ada produksi berjalan${p.queue ? ` · antrean ${p.queue}` : ''}`;
  pipe.dataset.phase = p.job?.phase ?? 'idle';
}
addEventListener('office:focus', (e) => { const r = e.detail?.room; if (r === 'mega' || r === 'edu') setDivision(r); }); // masuk ruang = bicara dengan Manager ruang itu
setDivision(division); setInterval(() => { if (!document.hidden) pollPipe(); }, 10000);

// Pesan Manager untuk owner (rencana, analisis, pertanyaan) muncul di chat; id terakhir diingat agar tidak berulang.
let outboxLast = Number(ls.get('outboxLast', 0)) || 0;
async function pollOutbox() {
  if (division === 'mega') return;
  const d = await jget('/api/talk/outbox?after=' + outboxLast).catch(() => null);
  for (const m of d?.messages ?? []) { msg('agent', m.from ?? 'Manager', m.text, m.at); outboxLast = Math.max(outboxLast, m.id); }
  if (d?.messages?.length) ls.set('outboxLast', outboxLast);
}
pollOutbox(); setInterval(() => { if (!document.hidden) pollOutbox(); }, 8000);

// ───────── Agent "memory" inspector ─────────
const agentTab = $('tab-agent');
// Dua divisi: daftar agen tiap divisi berbeda; OB (kode, tanpa LLM) berpatroli di keduanya sehingga muncul di keduanya.
const AGENTS_BY_DIV = { edu: ['Manager', 'Researcher', 'Verifier', 'Copywriter', 'Designer', 'QA', 'Admin Publikasi', 'OB'], mega: ['Manager', 'Researcher', 'Scriptwriter', 'Designer', 'Video Editor', 'QA', 'Admin Publikasi', 'OB'], marketing: ['Marketing Manager', 'Researcher Artikel', 'Copywriter Artikel', 'Leads Analyst', 'CS WhatsApp', 'Prospek Email Luar Negeri', 'Prospek LinkedIn', 'Prospek Maps dan WhatsApp', 'Konsolidator Prospek'] };
const DIV_LABEL = { edu: 'EdukasiAI', mega: 'Mega Class Digital', marketing: 'Marketing Mega Class Digital' };
const agentNames = () => AGENTS_BY_DIV[state.adiv];
function setAgentDiv(d) {
  state.adiv = d === 'mega' || d === 'marketing' ? d : 'edu'; ls.set('dock.adiv', state.adiv);
  if (!agentNames().includes(state.agent)) { state.agent = agentNames()[0]; ls.set('dock.agent', state.agent); }
  agentTab.replaceChildren(); loadAgent();
}
function pickAgent(name) { state.agent = name; ls.set('dock.agent', name); window.__office?.select?.(name); loadAgent(); }
// Admin Publikasi = pekerja kode tanpa LLM, bukan agen Paperclip: kartunya dari /api/inspect/autopost (baca-saja).
const sisaTxt = (ms) => { if (ms <= 0) return 'siap'; const m = Math.ceil(ms / 60000); const j = Math.floor(m / 60); return j ? `${j} jam${m % 60 ? ` ${m % 60} menit` : ''}` : `${m} menit`; };
const PUB_STATUS = { diposting: '✔ diposting', sedang_diposting: '⏳ sedang diposting', tidak_pasti: '⚠ tidak pasti', gagal: '✖ gagal sebelum terkirim', dry_run_ok: '🧪 dry-run lolos', dry_run_gagal: '🧪 dry-run gagal' };
async function loadPublisher(chips) {
  let d; try { d = await jget(state.adiv === 'mega' ? '/api/inspect/mega-publisher' : '/api/inspect/autopost'); } catch { d = null; }
  if (state.tab !== 'agent' || state.agent !== 'Admin Publikasi') return;
  const s = d?.status;
  if (!s) { setKids(agentTab, chips, h('p', { class: 'hint' }, 'Admin Publikasi belum menulis status. Pastikan komponennya berjalan.')); return; }
  const now = Date.now();
  const head = h('div', { class: 'card head' }, h('div', { class: 'avatar' }, '📮'),
    h('div', {}, h('div', { class: 'title' }, 'Admin Publikasi', h('span', { class: `pill ${s.paused ? 'bad' : 'ok'}` }, s.paused ? 'dijeda' : 'bertugas')),
      h('div', { class: 'sub' }, `Kode dan log, tanpa AI · jeda ${s.cooldownHours} jam dari posting terakhir`)));
  const plat = h('div', { class: 'card' }, h('h4', {}, 'Platform'), Object.entries(s.platforms ?? {}).map(([n, p]) => {
    const remain = p.nextAllowedAt ? Math.max(0, Date.parse(p.nextAllowedAt) - now) : 0;
    return h('div', { class: 'cm' }, h('b', {}, n === 'instagram' ? '📷 Instagram' : n === 'tiktok' ? '🎵 TikTok' : n), ` · ${p.live ? 'LIVE' : 'dry-run'}`, h('div', { class: 'sub' }, `boleh posting lagi: ${sisaTxt(remain)} · total diposting: ${p.postedTotal}`));
  }));
  const queue = h('div', { class: 'card' }, h('h4', {}, 'Antrean'), h('div', { class: 'sub' }, `${s.approvedWaiting} konten approved menunggu giliran. Riwayat lengkap di TV, tab Publikasi.`),
    s.week ? h('div', { class: 'sub' }, `Minggu ini: ${s.week.count} dari maksimal ${s.week.max} posting`) : null,
    s.next ? h('div', { class: 'sub' }, `Berikutnya: ${s.next.id} → ${s.next.platform}`) : h('div', { class: 'sub' }, 'Tidak ada konten yang siap diposting.'),
    (s.blocked ?? []).slice(0, 3).map((b) => h('div', { class: 'sub' }, `Ditahan ${b.content}/${b.platform}: ${b.reasons.join('; ')}`)));
  const cal = (s.calendar ?? []).length ? h('div', { class: 'card' }, h('h4', {}, 'Kalender minggu ini'), s.calendar.map((c) => h('div', { class: 'cm' }, h('b', {}, `${c.dayName} ${c.time}`), ` · ${c.group === 'video' ? '🎬 video' : '🖼 desain'} · `, c.state === 'terisi' ? `✔ ${c.content} (${(c.platforms ?? []).join(', ')})` : c.state === 'terbuka' ? '🟢 slot terbuka, menunggu konten approved' : '⏳ menunggu harinya'))) : null;
  const rec = h('div', { class: 'card' }, h('h4', {}, 'Riwayat terakhir'), (d.recent ?? []).length ? h('ul', { class: 'runs' }, d.recent.slice(0, 6).map((e) => h('li', {}, `${hhmm(Date.parse(e.at))} · ${e.content} → ${e.platform}: ${PUB_STATUS[e.status] ?? e.status}`, e.error ? h('div', { class: 'sub bad' }, e.error) : null))) : h('div', { class: 'sub' }, 'Belum ada.'));
  setKids(agentTab, chips, head, plat, cal, queue, rec);
}
// OB = pekerja kode tanpa LLM (bukan agen Paperclip): tugas dan hasilnya dari /api/inspect/ob (baca-saja), disinkronkan dengan status yang ia tulis sendiri.
const DAY_MS = 86_400_000;
const fmtBytes = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1).replace('.', ',')} GB` : `${Math.round((b ?? 0) / 1048576)} MB`);
async function loadOb(chips) {
  let d; try { d = await jget('/api/inspect/ob'); } catch { d = null; }
  if (state.tab !== 'agent' || state.agent !== 'OB') return;
  const s = d?.status;
  if (!s) { setKids(agentTab, chips, h('p', { class: 'hint' }, 'OB belum melapor. Pastikan komponennya berjalan (peluncur kantor menyalakannya otomatis).')); return; }
  const fresh = Date.now() - s.at <= 15 * 60_000;
  const cleaning = s.phase === 'cleaning' && fresh;
  const last = s.lastRun;
  const head = h('div', { class: 'card head' }, h('div', { class: 'avatar' }, '🧹'),
    h('div', {}, h('div', { class: 'title' }, 'OB (Office Boy)', h('span', { class: `pill ${cleaning ? 'run' : fresh ? 'ok' : 'bad'}` }, cleaning ? 'membersihkan' : fresh ? 'berpatroli' : 'tidak melapor')),
      h('div', { class: 'sub' }, 'Kode tanpa AI · menghapus berkas sementara yang tak terpakai agar disk C: tidak penuh')));
  const nextAt = last?.at ? last.at + DAY_MS : null;
  const now = h('div', { class: 'card' }, h('h4', {}, 'Sedang mengerjakan'),
    h('div', {}, cleaning ? '🧽 ' : '🚶 ', s.thought ?? (cleaning ? 'Membersihkan berkas sementara' : 'Menunggu jadwal pembersihan harian')),
    h('div', { class: 'sub' }, fresh ? `Melapor ${ago(s.at)}` : 'Belum melapor lebih dari 15 menit; peluncur kantor akan memulihkannya.'),
    !cleaning && nextAt ? h('div', { class: 'sub' }, `Jadwal harian berikutnya: ${nextAt > Date.now() ? hhmm(nextAt) + (nextAt - Date.now() > 12 * 3600_000 ? ' (besok)' : '') : 'sebentar lagi'} · darurat otomatis bila disk C: di bawah 3 GB`) : null,
    h('div', { class: 'sub' }, `Disk C: bebas ${fmtBytes(s.freeC)} · D: bebas ${fmtBytes(s.freeD)}`));
  const lastCard = h('div', { class: 'card' }, h('h4', {}, 'Pembersihan terakhir', last ? h('span', { class: 'sub' }, ` ${hhmm(last.at)} · ${ago(last.at)}`) : null),
    last ? h('div', {}, h('div', { class: 'sub' }, last.summary ?? ''),
      h('ul', { class: 'runs' }, (last.rules ?? []).map((r) => h('li', {}, `${r.label}: ${r.removed} item · ${fmtBytes(r.bytes)}${r.skipped ? ` · dilewati (${r.skipped})` : ''}`))))
      : h('div', { class: 'sub' }, 'Belum pernah membersihkan.'));
  const hist = (d.history ?? []).slice().reverse();
  const histCard = h('div', { class: 'card' }, h('h4', {}, 'Riwayat'),
    hist.length ? h('ul', { class: 'runs' }, hist.map((e) => h('li', {}, `${new Date(e.at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })} ${hhmm(e.at)} · ${e.reason ?? ''} · bebas ${fmtBytes(e.freedBytes)} (${e.removedCount ?? 0} item)`))) : h('div', { class: 'sub' }, 'Belum ada.'));
  setKids(agentTab, chips, head, now, lastCard, histCard);
}
async function loadAgent() {
  const divPick = h('select', { class: 'adiv', 'aria-label': 'Divisi', onchange: (e) => setAgentDiv(e.target.value) }, Object.entries(DIV_LABEL).map(([k, v]) => h('option', { value: k, selected: k === state.adiv }, v)));
  divPick.value = state.adiv;
  const chips = h('div', { class: 'chips' }, divPick, agentNames().map((n) => h('button', { type: 'button', class: 'chip' + (n === state.agent ? ' on' : ''), onclick: () => pickAgent(n) }, `${AGENT_ICON[n] ?? '🙂'} ${n}`)));
  if (!state.agent) { setKids(agentTab, chips, h('p', { class: 'hint' }, 'Klik karakter di peta, atau pilih agen di atas, untuk melihat sedang apa dia dan jejak kerjanya.')); return; }
  if (!agentTab.querySelector('.card')) setKids(agentTab, chips, h('p', { class: 'hint' }, `Memuat ${state.agent}…`)); // kerangka seketika, data menyusul
  if (state.agent === 'Admin Publikasi') { await loadPublisher(chips); return; }
  if (state.agent === 'OB') { await loadOb(chips); return; }
  let d; try { d = await jget(`/api/inspect/agent?name=${encodeURIComponent(state.agent)}${state.adiv === 'mega' ? '&division=mega' : state.adiv === 'marketing' ? '&division=marketing' : ''}`); } catch { d = { error: 'tidak terhubung' }; }
  if (state.tab !== 'agent') return;
  if (d.error) { setKids(agentTab, chips, h('p', { class: 'hint' }, `Gagal memuat: ${d.error}`)); return; }
  const a = d.agent;
  const head = h('div', { class: 'card head' },
    h('div', { class: 'avatar' }, AGENT_ICON[a.name] ?? '🙂'),
    h('div', {}, h('div', { class: 'title' }, a.name, h('span', { class: `pill ${a.status === 'running' ? 'run' : a.status === 'idle' ? 'ok' : 'bad'}` }, a.status)),
      h('div', { class: 'sub' }, `${a.title ?? a.role} · ${a.adapterType}${a.model ? ' · ' + a.model : ''}`),
      a.pauseReason ? h('div', { class: 'sub bad' }, `Dijeda: ${a.pauseReason}`) : null));
  const now = h('div', { class: 'card' }, h('h4', {}, 'Sedang mengerjakan'),
    d.issue ? h('div', {}, h('b', {}, d.issue.identifier), ' ', h('span', { class: 'fulltext' }, /^Arahan owner:/.test(d.issue.title ?? '') && d.issue.description ? `Arahan owner: ${d.issue.description}` : d.issue.title), h('div', { class: 'sub' }, `status issue: ${d.issue.status}${d.working ? ` · run berjalan ${Math.round(d.working.elapsedMs / 60000)} menit` : ''}`)) : h('div', { class: 'sub' }, 'Tidak ada tugas aktif.'));
  const tl = (d.timeline ?? []).slice().reverse();
  const timeline = h('div', { class: 'card' }, h('h4', {}, d.timelineFrom?.live ? '🟢 Aktivitas langsung' : 'Aktivitas run terakhir', d.timeline?.length ? h('span', { class: 'sub' }, ` (${d.timeline.length})`) : null),
    tl.length ? h('ol', { class: 'tl' }, tl.map((e) => h('li', {}, h('time', {}, hhmmss(e.ts)), h('span', { class: `tool ${e.kind}` }, e.tool), h('span', { class: 'lbl', title: e.label }, e.label)))) : h('div', { class: 'sub' }, 'Belum ada jejak aktivitas.'));
  const runs = h('div', { class: 'card' }, h('h4', {}, 'Riwayat run'),
    (d.runs ?? []).length ? h('ul', { class: 'runs' }, d.runs.map((r) => h('li', {}, h('span', { class: `dot ${RUN_COLOR[r.status] ?? 'mut'}` }), `${hhmm(Date.parse(r.startedAt))} · ${r.status}`, r.error ? h('div', { class: 'sub bad' }, r.error) : null))) : h('div', { class: 'sub' }, 'Belum ada.'));
  const cm = h('div', { class: 'card' }, h('h4', {}, 'Komentar terbaru dari agen ini'),
    (d.comments ?? []).length ? d.comments.map((c) => h('div', { class: 'cm' }, h('div', { class: 'sub' }, `${hhmm(Date.parse(c.at))}`), c.body)) : h('div', { class: 'sub' }, 'Belum ada.'));
  setKids(agentTab, chips, head, now, timeline, runs, cm);
}

// ───────── Approval inbox ─────────
const apprTab = $('tab-appr');
async function loadAppr() {
  if (state.appr) return;
  let d; try { d = await jget('/api/inspect/approvals'); } catch { d = null; }
  if (state.tab !== 'appr' || state.appr) return;
  if (!d || d.error) { setKids(apprTab, h('p', { class: 'hint' }, 'Tidak bisa memuat approval.')); return; }
  setBadge(d.items.filter((x) => !x.internal).length);
  const byProd = new Map();
  for (const it of d.items) { const k = it.production ?? '—'; if (!byProd.has(k)) byProd.set(k, []); byProd.get(k).push(it); }
  const blocks = [h('p', { class: 'hint' }, 'Hasil tiap tahap dikumpulkan Manager di sini. Klik item untuk melihat apa yang sudah dikerjakan, komentar agen, dan berkasnya.')];
  if (d.job) blocks.push(h('div', { class: 'card' }, h('b', {}, `Produksi ${d.job.identifier}`), ` · ${d.job.phase}${d.job.stageIndex >= 0 ? ` · tahap ${d.job.stageIndex + 1}/5` : ''}`,
    h('div', { class: 'row2' }, h('button', { type: 'button', class: 'ghost', onclick: () => openProd(d.job.identifier) }, '📁 Lihat paket produksi'))));
  if (!d.items.some((x) => !x.internal)) blocks.push(h('p', { class: 'hint' }, 'Tidak ada paket yang menunggu approval.'));
  for (const [prod, items] of byProd) {
    blocks.push(h('h4', { class: 'grp' }, prod === '—' ? 'Lainnya' : `Produksi ${prod}`, prod !== '—' ? h('button', { type: 'button', class: 'ghost sm', onclick: () => openProd(prod) }, '📁 berkas') : null));
    const row = (it) => h('button', { type: 'button', class: 'item' + (it.package ? ' pkg' : ''), onclick: () => openIssue(it) }, it.package ? h('span', { class: 'pill ok' }, '📦 Paket final') : null, it.package ? ' ' : null, h('b', {}, it.stage ?? it.identifier), ' ', h('span', { class: 'sub' }, `${it.identifier}${it.assignee ? ' · ' + it.assignee : ''}${it.updatedAt ? ' · ' + ago(Date.parse(it.updatedAt)) : ''}`));
    for (const it of items.filter((x) => !x.internal).sort((p, q) => Number(q.package) - Number(p.package))) blocks.push(row(it));
    // Hasil tahap (QA, Designer, ...) tiap percobaan: bukan untuk di-approve; dilipat supaya satu konten tidak terlihat seperti belasan approval.
    const inner = items.filter((x) => x.internal);
    if (inner.length) blocks.push(h('details', { class: 'int' }, h('summary', { class: 'sub' }, `Hasil tahap internal (${inner.length})`), ...inner.map(row)));
  }
  setKids(apprTab, ...blocks);
}
function setBadge(n) { for (const b of [badge, $('openBadge')]) { b.textContent = String(n); b.hidden = !n; } }
const back = (label = '← Kembali') => h('button', { type: 'button', class: 'ghost', onclick: () => { state.appr = null; loadAppr(); } }, label);

async function openIssue(it) {
  state.appr = 'issue'; setKids(apprTab, back(), h('p', { class: 'hint' }, 'Memuat…'));
  let d; try { d = await jget(`/api/inspect/issue?id=${encodeURIComponent(it.id)}`); } catch { d = { error: 'gagal' }; }
  if (d.error) { setKids(apprTab, back(), h('p', { class: 'hint' }, d.error)); return; }
  setKids(apprTab, back(),
    h('div', { class: 'card' }, h('div', { class: 'title' }, `${d.identifier}`, h('span', { class: 'pill ok' }, d.status)), h('div', { class: 'sub' }, d.title), d.assignee ? h('div', { class: 'sub' }, `Penanggung jawab: ${d.assignee}`) : null),
    (d.documents ?? []).includes('handoff') ? decisionCard(d) : null,
    h('details', { class: 'card' }, h('summary', {}, 'Instruksi yang diberikan (input)'), h('pre', { class: 'pre' }, d.description || '(kosong)')),
    h('div', { class: 'card' }, h('h4', {}, 'Percakapan'), d.comments.length ? d.comments.map((c) => h('div', { class: `cm ${c.kind}` }, h('div', { class: 'sub' }, `${c.from} · ${hhmm(Date.parse(c.at))}`), c.body)) : h('div', { class: 'sub' }, 'Belum ada.')),
    d.production ? h('button', { type: 'button', class: 'ghost', onclick: () => openProd(d.production) }, `📁 Berkas produksi ${d.production}`) : null);
}
async function openProd(prod) {
  state.appr = 'prod'; setKids(apprTab, back(), h('p', { class: 'hint' }, 'Memuat berkas…'));
  let d; try { d = await jget(`/api/inspect/files?prod=${encodeURIComponent(prod)}`); } catch { d = { error: 'gagal' }; }
  const files = d.files ?? [];
  const imgs = files.filter((f) => f.kind === 'image').sort((p, q) => (q.path.includes('contact-sheet') ? 1 : 0) - (p.path.includes('contact-sheet') ? 1 : 0));
  const texts = files.filter((f) => f.kind === 'text');
  setKids(apprTab, back(), h('h4', { class: 'grp' }, `Paket produksi ${prod}`),
    imgs.length ? h('div', { class: 'gallery' }, imgs.map((f) => h('a', { href: `/api/inspect/image?path=${encodeURIComponent(f.path)}&download=1`, download: '', title: `Unduh ${f.path}${f.path.includes('contact-sheet') ? ' (pratinjau gabungan, bukan untuk diunggah)' : ''}` }, h('img', { loading: 'lazy', src: `/api/inspect/image?path=${encodeURIComponent(f.path)}`, alt: f.path })))) : null,
    texts.length ? h('div', { class: 'files' }, texts.map((f) => fileRow(f))) : h('p', { class: 'hint' }, files.length ? '' : 'Belum ada berkas.'));
}
// Keputusan tetap dijalankan Owner di terminalnya (token owner di .env); UI hanya menyiapkan perintah, tidak pernah memutuskan.
function decisionCard(d) {
  const cmd = (t) => h('div', { class: 'cmd' }, h('code', {}, t), h('button', { type: 'button', class: 'ghost sm', onclick: async (e) => { try { await navigator.clipboard.writeText(t); e.target.textContent = 'tersalin ✔'; } catch { e.target.textContent = 'salin manual'; } } }, 'salin'));
  return h('div', { class: 'card decide' }, h('h4', {}, 'Keputusan Owner'),
    ownerDecisionPanel({ issueId: d.id, cmdFallback: cmd }),
    h('div', { class: 'sub' }, 'Belum pernah menyetel token owner? Jalankan sekali: node scripts/owner-approval.mjs init'));
}
function fileRow(f) {
  const body = h('pre', { class: 'pre', hidden: true });
  const row = h('div', { class: 'file' }, h('button', { type: 'button', class: 'item', onclick: async () => {
    if (!body.hidden) { body.hidden = true; return; }
    body.hidden = false; body.textContent = 'Memuat…';
    const r = await jget(`/api/inspect/file?path=${encodeURIComponent(f.path)}`).catch(() => ({ error: 'gagal' }));
    let txt = r.body ?? r.error ?? 'gagal';
    if (f.path.endsWith('.json')) { try { txt = JSON.stringify(JSON.parse(txt), null, 2); } catch { /* tampilkan apa adanya */ } }
    body.textContent = txt;
  } }, '📄 ', f.path.replace(/^runs\//, ''), h('span', { class: 'sub' }, ` ${(f.size / 1024).toFixed(1)} KB`)), body);
  return row;
}

// ───────── wiring ─────────
addEventListener('office:select', (e) => {
  const d = e.detail ?? {};
  if (d.type === 'agent' && !d.isOwner) { if (d.division === 'mega' || d.division === 'edu' || d.division === 'marketing') state.adiv = d.division; setOpen(true); state.agent = d.name; ls.set('dock.agent', d.name); setTab('agent'); }
  else if (d.type === 'agent' && d.isOwner) { setOpen(true); state.appr = null; setTab('appr'); }
  else if (d.type === 'approvals') { setOpen(true); state.appr = null; setTab('appr'); }
});
setInterval(() => { if (!document.hidden && state.open && state.tab === 'agent' && state.agent) loadAgent(); }, 8000); // memanggil Paperclip: jarang dan hanya saat terlihat
setInterval(() => { if (!document.hidden && state.tab === 'appr' && !state.appr && state.open) loadAppr(); }, 15000);
(async () => { try { const d = await jget('/api/inspect/approvals'); setBadge(d.items.filter((x) => !x.internal).length); } catch { /* badge menyusul */ } })();
setInterval(async () => { if (document.hidden) return; try { const d = await jget('/api/inspect/approvals'); setBadge(d.items.filter((x) => !x.internal).length); } catch { /* abaikan */ } }, 30000);
setOpen(state.open); setTab(['chat', 'agent', 'appr'].includes(state.tab) ? state.tab : 'chat');
