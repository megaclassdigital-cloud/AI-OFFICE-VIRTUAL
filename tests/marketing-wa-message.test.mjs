import { describe, it, expect } from 'vitest';
import { validateWaMessage, needRewrite, applyRewrites, rewriteTask } from '../scripts/marketing/prospects-core.mjs';

const ctx = { nama: 'Klinik Kulit Sehat', temuan: 'situs tidak nyaman dibuka di ponsel dan belum ada booking online' };
const bagus = 'Selamat siang, saya Farrel dari Mega Class Digital. Saya sempat membuka situs Klinik Kulit Sehat di ponsel dan belum menemukan booking online. Kami biasa membuatkan halaman booking yang ringan. Boleh saya kirim contohnya?';

describe('validateWaMessage', () => {
  it('pesan profesional, singkat, sesuai temuan lolos', () => { expect(validateWaMessage(bagus, ctx)).toBeNull(); });
  it('menolak STOP, emoji, tanda seru, tautan, tanpa merek, terlalu panjang/pendek', () => {
    expect(validateWaMessage(bagus + ' Balas STOP kalau tidak berkenan.', ctx)).toMatch(/STOP/);
    expect(validateWaMessage(bagus.replace('?', ' 🙂?'), ctx)).toMatch(/AI/);
    expect(validateWaMessage(bagus.replace('contohnya?', 'contohnya!'), ctx)).toMatch(/AI/);
    expect(validateWaMessage(bagus + ' https://x.id', ctx)).toMatch(/tautan/);
    expect(validateWaMessage(bagus.replace('Mega Class Digital', 'agensi kami'), ctx)).toMatch(/Mega Class Digital/);
    expect(validateWaMessage(bagus + ' '.repeat(2) + 'x'.repeat(200), ctx)).toMatch(/60-320/);
    expect(validateWaMessage('Halo, salam kenal dari Mega Class Digital', ctx)).toMatch(/60-320/);
  });
  it('menolak pesan generik yang tidak menyebut temuan atau nama bisnis', () => {
    const generik = 'Selamat siang, saya Farrel dari Mega Class Digital. Kami membantu bisnis Anda berkembang lebih baik dengan layanan yang sesuai kebutuhan. Boleh kami berbagi informasinya?';
    expect(validateWaMessage(generik, ctx)).toMatch(/disesuaikan/);
  });
  it('menolak pesan yang mirip pesan lain (monoton)', () => {
    expect(validateWaMessage(bagus, { ...ctx, others: [bagus.replace('Selamat siang', 'Selamat pagi')] })).toMatch(/mirip/);
  });
});

describe('tulis ulang pesan lama', () => {
  const lama = { id: 'p1', nama: 'Klinik Kulit Sehat', kategori: 'klinik', kota: 'Tangerang', temuan: ctx.temuan, status: 'siap', pesanPertama: 'Halo! 😊 Kami dari tim digital. Balas STOP kalau tidak berkenan.' };
  const baru = { id: 'p2', nama: 'Bengkel Maju', kategori: 'bengkel', kota: 'Bekasi', temuan: 'belum punya website hanya Instagram', status: 'siap', pesanPertama: 'Selamat pagi, saya Farrel dari Mega Class Digital. Bengkel Maju belum punya website, hanya Instagram, jadi pelanggan baru sulit menemukan jam buka. Boleh saya tunjukkan contoh halaman sederhananya?' };
  it('needRewrite hanya memilih pesan yang tidak lolos', () => { expect(needRewrite([lama, baru]).map((x) => x.id)).toEqual(['p1']); });
  it('applyRewrites menerima yang lolos, menolak yang tidak, menyimpan pesan lama', () => {
    const r = applyRewrites([lama, baru], { rewrites: [{ id: 'p1', pesanPertama: bagus }, { id: 'p2', pesanPertama: 'Halo! 😊' }, { id: 'zzz', pesanPertama: bagus }] });
    expect(r.accepted).toEqual(['p1']); expect(r.rejected.map((x) => x.id)).toEqual(['p2', 'zzz']);
    expect(r.prospects[0]).toMatchObject({ pesanPertama: bagus, pesanLama: lama.pesanPertama }); expect(r.prospects[1].pesanPertama).toBe(baru.pesanPertama);
  });
  it('rewriteTask memuat id, temuan, aturan, dan berkas keluaran', () => {
    const t = rewriteTask({ draftPath: 'X/r.json', items: needRewrite([lama]) });
    expect(t.description).toMatch(/id p1/); expect(t.description).toMatch(/X\/r\.json/); expect(t.description).toMatch(/Mega Class Digital/); expect(t.description).toMatch(/DILARANG/);
  });
});
