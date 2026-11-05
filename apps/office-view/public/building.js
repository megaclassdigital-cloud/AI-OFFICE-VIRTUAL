// building.js — navigasi ruang. Dunia hanya satu (office.js); tombol ini cuma menerbangkan kamera: Gedung (zoom-out, default) / Kantor EdukasiAI / Mega Class / Ruang Meeting.
// Ringan: tanpa canvas sendiri, tanpa polling. Panel Mega Class hanya teks statis (tidak ada data hidup untuk ruang ini).
const VIEWS = [
  { id: 'all', label: '🏢 Gedung' },
  { id: 'edu', label: 'EdukasiAI' },
  { id: 'mega', label: 'Mega Class 🚧' },
  { id: 'lounge', label: 'Meeting' },
];
const bar = document.getElementById('bar');
const stage = document.getElementById('stage');

const nav = document.createElement('nav');
nav.id = 'rooms';
nav.setAttribute('aria-label', 'Pilih ruang');
nav.innerHTML = VIEWS.map((v) => `<button type="button" data-room="${v.id}">${v.label}</button>`).join('');
bar.insertBefore(nav, bar.querySelector('.mode'));

const site = document.createElement('aside');
site.id = 'megaplan';
site.hidden = true;
site.setAttribute('aria-label', 'Mega Class Digital, sedang dibangun');
site.innerHTML = `
  <b>Mega Class Digital · sedang dibangun</b>
  <p>Kantor kedua: pasar luar negeri (bahasa Inggris), terpisah dari EdukasiAI. Belum ada agent, jadi belum ada data hidup.</p>
  <ul><li>Ruang kerja, memori, aturan sendiri</li><li>Brand kit &amp; aturan konten sendiri</li><li>Mesin pipeline yang sama</li><li>Tanpa posting otomatis; tetap menunggu owner</li></ul>`;
stage.appendChild(site);

function mark(room) {
  for (const b of nav.querySelectorAll('button')) b.classList.toggle('on', b.dataset.room === room);
  site.hidden = room !== 'mega';
}
nav.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-room]');
  if (b) window.__office?.flyToRoom(b.dataset.room);
});
addEventListener('office:focus', (e) => mark(e.detail?.room ?? 'all'));
mark('all');
