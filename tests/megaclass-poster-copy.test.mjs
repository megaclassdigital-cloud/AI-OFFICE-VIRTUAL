import { describe, expect, it } from 'vitest';
import { posterCopyErrors } from '../scripts/megaclass/checks.mjs';

const brief = { hook: 'Kontraktor sering kehilangan proyek besar bukan karena harga, tapi karena situsnya tidak meyakinkan.' };
describe('copy poster (evaluasi MC-015)', () => {
  it('menolak poster generik: judul label topik, ajakan kabur, 3 butir, stiker kosong', () => {
    const e = posterCopyErrors({ badge: 'Studi Kasus', title: 'Portofolio Proses Kerja', body: 'Klien cek situs dulu.', offer: 'Lihat caranya di situs kami', items: ['a', 'b', 'c'] }, brief);
    expect(e.join(' | ')).toMatch(/hook brief/);
    expect(e.join(' | ')).toMatch(/kabur/);
    expect(e.join(' | ')).toMatch(/maksimal 2/);
    expect(e.join(' | ')).toMatch(/Studi Kasus/);
  });
  it('menerima poster tajam yang bertolak dari hook', () => {
    expect(posterCopyErrors({ badge: 'GRATIS', title: 'Situs Tak Meyakinkan, Proyek Besar Hilang', body: 'PT Baja Indah Mandiri membangun ulang portofolionya dengan alur masalah, proses, hasil.', offer: 'Chat WA: audit situs gratis', items: ['Riset proyek nyata'] }, brief)).toEqual([]);
  });
  it('judul kepanjangan ditolak', () => {
    expect(posterCopyErrors({ title: 'satu dua tiga empat lima enam tujuh delapan sembilan situs' }, brief).join()).toMatch(/maks 8/);
  });
});

describe('anti-slop: copy generik', () => {
  it('menandai frasa generik, meloloskan copy spesifik', async () => {
    const { genericCopyIn } = await import('../scripts/megaclass/checks.mjs');
    expect(genericCopyIn('Tingkatkan bisnis Anda dengan solusi terbaik')).toBeTruthy();
    expect(genericCopyIn('Konversi naik signifikan')).toBe('naik signifikan');
    expect(genericCopyIn('Situs Tak Meyakinkan, Proyek Besar Hilang')).toBeNull();
  });
});

describe('audit copy 20 Nov: kebiasaan mesin dan istilah asing', () => {
  it('slopBriefErrors menandai "inilah pentingnya", ajakan seragam, jargon Inggris, "signifikan", sapaan campur', async () => {
    const { slopBriefErrors } = await import('../scripts/slop-check.mjs');
    const bad = { hook: 'Situs Anda lambat', story: ['Audit end-to-end dulu', 'Konversi naik signifikan'], video: { scenes: [{ narration: 'Follow biar tidak ketinggalan, like kalau ini kamu' }] } };
    const e = slopBriefErrors(bad).join(' | ');
    expect(e).toMatch(/seragam/); expect(e).toMatch(/Inggris/); expect(e).toMatch(/tanpa angka/); expect(e).toMatch(/sapaan campur/);
    const good = { hook: 'Pesanan di WhatsApp, invoice di email, stok di buku tulis. Kamu buka semuanya?', story: ['Pas ada pelanggan tanya, waktumu habis buat mencari.'], video: { scenes: [{ narration: 'Satu pencarian, pelanggan tidak menunggu.' }] } };
    expect(slopBriefErrors(good)).toEqual([]);
  });
  it('judul "7 Kesalahan" tapi hanya 3 yang disajikan ditolak; sumber bukti "fiktif" ditolak', async () => {
    const { checkDesign } = await import('../scripts/megaclass/checks.mjs');
    const d = { id: 'MC-990', format: 'carousel', colorVariant: 'terang', slides: [{ template: 'hook', slots: { title: '7 Kesalahan yang Mengusir Pengunjung' }, emphasis: [], icon: 'alert' }, { template: 'statement', slots: { title: 'Masalah 1: Situs Lambat', body: 'Loading lama bikin pengunjung pergi.' }, emphasis: [], icon: 'eye' }, { template: 'proof', slots: { title: 'Proses jelas', body: 'Klien lebih percaya.', source: 'Contoh Lini PT (fiktif)' }, emphasis: [], icon: 'trend-up' }] };
    const r = checkDesign(d, { id: 'MC-990', hook: '7 kesalahan situs', story: [], cta: 'wa' }, { id: 'MC-990', format: 'carousel', cta: 'wa' });
    const e = r.errors.join(' | ');
    expect(e).toMatch(/menjanjikan 7 kesalahan/i); expect(e).toMatch(/bukan sumber nyata/);
  });
});

describe('catatan kegagalan agen', () => {
  it('pola menyatukan galat serupa dan ringkasan mengurutkan yang paling sering', async () => {
    const { patternOf, digest } = await import('../scripts/megaclass/failure-log.mjs');
    expect(patternOf('slide 3: "naik jelas" kabur 12')).toBe(patternOf('slide 5: "naik signifikan" kabur 40'));
    const md = digest([
      { at: 1, id: 'MC-012', stage: 'designer', agent: 'Designer', errors: ['slide 2: judul 12 kata (maks 8)', 'slide 2: copy generik "x"'] },
      { at: 2, id: 'MC-013', stage: 'designer', agent: 'Designer', errors: ['slide 4: judul 11 kata (maks 8)'] },
    ]);
    expect(md).toMatch(/judul # kata/); expect(md).toMatch(/\| 2 \|/);
  });
});
