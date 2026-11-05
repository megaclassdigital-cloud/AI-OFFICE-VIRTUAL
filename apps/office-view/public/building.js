// building.js — konsep "apartemen": satu gedung, tiap kamar satu kantor.
// Kamar 1 = EdukasiAI (denah hidup yang sudah ada). Kamar 2 = Mega Class Digital (sedang dibangun, TIDAK ada data palsu).
const ROOMS = [
  { id: 'edukasiai', no: 1, name: 'EdukasiAI', note: 'Pasar Indonesia · aktif' },
  { id: 'megaclass', no: 2, name: 'Mega Class Digital', note: 'Pasar luar negeri · sedang dibangun' },
];
const LS = 'aao.room';
const get = () => { try { return localStorage.getItem(LS); } catch { return null; } };
const set = (v) => { try { localStorage.setItem(LS, v); } catch { /* penyimpanan tidak tersedia */ } };

const bar = document.getElementById('bar');
const stage = document.getElementById('stage');
const nav = document.createElement('nav');
nav.id = 'rooms';
nav.setAttribute('aria-label', 'Pilih kamar di gedung');
nav.innerHTML = '<span class="bldg" title="Gedung AI Agent Office">🏢 Gedung</span>' + ROOMS.map((r) => `<button type="button" data-room="${r.id}" title="${r.note}"><i>Kamar ${r.no}</i> ${r.name}${r.id === 'megaclass' ? ' <em>🚧</em>' : ''}</button>`).join('');
bar.insertBefore(nav, bar.querySelector('.mode'));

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
    <ul class="plan">
      <li data-s="todo"><b>Ruang kerja terisolasi</b><span>Folder, memori, dan aturan sendiri; tidak membaca atau menulis data EdukasiAI.</span></li>
      <li data-s="todo"><b>Brand kit &amp; aturan konten</b><span>Bahasa Inggris, angle dan CTA sendiri. Dimulai setelah EdukasiAI terbukti memberi engagement.</span></li>
      <li data-s="todo"><b>Pipeline konten</b><span>Memakai mesin yang sama (Researcher, Verifier, Copywriter, Designer, QA) dengan konfigurasi terpisah.</span></li>
      <li data-s="lock"><b>Posting</b><span>Tidak ada posting otomatis. Setiap konten tetap menunggu persetujuan owner.</span></li>
    </ul>
    <p class="foot">Keputusan arsitektur: ADR-0006 (brand kedua ditunda sampai engagement EdukasiAI terukur). Panel ini diperbarui saat pembangunan benar-benar dimulai.</p>
  </div>`;
stage.appendChild(site);

function show(id) {
  const room = ROOMS.some((r) => r.id === id) ? id : 'edukasiai';
  const mega = room === 'megaclass';
  site.hidden = !mega;
  document.body.classList.toggle('room-mega', mega);
  for (const b of nav.querySelectorAll('button')) { const on = b.dataset.room === room; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  document.title = `AI Agent Office · ${mega ? 'Mega Class Digital (dibangun)' : 'EdukasiAI'}`;
  set(room);
}
nav.addEventListener('click', (e) => { const b = e.target.closest('button[data-room]'); if (b) show(b.dataset.room); });
show(get());
