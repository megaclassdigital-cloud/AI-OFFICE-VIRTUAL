import { describe, it, expect } from 'vitest';
import { validateWaMessage, needRewrite, applyRewrites, rewriteTask, cleanWaText } from '../scripts/marketing/prospects-core.mjs';

const ctx = { nama: 'Klinik Kulit Sehat', temuan: 'situs tidak nyaman dibuka di ponsel dan belum ada booking online' };
const bagus = 'Siang Pak, saya Farrel dari Mega Class Digital. Saya cek Klinik Kulit Sehat di ponsel, halamannya lambat dibuka dan belum ada booking online. Sekarang pasien yang mau janji temu dijawab lewat WhatsApp satu per satu ya?';

describe('validateWaMessage', () => {
  it('pesan profesional, singkat, sesuai temuan lolos', () => { expect(validateWaMessage(bagus, ctx)).toBeNull(); });
  it('menolak STOP, emoji, tanda seru, tautan, tanpa merek, terlalu panjang/pendek', () => {
    expect(validateWaMessage(bagus + ' Balas STOP kalau tidak berkenan.', ctx)).toMatch(/STOP/);
    expect(validateWaMessage(bagus.replace('ya?', 'ya 🙂?'), ctx)).toMatch(/AI/);
    expect(validateWaMessage(bagus.replace('lambat', 'lambat!'), ctx)).toMatch(/AI/);
    expect(validateWaMessage(bagus + ' https://x.id', ctx)).toMatch(/tautan/);
    expect(validateWaMessage(bagus.replace('Mega Class Digital', 'agensi kami'), ctx)).toMatch(/Mega Class Digital/);
    expect(validateWaMessage(bagus + ' '.repeat(2) + 'x'.repeat(200), ctx)).toMatch(/60-320/);
    expect(validateWaMessage('Halo, salam kenal dari Mega Class Digital', ctx)).toMatch(/60-320/);
  });
  it('menolak pesan generik yang tidak menyebut temuan atau nama bisnis', () => {
    const generik = 'Selamat siang, saya Farrel dari Mega Class Digital. Kami membantu bisnis Anda berkembang lebih baik dengan layanan yang sesuai kebutuhan. Boleh kami berbagi informasinya?';
    expect(validateWaMessage(generik, ctx)).toMatch(/disesuaikan/);
  });
  it('menolak nada chatbot, pujian, jargon, tanpa pengirim, dan pertanyaan ganda', () => {
    expect(validateWaMessage(bagus.replace('Sekarang pasien yang mau janji temu dijawab lewat WhatsApp satu per satu ya?', 'Mau saya bantu bikin booking online?'), ctx)).toMatch(/chatbot/);
    expect(validateWaMessage(bagus.replace('lambat dibuka', 'lambat dibuka tapi desainnya keren banget'), ctx)).toMatch(/pujian/);
    expect(validateWaMessage(bagus.replace('booking online', 'conversion'), ctx)).toMatch(/jargon/);
    expect(validateWaMessage(bagus.replace('Farrel', 'tim kami'), ctx)).toMatch(/pengirim/);
    expect(validateWaMessage(bagus.replace('lambat dibuka', 'lambat dibuka?'), ctx)).toMatch(/SATU pertanyaan/);
    expect(validateWaMessage(bagus.replace('Siang Pak, saya Farrel', 'Farrel'), ctx)).toMatch(/salam waktu/);
    expect(validateWaMessage('Siang Pak, saya Farrel dari Mega Class Digital. Klinik Kulit Sehat belum punya booking online di ponsel. Saya bisa bantu bikin halaman booking. Mau lihat contohnya?', ctx)).toMatch(/chatbot/); // pesan lama versi tulis-ulang pertama
  });
  it('menolak pesan yang mirip pesan lain (monoton)', () => {
    expect(validateWaMessage(bagus, { ...ctx, others: [bagus.replace('Selamat siang', 'Selamat pagi')] })).toMatch(/mirip/);
  });
});

describe('tulis ulang pesan lama', () => {
  const lama = { id: 'p1', nama: 'Klinik Kulit Sehat', kategori: 'klinik', kota: 'Tangerang', temuan: ctx.temuan, status: 'siap', pesanPertama: 'Halo! 😊 Kami dari tim digital. Balas STOP kalau tidak berkenan.' };
  const baru = { id: 'p2', nama: 'Bengkel Maju', kategori: 'bengkel', kota: 'Bekasi', temuan: 'belum punya website hanya Instagram', status: 'siap', pesanPertama: 'Selamat pagi, saya Farrel dari Mega Class Digital. Bengkel Maju belum punya website, hanya Instagram, jadi pelanggan baru sulit menemukan jam buka. Sekarang jam buka dan alamat bengkel ditanyakan lewat chat satu per satu ya?' };
  it('needRewrite hanya memilih pesan yang tidak lolos', () => { expect(needRewrite([lama, baru]).map((x) => x.id)).toEqual(['p1']); });
  it('applyRewrites menerima yang lolos, menolak yang tidak, menyimpan pesan lama', () => {
    const r = applyRewrites([lama, baru], { rewrites: [{ id: 'p1', pesanPertama: bagus }, { id: 'p2', pesanPertama: 'Halo! 😊' }, { id: 'zzz', pesanPertama: bagus }] });
    expect(r.accepted).toEqual(['p1']); expect(r.rejected.map((x) => x.id)).toEqual(['p2', 'zzz']);
    expect(r.prospects[0]).toMatchObject({ pesanPertama: cleanWaText(bagus), pesanLama: lama.pesanPertama }); expect(r.prospects[0].pesanPertama).toMatch(/^Selamat siang Bapak\/Ibu, saya Farrel dari Mega Class Digital/); expect(r.prospects[1].pesanPertama).toBe(baru.pesanPertama);
  });
  it('rewriteTask memuat id, temuan, aturan, dan berkas keluaran', () => {
    const t = rewriteTask({ draftPath: 'X/r.json', items: needRewrite([lama]) });
    expect(t.description).toMatch(/id p1/); expect(t.description).toMatch(/X\/r\.json/); expect(t.description).toMatch(/Mega Class Digital/); expect(t.description).toMatch(/ATURAN KERAS/);
  });
});

describe('cleanWaText', () => {
  it('menyeragamkan salam tanpa menebak gender dan membersihkan tanda baca AI', () => {
    expect(cleanWaText('Siang Pak, saya Farrel dari Mega Class Digital.')).toBe('Selamat siang Bapak/Ibu, saya Farrel dari Mega Class Digital.');
    expect(cleanWaText('Pak, saya Farrel dari Mega Class Digital.')).toMatch(/^Selamat siang Bapak\/Ibu, saya Farrel/);
    expect(cleanWaText('Halo! Farrel dari Mega Class Digital — cek situs Anda!')).toBe('Selamat siang Bapak/Ibu, saya Farrel dari Mega Class Digital, cek situs Anda.');
    expect(cleanWaText('Selamat sore Bu, saya Farrel.')).toBe('Selamat siang Bapak/Ibu, saya Farrel.');
  });
});
