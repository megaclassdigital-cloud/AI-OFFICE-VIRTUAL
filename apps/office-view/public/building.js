// building.js — gedung "apartemen": denah kamar berdampingan sesuai sketsa owner.
// Tampilan awal = Gedung (Kamar 1 EdukasiAI, lorong, Kamar 2 Mega Class Digital, ruang meeting/istirahat). Klik kamar = masuk.
// Data agen NYATA dari /api/snapshot; Kamar 2 tidak punya agen, jadi tidak ada data palsu.
const VIEWS = [
  { id: 'gedung', label: '🏢 Gedung' },
  { id: 'edukasiai', label: 'Kamar 1 · EdukasiAI' },
  { id: 'megaclass', label: 'Kamar 2 · Mega Class Digital 🚧' },
];
const LS = 'aao.room';
const get = () => { try { return localStorage.getItem(LS); } catch { return null; } };
const set = (v) => { try { localStorage.setItem(LS, v); } catch { /* penyimpanan tidak tersedia */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const bar = document.getElementById('bar');
const stage = document.getElementById('stage');

const nav = document.createElement('nav');
nav.id = 'rooms';
nav.setAttribute('aria-label', 'Pilih tampilan gedung');
nav.innerHTML = VIEWS.map((v) => `<button type="button" data-room="${v.id}">${v.label}</button>`).join('');
bar.insertBefore(nav, bar.querySelector('.mode'));

// ───── Gedung (denah sesuai sketsa) ─────
const bld = document.createElement('section');
bld.id = 'gedung';
bld.hidden = true;
bld.setAttribute('aria-label', 'Denah gedung AI Agent Office');
bld.innerHTML = `
  <div class="plan">
    <button type="button" class="room r1" data-go="edukasiai" aria-label="Masuk Kamar 1 EdukasiAI">
      <h2>EdukasiAI</h2><p class="sub">Kamar 1 · pasar Indonesia · <b>aktif</b></p>
      <div class="chips" id="chipsEdu"><span class="none">memuat data agen…</span></div>
      <p class="meta" id="metaEdu"></p>
    </button>
    <div class="hall" aria-hidden="true"><span>lorong</span></div>
    <button type="button" class="room r2" data-go="megaclass" aria-label="Masuk Kamar 2 Mega Class Digital (sedang dibangun)">
      <h2>Mega Class Digital</h2><p class="sub">Kamar 2 · pasar luar negeri</p>
      <p class="wip"><span class="tape"></span>SEDANG DIBANGUN<span class="tape"></span></p>
      <p class="meta">Belum ada agen. Klik untuk melihat rencana.</p>
    </button>
    <div class="stem" aria-hidden="true"></div>
    <div class="room lounge">
      <h2>Ruang meeting / istirahat</h2>
      <div class="table"><span>Meja<br>rapat</span></div>
      <div class="desk d1"></div><div class="desk d2"></div><div class="desk d3"></div><div class="desk d4"></div>
      <div class="seats" id="chipsLounge"></div>
      <p class="meta" id="metaLounge"></p>
    </div>
  </div>`;
stage.appendChild(bld);

// ───── Kamar 2 (sedang dibangun) ─────
const site = document.createElement('section');
site.id = 'megaclass';
site.hidden = true;
site.setAttribute('aria-label', 'Kamar 2: Mega Class Digital, sedang dibangun');
site.innerHTML = `
  <div class="plate">
    <div class="door">KAMAR 2</div>
    <h2>Mega Class Digital</h2>
    <p class="state"><span class="tape"></span>SEDANG DIBANGUN<span class="tape"></span></p>
    <p class="lead">Kantor kedua di gedung ini: pasar luar negeri (bahasa Inggris), terpisah dari EdukasiAI. Belum ada agen yang bekerja di sini, jadi belum ada data hidup yang ditampilkan.</p>
    <ul class="plan2">
      <li data-s="todo"><b>Ruang kerja terisolasi</b><span>Folder, memori, dan aturan sendiri; tidak membaca atau menulis data EdukasiAI.</span></li>
      <li data-s="todo"><b>Brand kit &amp; aturan konten</b><span>Bahasa Inggris, angle dan CTA sendiri. Dimulai setelah EdukasiAI terbukti memberi engagement.</span></li>
      <li data-s="todo"><b>Pipeline konten</b><span>Memakai mesin yang sama (Researcher, Verifier, Copywriter, Designer, QA) dengan konfigurasi terpisah.</span></li>
      <li data-s="lock"><b>Posting</b><span>Tidak ada posting otomatis. Setiap konten tetap menunggu persetujuan owner.</span></li>
    </ul>
    <p class="foot">Keputusan arsitektur: ADR-0006 (brand kedua ditunda sampai engagement EdukasiAI terukur).</p>
  </div>`;
stage.appendChild(site);

// ───── Data live ─────
const STATE = { working: ['bekerja', 'work'], idle: ['istirahat', 'idle'], alert: ['butuh manusia', 'alert'], paused: ['dijeda', 'pause'], error: ['error', 'alert'] };
const ICON = { researcher: '🔎', verifier: '✅', general: '✍️', designer: '🎨', qa: '🧪', pm: '🧭' };
const short = (t, n = 38) => { const s = String(t ?? '').replace(/^EDU-\d+\s*·\s*/, '').replace(/\(\d\d:\d\d:\d\d\):?\s*/, ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Avatar agen tampak dari atas: lingkaran beremoji peran, nama, dan aktivitas (tiket + judul ringkas).
const chip = (a, style = '') => {
  const [txt, cls] = STATE[a.state] ?? [a.state ?? '?', 'idle'];
  const act = a.issue?.identifier ? `${a.issue.identifier} · ${short(a.issue.title)}` : txt;
  return `<div class="pawn ${cls}" style="${style}" title="${esc(a.name + ' — ' + act)}"><div class="av">${ICON[a.role] ?? '🤖'}</div><b>${esc(a.name)}</b><small>${esc(act)}</small></div>`;
};
// Agen istirahat duduk melingkar di sekitar meja rapat (posisi dihitung dari sudut).
const seat = (a, i, n) => { const ang = (-90 + (360 / Math.max(n, 1)) * i) * Math.PI / 180; return chip(a, `left:${(50 + 20 * Math.cos(ang)).toFixed(1)}%;top:${(46 + 30 * Math.sin(ang)).toFixed(1)}%`); };
async function refresh(force = false) {
  if (bld.hidden || (document.hidden && !force)) return; // ringan: tidak polling saat denah tersembunyi atau tab tidak aktif
  try {
    const r = await fetch('/api/snapshot', { cache: 'no-store' });
    const s = await r.json();
    const agents = new Map();
    let owner = null;
    for (const e of s.events ?? []) {
      if (e.type === 'agent.state') agents.set(e.agentId ?? e.name, e);
      if (e.type === 'owner.queue') owner = e;
    }
    const list = [...agents.values()];
    const away = list.filter((a) => a.state === 'idle');
    const desk = list.filter((a) => a.state !== 'idle');
    document.getElementById('chipsEdu').innerHTML = desk.length ? desk.map((a) => chip(a)).join('') : '<span class="none">semua agen sedang istirahat</span>';
    document.getElementById('metaEdu').textContent = `${desk.length} di meja · ${owner?.count ?? 0} menunggu keputusan owner${s.connected ? '' : ' · Paperclip tidak terhubung'}`;
    document.getElementById('chipsLounge').innerHTML = away.map((a, i) => seat(a, i, away.length)).join('');
    document.getElementById('metaLounge').textContent = (away.length ? `${away.length} agen istirahat · ` : '') + 'Product Manager: belum ada (direncanakan)';
  } catch { document.getElementById('metaEdu').textContent = 'data agen tidak terbaca'; }
}
setInterval(refresh, 5000);

function show(id) {
  const view = VIEWS.some((v) => v.id === id) ? id : 'gedung';
  bld.hidden = view !== 'gedung';
  site.hidden = view !== 'megaclass';
  document.body.classList.toggle('room-mega', view === 'megaclass');
  document.body.classList.toggle('room-gedung', view === 'gedung');
  for (const b of nav.querySelectorAll('button')) { const on = b.dataset.room === view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  document.title = 'AI Agent Office · ' + VIEWS.find((v) => v.id === view).label.replace(/[🏢🚧]/gu, '').trim();
  set(view);
  if (view === 'gedung') refresh(true);
}
nav.addEventListener('click', (e) => { const b = e.target.closest('button[data-room]'); if (b) show(b.dataset.room); });
bld.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) show(b.dataset.go); });
show(get() ?? 'gedung');
