// building.js — navigasi ruang. Dunia hanya satu (office.js); tombol ini cuma menerbangkan kamera: Gedung (zoom-out, default) / Kantor EdukasiAI / Mega Class / Ruang Meeting. Kartu profil + logo kantor tampil di ruang edu dan mega.
// Ringan: tanpa canvas sendiri, tanpa polling. Panel Mega Class hanya teks statis (tidak ada data hidup untuk ruang ini).
// Dua lantai: Lantai 1 = EdukasiAI, Mega Class, Meeting, Studio; Lantai 2 = tim Marketing (kantor, strategi, pantry, klien).
// Tombol lantai menerbangkan kamera ke lantai itu; daftar ruang di bawahnya mengikuti lantai aktif.
const VIEWS = [
  { id: 'all', label: '🏢 Gedung', floor: 1 },
  { id: 'edu', label: 'EdukasiAI', floor: 1 },
  { id: 'mega', label: 'Mega Class', floor: 1 },
  { id: 'lounge', label: 'Meeting', floor: 1 },
  { id: 'studio', label: '🎬 Studio', floor: 1 },
  { id: 'all', label: '🏢 Lantai 2', floor: 2 },
  { id: 'marketing', label: 'Marketing', floor: 2 },
  { id: 'mkwar', label: 'Strategi', floor: 2 },
  { id: 'mklounge', label: 'Pantry', floor: 2 },
  { id: 'mkclient', label: 'Klien', floor: 2 },
];
let floor = 1;
const bar = document.getElementById('bar');
const stage = document.getElementById('stage');

const nav = document.createElement('nav');
nav.id = 'rooms';
nav.setAttribute('aria-label', 'Pilih ruang');
const floors = document.createElement('nav');
floors.id = 'floors';
floors.setAttribute('aria-label', 'Pilih lantai');
floors.innerHTML = '<button type="button" data-floor="1">Lantai 1</button><button type="button" data-floor="2">Lantai 2</button>';
bar.insertBefore(floors, bar.querySelector('.mode'));
bar.insertBefore(nav, bar.querySelector('.mode'));
const renderNav = () => {
  nav.innerHTML = VIEWS.filter((v) => v.floor === floor).map((v) => `<button type="button" data-room="${v.id}" data-floor="${v.floor}">${v.label}</button>`).join('');
  for (const b of floors.querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.floor) === floor);
};
renderNav();

// Identitas kantor: logo + profil singkat per ruang (seperti profil perusahaan). Teks statis; tidak ada data hidup.
const PROFILES = {
  edu: { logo: '/assets/logo/edukasiai.png', name: 'EdukasiAI', tag: 'Media edukasi dan berita AI', rows: ['Carousel berita AI (Instagram, TikTok)', 'Pipeline: Researcher, Verifier, Copywriter, Designer, QA', 'Semua posting menunggu persetujuan owner'] },
  marketing: { logo: '/assets/logo/megaclass.png', name: 'Marketing Mega Class', tag: 'Artikel SEO dan cold reach (lantai 2)', rows: ['Artikel: riset, tulis, verifikasi, kirim sebagai review', 'Cold reach: prospek dari email, LinkedIn, Maps dan WhatsApp', 'Tidak ada yang terbit tanpa persetujuan owner'] },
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
  const ids = room === 'edu' ? ['edu'] : ['mega', 'marketing'].includes(room) || String(room).startsWith('mk') ? ['mega'] : ['edu', 'mega'];
  logos.innerHTML = ids.map((id) => '<img src="' + PROFILES[id].logo + '" alt="' + esc(PROFILES[id].name) + '" title="' + esc(PROFILES[id].name) + '" width="28" height="28">').join('');
}

function mark(room) {
  const f = VIEWS.find((v) => v.id === room && room !== 'all')?.floor;
  if (f && f !== floor) { floor = f; renderNav(); }
  for (const b of nav.querySelectorAll('button')) b.classList.toggle('on', b.dataset.room === room && (room !== 'all' || Number(b.dataset.floor) === floor));
  card(room);
  headerLogos(room);
}
nav.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-room]');
  if (!b) return;
  window.__office?.flyToRoom(b.dataset.room === 'all' ? 'floor' + b.dataset.floor : b.dataset.room);
});
floors.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-floor]');
  if (b) window.__office?.flyToRoom('floor' + b.dataset.floor);
});
addEventListener('office:floor', (e) => { const f = e.detail?.floor; if (f && f !== floor) { floor = f; renderNav(); } });
addEventListener('office:focus', (e) => mark(e.detail?.room ?? 'all'));
mark('all');
