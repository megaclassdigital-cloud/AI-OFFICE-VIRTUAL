// building.js — navigasi ruang. Dunia hanya satu (office.js); tombol ini cuma menerbangkan kamera: Gedung (zoom-out, default) / Kantor EdukasiAI / Mega Class / Ruang Meeting. Kartu profil + logo kantor tampil di ruang edu dan mega.
// Ringan: tanpa canvas sendiri, tanpa polling. Panel Mega Class hanya teks statis (tidak ada data hidup untuk ruang ini).
const VIEWS = [
  { id: 'all', label: '🏢 Gedung' },
  { id: 'edu', label: 'EdukasiAI' },
  { id: 'mega', label: 'Mega Class' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'lounge', label: 'Meeting' },
  { id: 'studio', label: '🎬 Studio' },
];
const bar = document.getElementById('bar');
const stage = document.getElementById('stage');

const nav = document.createElement('nav');
nav.id = 'rooms';
nav.setAttribute('aria-label', 'Pilih ruang');
nav.innerHTML = VIEWS.map((v) => `<button type="button" data-room="${v.id}">${v.label}</button>`).join('');
bar.insertBefore(nav, bar.querySelector('.mode'));

// Identitas kantor: logo + profil singkat per ruang (seperti profil perusahaan). Teks statis; tidak ada data hidup.
const PROFILES = {
  edu: { logo: '/assets/logo/edukasiai.png', name: 'EdukasiAI', tag: 'Media edukasi dan berita AI', rows: ['Carousel berita AI (Instagram, TikTok)', 'Pipeline: Researcher, Verifier, Copywriter, Designer, QA', 'Semua posting menunggu persetujuan owner'] },
  mega: { logo: '/assets/logo/megaclass.png', name: 'Mega Class Digital', tag: 'Jasa pembuatan website dan software', rows: ['Pasar Indonesia, bahasa Indonesia, persona profesional', 'Instagram + TikTok: video faceless dan desain tunggal, 4 posting per minggu', 'Konten terencana TOFU/MOFU/BOFU, uji audiens, lead dicatat owner', 'Tim: Manager, Researcher, Scriptwriter, Designer, Video Editor, QA (Paperclip, company MEG) + Admin Publikasi (kode) dan OB kebersihan (kode)'] },
};
const site = document.createElement('aside');
site.id = 'megaplan';
site.hidden = true;
stage.appendChild(site);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function card(room) {
  const p = PROFILES[room];
  site.hidden = !p;
  if (!p) return;
  site.setAttribute('aria-label', 'Profil kantor ' + p.name);
  site.innerHTML = '<div class="prof"><img class="plogo" src="' + p.logo + '" alt="Logo ' + esc(p.name) + '" width="64" height="64"><div><b>' + esc(p.name) + '</b><span class="ptag">' + esc(p.tag) + '</span></div></div><ul>' + p.rows.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>';
}
// Logo kantor di header: ruang EdukasiAI / Mega Class menampilkan logonya; Gedung dan Meeting menampilkan keduanya.
const brand = document.querySelector('.brandline');
const logos = document.createElement('span');
logos.id = 'hlogos';
brand?.parentNode.insertBefore(logos, brand);
function headerLogos(room) {
  const ids = room === 'edu' ? ['edu'] : room === 'mega' ? ['mega'] : ['edu', 'mega'];
  logos.innerHTML = ids.map((id) => '<img src="' + PROFILES[id].logo + '" alt="' + esc(PROFILES[id].name) + '" title="' + esc(PROFILES[id].name) + '" width="28" height="28">').join('');
}

function mark(room) {
  for (const b of nav.querySelectorAll('button')) b.classList.toggle('on', b.dataset.room === room);
  card(room);
  headerLogos(room);
}
nav.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-room]');
  if (b) window.__office?.flyToRoom(b.dataset.room);
});
addEventListener('office:focus', (e) => mark(e.detail?.room ?? 'all'));
mark('all');
