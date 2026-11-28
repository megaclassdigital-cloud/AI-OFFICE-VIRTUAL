import { describe, it, expect } from 'vitest';
import { validateWaMessage, needRewrite, applyRewrites, rewriteTask, cleanWaText } from '../scripts/marketing/prospects-core.mjs';

const ctx = { nama: 'Klinik Kulit Sehat', temuan: 'janji temu pasien diatur lewat WhatsApp di halaman klinik' };
const buat = (lihat = 'janji temu diatur lewat WhatsApp', tanya = 'Kalau berkenan, boleh saya kirimkan contoh tampilannya?') => `Selamat siang Bapak/Ibu, perkenalkan saya Farrel dari Mega Class Digital. Mohon maaf mengganggu waktunya. Kami membantu klinik membuat website dengan booking online. Saya sempat membuka halaman Klinik Kulit Sehat dan melihat ${lihat}. ${tanya} Jika belum diperlukan, tidak apa-apa.`;
const bagus = buat();

describe('validateWaMessage', () => {
  it('pesan sopan dengan perkenalan, maaf, izin, dan ruang menolak lolos', () => { expect(validateWaMessage(bagus, ctx)).toBeNull(); });
  it('menolak STOP, emoji, tanda seru, tautan, tanpa merek, terlalu panjang/pendek', () => {
    expect(validateWaMessage(bagus + ' Balas STOP bila perlu.', ctx)).toMatch(/STOP/);
    expect(validateWaMessage(bagus.replace('waktunya', 'waktunya 🙂'), ctx)).toMatch(/AI/);
    expect(validateWaMessage(bagus.replace('apa-apa.', 'apa-apa!'), ctx)).toMatch(/AI/);
    expect(validateWaMessage(bagus + ' https://x.id', ctx)).toMatch(/tautan/);
    expect(validateWaMessage(bagus.replace('Mega Class Digital', 'agensi kami'), ctx)).toMatch(/Mega Class Digital/);
    expect(validateWaMessage(bagus + ' ' + 'x'.repeat(200), ctx)).toMatch(/200-450/);
    expect(validateWaMessage('Halo dari Mega Class Digital', ctx)).toMatch(/200-450/);
  });
  it('wajib sopan: maaf, apa yang dikerjakan, minta izin, ruang menolak', () => {
    expect(validateWaMessage(bagus.replace('Mohon maaf mengganggu waktunya. ', ''), ctx)).toMatch(/maaf/);
    expect(validateWaMessage(bagus.replace('Kami membantu klinik', 'Kami hadir untuk klinik'), ctx)).toMatch(/kami kerjakan/);
    expect(validateWaMessage(buat(undefined, 'Apakah pasien biasanya menunggu lama?'), ctx)).toMatch(/izin/);
    expect(validateWaMessage(bagus.replace('Jika belum diperlukan, tidak apa-apa.', 'Saya tunggu kabarnya.'), ctx)).toMatch(/menolak/);
  });
  it('pengamatan harus netral dan sesuai temuan', () => {
    expect(validateWaMessage(buat('pasien masih dijawab satu per satu'), ctx)).toMatch(/netral/);
    expect(validateWaMessage(buat('belum ada booking online'), ctx)).toMatch(/netral/);
    expect(validateWaMessage(buat('daftar harga ditampilkan').replace('halaman Klinik Kulit Sehat', 'halamannya'), ctx)).toMatch(/disesuaikan/);
  });
  it('menolak nada chatbot, pujian, jargon, tanpa pengirim, dan pertanyaan ganda', () => {
    expect(validateWaMessage(bagus.replace('boleh saya kirimkan', 'mau saya bantu kirimkan'), ctx)).toMatch(/chatbot/);
    expect(validateWaMessage(buat('desainnya keren'), ctx)).toMatch(/pujian/);
    expect(validateWaMessage(bagus.replace('booking online', 'conversion'), ctx)).toMatch(/jargon/);
    expect(validateWaMessage(bagus.replace('Farrel', 'tim kami'), ctx)).toMatch(/pengirim/);
    expect(validateWaMessage(bagus.replace('waktunya.', 'waktunya?'), ctx)).toMatch(/SATU pertanyaan/);
    expect(validateWaMessage(bagus.replace('Selamat siang Bapak/Ibu, ', ''), ctx)).toMatch(/salam waktu/);
  });
  it('menolak pengamatan yang sama dengan pesan lain; bingkai sopan yang sama diperbolehkan', () => {
    expect(validateWaMessage(bagus, { ...ctx, others: [bagus.replace('Selamat siang', 'Selamat pagi')] })).toMatch(/mirip/);
    expect(validateWaMessage(bagus, { ...ctx, others: [buat('jam praktik dokter ditampilkan di Instagram').replace('Klinik Kulit Sehat', 'Klinik Gigi Ceria')] })).toBeNull();
  });
});

describe('tulis ulang pesan lama', () => {
  const lama = { id: 'p1', nama: 'Klinik Kulit Sehat', kategori: 'klinik', kota: 'Tangerang', temuan: ctx.temuan, status: 'siap', pesanPertama: 'Selamat siang Bapak/Ibu, saya Farrel dari Mega Class Digital. Klinik Kulit Sehat belum punya booking online. Apakah pasien dijawab satu per satu?' };
  const baru = { id: 'p2', nama: 'Bengkel Maju', kategori: 'bengkel', kota: 'Bekasi', temuan: 'jam buka bengkel dibagikan lewat Instagram', status: 'siap', pesanPertama: 'Selamat siang Bapak/Ibu, perkenalkan saya Farrel dari Mega Class Digital. Mohon maaf mengganggu waktunya. Kami membantu bengkel membuat website usaha. Saya sempat melihat Instagram Bengkel Maju yang membagikan jam buka bengkel. Kalau berkenan, boleh saya kirimkan contoh tampilannya? Jika belum diperlukan, tidak apa-apa.' };
  it('needRewrite hanya memilih pesan gaya lama', () => { expect(needRewrite([lama, baru]).map((x) => x.id)).toEqual(['p1']); });
  it('applyRewrites menerima yang lolos, menolak yang tidak, menyimpan pesan lama', () => {
    const r = applyRewrites([lama, baru], { rewrites: [{ id: 'p1', pesanPertama: bagus }, { id: 'p2', pesanPertama: 'Halo! 😊' }, { id: 'zzz', pesanPertama: bagus }] });
    expect(r.accepted).toEqual(['p1']); expect(r.rejected.map((x) => x.id)).toEqual(['p2', 'zzz']);
    expect(r.prospects[0]).toMatchObject({ pesanPertama: cleanWaText(bagus), pesanLama: lama.pesanPertama }); expect(r.prospects[0].pesanPertama).toBe(bagus); expect(r.prospects[1].pesanPertama).toBe(baru.pesanPertama);
  });
  it('rewriteTask memuat id, temuan, aturan, dan berkas keluaran', () => {
    const t = rewriteTask({ draftPath: 'X/r.json', items: needRewrite([lama]) });
    expect(t.description).toMatch(/id p1/); expect(t.description).toMatch(/X\/r\.json/); expect(t.description).toMatch(/Mega Class Digital/); expect(t.description).toMatch(/ATURAN KERAS/);
  });
});

describe('cleanWaText', () => {
  const intro = 'Selamat siang Bapak/Ibu, perkenalkan saya Farrel';
  it('menyeragamkan salam tanpa menebak gender dan membersihkan tanda baca AI', () => {
    expect(cleanWaText('Siang Pak, saya Farrel dari Mega Class Digital.')).toBe(intro + ' dari Mega Class Digital.');
    expect(cleanWaText('Pak, perkenalkan, saya Farrel.')).toBe(intro + '.');
    expect(cleanWaText('Halo! Farrel dari Mega Class Digital — cek situs Anda!')).toBe(intro + ' dari Mega Class Digital, cek situs Anda.');
    expect(cleanWaText('Selamat sore Bu, perkenalkan saya Farrel.')).toBe(intro + '.');
  });
});

describe('cacat bahasa dari pesan yang pernah terkirim', () => {
  const m = (lihat) => buat(lihat);
  it('salam dobel dan nama usaha sebagai sapaan dibersihkan', () => {
    for (const x of ['Salam Pak, ', 'Driz, ']) expect(cleanWaText(`Selamat siang Bapak/Ibu, ${x}saya Farrel dari Mega Class Digital.`)).toBe('Selamat siang Bapak/Ibu, perkenalkan saya Farrel dari Mega Class Digital.');
    expect(cleanWaText('Selamat siang Bapak/Ibu, saya Farrel. Kok nggak ada, gimana?')).toMatch(/tidak ada, bagaimana/);
  });
  it('menolak jargon Inggris, tebakan gender, ragam gaul, klaim tanpa bukti', () => {
    expect(validateWaMessage(m('janji temu diatur lewat follow up WhatsApp'), ctx)).toMatch(/Inggris/);
    expect(validateWaMessage(m('janji temu pasien Bapak diatur lewat WhatsApp'), ctx)).toMatch(/gender/);
    expect(validateWaMessage(m('janji temu diatur gimana lewat WhatsApp'), ctx)).toMatch(/baku/);
    expect(validateWaMessage(m('pengunjung sering keluar cepat dari halaman'), ctx)).toMatch(/buktikan/);
  });
});
