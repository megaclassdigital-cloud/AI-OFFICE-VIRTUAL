import { describe, it, expect } from 'vitest';
import { extractPublished, pageText, titleOverlap, verifyPage } from '../scripts/megaclass/source-verify.mjs';
import { bindSumberToPool, validateResearch } from '../scripts/megaclass/research-core.mjs';

const NOW = Date.parse('2026-11-12T12:00:00Z');
const body = (extra = '') => `<p>${'WhatsApp Business memperkenalkan fitur katalog baru untuk pemilik usaha kecil di Indonesia sehingga calon pembeli dapat melihat produk langsung dari chat. '.repeat(6)}${extra}</p>`;
const page = (head, b = body()) => `<html><head>${head}</head><body>${b}</body></html>`;
const cand = { judul: 'WhatsApp Business memperkenalkan katalog baru', url: 'https://a.example/x', terbit: '2026-11-12T05:00:00Z', ringkasan: 'x'.repeat(50) };

describe('extractPublished', () => {
  it('membaca meta, JSON-LD, dan tag time', () => {
    expect(extractPublished('<meta property="article:published_time" content="2026-11-12T05:10:00Z">')).toEqual(['2026-11-12T05:10:00.000Z']);
    expect(extractPublished('<script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-11-12T04:00:00+07:00"}</script>')[0]).toBe('2026-11-11T21:00:00.000Z');
    expect(extractPublished('<time datetime="2026-11-12T01:00:00Z">kemarin</time>')).toHaveLength(1);
    expect(extractPublished('<p>tidak ada tanggal</p>')).toEqual([]);
  });
});

describe('verifyPage', () => {
  it('tanggal halaman cocok klaim → lolos dan terverifikasi', () => {
    const v = verifyPage(cand, page('<meta property="article:published_time" content="2026-11-12T05:30:00Z">'), NOW);
    expect(v.ok).toBe(true); expect(v.tanggalTerverifikasi).toBe(true); expect(v.terbit).toBe('2026-11-12T05:30:00.000Z');
  });
  it('Researcher mengaku segar tetapi halaman 10 hari lalu → tolak', () => {
    const v = verifyPage(cand, page('<meta property="article:published_time" content="2026-11-02T05:00:00Z">'), NOW);
    expect(v.ok).toBe(false); expect(v.errors.join()).toMatch(/berbeda dari klaim/); expect(v.errors.join()).toMatch(/batas 168 jam/);
  });
  it('halaman tanpa tanggal → lolos tetapi ditandai tidak terverifikasi', () => {
    const v = verifyPage(cand, page(''), NOW); expect(v.ok).toBe(true); expect(v.tanggalTerverifikasi).toBe(false);
  });
  it('isi halaman tak cocok judul, halaman kosong, paywall → tolak', () => {
    expect(verifyPage(cand, page('', `<p>${'resep nasi goreng enak dan mudah dibuat di rumah sendiri. '.repeat(15)}</p>`), NOW).errors.join()).toMatch(/tidak cocok dengan judul/);
    expect(verifyPage(cand, '<html><body><div id="root"></div><script>app()</script></body></html>', NOW).errors.join()).toMatch(/hampir kosong/);
    expect(verifyPage(cand, page('', `<p>Subscribe to continue reading. ${'WhatsApp Business katalog baru. '.repeat(15)}</p>`), NOW).errors.join()).toMatch(/paywall/);
  });
  it('pageText membuang skrip dan tag', () => { expect(pageText('<script>x=1</script><p>Halo &amp; dunia</p>')).toBe('halo & dunia'); expect(titleOverlap('Katalog baru WhatsApp', 'katalog baru whatsapp')).toBe(1); });
});

describe('sumber dengan tanggal tidak terverifikasi', () => {
  const mk = (n, extra = {}) => ({ judul: `Berita ${n}`, url: `https://s${n}.example/b`, terbit: '2026-11-12T06:00:00Z', sumberNama: `s${n}`, ringkasan: 'Ringkasan dari isi halaman yang cukup panjang untuk lolos batas.', relevansi: 'lead hilang', ...extra });
  const pool = { candidates: validateResearch([mk(1, { tanggalTerverifikasi: false }), mk(2), mk(3), mk(4), mk(5)], NOW).candidates };
  it('penanda terbawa ke kolam; sumber tunggal tak terverifikasi ditolak, campuran diterima', () => {
    expect(pool.candidates[0].tanggalTerverifikasi).toBe(false);
    expect(bindSumberToPool([{ id: 'MC-9', sumber: [{ url: pool.candidates[0].url }] }], pool).errors.join()).toMatch(/tanggal tidak terverifikasi/);
    expect(bindSumberToPool([{ id: 'MC-9', sumber: [{ url: pool.candidates[0].url }, { url: pool.candidates[1].url }] }], pool).errors).toEqual([]);
  });
});
