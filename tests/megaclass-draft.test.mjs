// Format bersama Scriptwriter <-> Video Editor: skrip sutradara diterjemahkan kode ke draf storyboard yang valid.
import { describe, it, expect } from 'vitest';
import { compileAdegan, draftStoryboard, slot } from '../scripts/megaclass/storyboard-draft.mjs';
import { checkStoryboard, checkAgainstBrief } from '../scripts/megaclass/storyboard-checks.mjs';
import { validate } from '../schemas/validate.mjs';

const meja = { id: 'meja', jenis: 'meja', posisi: 'belakang' };
const scene = (narration, adegan, seconds = 6) => ({ narration, visual: 'adegan 3D sesuai naskah sutradara', seconds, adegan });
const brief = () => ({
  id: 'MC-901', hook: 'Kerja manual terus',
  video: { scenes: [
    scene('Kerja manual terus, kapan selesainya', { set: 'voxel_kantor', konteks: 'Budi kewalahan di meja penuh kertas.', aktor: [{ id: 'budi', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'ketik' }, { a: 'panik' }] }], benda: [meja, { id: 'komp', jenis: 'monitor', pada: 'meja' }, { id: 'kopi', jenis: 'kopi', pada: 'meja' }], efek: [{ jenis: 'kertas', target: 'meja', kapan: 'awal' }, { jenis: 'cahaya' }] }),
    scene('Lalu layar menyala dan semuanya berubah', { set: 'voxel_kantor', konteks: 'Layar menyala, kertas dirapikan otomatis.', kamera: { gaya: 'dorong', fokus: 'komp' }, aktor: [{ id: 'budi', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'berpikir' }] }], benda: [meja, { id: 'komp', jenis: 'monitor', pada: 'meja' }], efek: [{ jenis: 'rapikan', ke: 'meja', kapan: 'tengah' }, { jenis: 'kilat' }] }),
    scene('Tiga agen bekerja berurutan di ruang mesin', { set: 'server_digital', konteks: 'Tiga robot meneruskan data satu ke yang lain.', aktor: [{ id: 'riset', peran: 'robot', posisi: 'kiri', aksi: [{ a: 'diam' }] }, { id: 'tulis', peran: 'robot', posisi: 'tengah', aksi: [{ a: 'ketik' }] }, { id: 'cek', peran: 'robot', posisi: 'kanan', aksi: [{ a: 'tunjuk' }] }], benda: [{ id: 'srv', jenis: 'server', posisi: 'belakang' }], efek: [{ jenis: 'aliran', dari: 'riset', ke: 'tulis', kapan: 'awal' }, { jenis: 'aliran', dari: 'tulis', ke: 'cek', kapan: 'tengah' }] }, 7),
    scene('Follow, like, dan komen: bagian mana yang paling kamu butuhkan?', { set: 'voxel_kantor', konteks: 'Budi merayakan hasil yang rapi.', aktor: [{ id: 'budi', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'jalan', ke: 'kiri' }, { a: 'rayakan' }] }], benda: [meja] }, 7),
  ] },
});

describe('slot dan compileAdegan', () => {
  it('posisi bernama menjadi koordinat; yang tak dikenal null', () => {
    expect(slot('kiri-belakang')).toEqual([-1.8, -3.2]);
    expect(slot('tengah')).toEqual([0, -1.6]);
    expect(slot('di-pojok')).toBeNull();
  });
  it('referensi id yang tidak ada ditolak lewat aturan dunia yang sama dengan storyboard', () => {
    const { errors } = compileAdegan({ set: 'kantor', konteks: 'x', aktor: [{ id: 'a', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'diam' }] }], efek: [{ jenis: 'panah', target: 'tidakada' }] });
    expect(errors.join()).toMatch(/tidakada/);
  });
  it('efek tanpa kelengkapan, jalan tanpa tujuan, dan posisi bentrok ditolak', () => {
    const e = compileAdegan({ set: 'kantor', konteks: 'x', aktor: [{ id: 'a', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'jalan' }] }, { id: 'b', peran: 'wanita', posisi: 'tengah', aksi: [{ a: 'diam' }] }], efek: [{ jenis: 'aliran', dari: 'a' }, { jenis: 'panah' }] }).errors.join();
    expect(e).toMatch(/aksi jalan butuh/); expect(e).toMatch(/posisi sama/); expect(e).toMatch(/aliran butuh dari dan ke/); expect(e).toMatch(/panah butuh target/);
  });
  it('benda butuh posisi atau pada', () => {
    expect(compileAdegan({ set: 'kantor', konteks: 'x', aktor: [{ id: 'a', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'diam' }] }], benda: [{ id: 'm', jenis: 'meja' }] }).errors.join()).toMatch(/butuh posisi atau pada/);
  });
});

describe('draf storyboard dari brief', () => {
  it('brief sehat menghasilkan draf yang lolos skema dan seluruh pemeriksa storyboard', () => {
    const b = brief(); const d = draftStoryboard(b);
    expect(d.errors).toEqual([]);
    expect(validate('megaclass-storyboard', d.storyboard).ok).toBe(true);
    const r = checkStoryboard(d.storyboard, b);
    expect(r.errors).toEqual([]);
    expect(checkAgainstBrief(d.storyboard, b)).toEqual([]);
  });
  it('detik mengikuti waktu baca narasi (tidak pernah di bawah kebutuhan)', () => {
    const b = brief(); b.video.scenes[0].seconds = 3; const d = draftStoryboard(b);
    const words = b.video.scenes[0].narration.split(/\s+/).length;
    expect(d.storyboard.scenes[0].seconds).toBeGreaterThanOrEqual(Math.ceil(0.5 + 0.3 * words));
  });
  it('durasi total di luar 20-60 dilaporkan ke Scriptwriter', () => {
    const b = brief(); b.video.scenes = b.video.scenes.slice(0, 2);
    expect(draftStoryboard(b).errors.join()).toMatch(/durasi video/);
  });
});

describe('Video Editor harus setia pada skrip (checkAgainstBrief)', () => {
  const base = () => { const b = brief(); return { b, sb: draftStoryboard(b).storyboard }; };
  it('mengubah caption, set, aktor, aksi, benda, atau efek ditolak', () => {
    const { b, sb } = base();
    sb.scenes[0].caption = 'Narasi lain yang ditulis editor';
    sb.scenes[1].data.set = 'kantor';
    sb.scenes[2].data.aktor.pop();
    sb.scenes[3].data.aktor[0].aksi.reverse();
    sb.scenes[0].data.benda.pop();
    sb.scenes[1].data.efek.pop();
    const e = checkAgainstBrief(sb, b).join('\n');
    expect(e).toMatch(/caption harus sama persis/); expect(e).toMatch(/set harus/); expect(e).toMatch(/jumlah aktor/); expect(e).toMatch(/aksi aktor/); expect(e).toMatch(/benda harus persis/); expect(e).toMatch(/efek harus persis/);
  });
  it('mengatur kamera, waktu, sfx, dan musik tetap boleh', () => {
    const { b, sb } = base();
    sb.scenes[0].data.cam = { mode: 'orbit', jarak: 8, dari: 10, ke: 40, tinggi: 3 };
    sb.scenes[0].sfx = [{ name: 'whoosh', at: 0 }];
    sb.scenes[1].transition = 'flash';
    expect(checkAgainstBrief(sb, b)).toEqual([]);
  });
});
