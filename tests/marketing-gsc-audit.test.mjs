import { describe, it, expect } from 'vitest';
import { parseIndexing, parseSitemaps, parseLinks, parseCrawl, parseCwv, parseClean, cleanItem, parseInbox, analyze, renderReport } from '../scripts/marketing/gsc-audit.mjs';

const MENU = 'help_outline\nBantuan\nSekilas\nPrivasiPersyaratan\n';
const INDEX = MENU + 'Pengindeksan halaman\n\nEKSPOR\nSemua halaman yang diketahui\n\nTidak diindeks\n7\n1 alasan\n\n\nTerindeks\n10\n\nTayangan\nHalaman\n\nPenyebab halaman tidak diindeks\nHalaman yang tidak diindeks tidak dapat ditayangkan di Google\n\nAlasan\nSumber\n\nValidasi\nTren\nHalaman\nDi-crawl - saat ini tidak diindeks\tSistem Google\n\nGagal\n7\nBaris per halaman\n';
const SITEMAP = MENU + 'Peta Situs\nPeta situs yang dikirimkan\nPeta Situs\tJenis\tTerkirim\n/sitemap.xml\tPeta Situs\t10 Agu 2026\t19 Nov 2026\tSukses\t17\t0\n';
const LINKS = MENU + 'Tautan\n\nEKSPOR LINK EKSTERNAL\nTautan eksternal\nTotal 18\n\nHalaman tertaut teratas\n\nhttps://megaclassdigital.com/\t18\nSELENGKAPNYA\n\nSitus tertaut teratas\n\nbajaindahmandiri.com\t18\nSELENGKAPNYA\n\nTeks tertaut teratas\nmegaclassdigital\nSELENGKAPNYA\n\nTautan internal\nTotal 64\n';
const CRAWL = MENU + 'Statistik Perayapan\nTotal permintaan crawl\n497\nTotal ukuran download (Byte)\n10,5 jt\nWaktu respons rata-rata (md)\n342\nStatus host\nHost tidak mengalami masalah dalam 90 hari terakhir\nOke (200)\t98%\nDipindahkan secara permanen (301)\t2%\n';

describe('parser GSC (teks nyata antarmuka Indonesia)', () => {
  it('indexing: jumlah dan alasan dengan status validasi', () => {
    const r = parseIndexing(INDEX);
    expect(r.indexed).toBe(10); expect(r.notIndexed).toBe(7);
    expect(r.reasons).toEqual([{ reason: 'Di-crawl - saat ini tidak diindeks', source: 'Sistem Google', validation: 'Gagal', pages: 7 }]);
  });
  it('peta situs, tautan, crawl, CWV, bersih', () => {
    expect(parseSitemaps(SITEMAP)).toEqual([{ path: '/sitemap.xml', type: 'Peta Situs', submitted: '10 Agu 2026', lastRead: '19 Nov 2026', status: 'Sukses', pagesFound: 17, videosFound: 0 }]);
    const l = parseLinks(LINKS); expect(l.external).toBe(18); expect(l.internal).toBe(64); expect(l.topLinkingSites).toEqual([{ site: 'bajaindahmandiri.com', links: 18 }]);
    const c = parseCrawl(CRAWL); expect(c.requests).toBe(497); expect(c.avgResponseMs).toBe(342); expect(c.hostOk).toBe(true); expect(c.byResponse['Oke (200)']).toBe(98);
    expect(parseCwv(MENU + 'Mobile\nData penggunaan dalam 90 hari terakhir tidak memadai\nDesktop\nData penggunaan dalam 90 hari terakhir tidak memadai\n').hasData).toBe(false);
    expect(parseClean(MENU + 'Tindakan manual\ncheck_circle\nTidak ada masalah terdeteksi')).toBe(true);
    expect(parseClean(MENU + 'Tindakan manual\nAda masalah')).toBe(false);
  });
});

describe('kotak pesan', () => {
  const T = ['Pesan','https://x/','','Semua jenis','10 dari 10 belum dibaca','Beberapa perbaikan untuk masalah Pengindeksan halaman gagal untuk situs https://x/','19 Nov 2026','•','Pengindeksan halaman','Selamat, Anda telah memperoleh 20 klik dalam 28 hari!','7 Jul 2026','•','Performa'].join('\n');
  it('membaca daftar dan menghasilkan temuan tren + validasi gagal', () => {
    const list = parseInbox(T); expect(list).toHaveLength(2); expect(list[1]).toEqual({ title: 'Selamat, Anda telah memperoleh 20 klik dalam 28 hari!', date: '7 Jul 2026', type: 'Performa' });
    const snap = { at: '2026-11-19T00:00:00Z', manual: true, security: true, performance: { totals: { clicks: 2, impressions: 12, position: 11 } }, inbox: { list } };
    const f = analyze(snap, null, {}); expect(f.find((x) => x.area === 'Tren traffic').finding).toMatch(/20 klik.*sekarang hanya 2/); expect(f.find((x) => x.area === 'Validasi').severity).toBe('tinggi');
  });
});

describe('cleanItem', () => {
  it('membuang teks tombol bantu GSC dari nama item', () => {
    expect(cleanItem('https://megaclassdigital.com/artikel/x Salin URL ke papan klip Buka di tab baru Periksa URL')).toBe('https://megaclassdigital.com/artikel/x');
    expect(cleanItem('landing page')).toBe('landing page');
    expect(cleanItem(null)).toBe('');
  });
});

describe('analisis', () => {
  const snap = {
    at: '2026-11-19T14:00:00Z', manual: true, security: true,
    indexing: parseIndexing(INDEX), sitemaps: parseSitemaps(SITEMAP), links: parseLinks(LINKS), crawl: parseCrawl(CRAWL), cwv: { hasData: false }, messages: { unread: 10 },
    performance: { periode: '28 hari', totals: { clicks: 2, impressions: 12, position: 11.8 }, queries: [{ item: 'landing page profesional', clicks: 0, impressions: 1, ctr: 0, position: 14 }], pages: [], countries: [{ item: 'Indonesia', clicks: 2, impressions: 12 }] },
  };
  it('menemukan masalah nyata: tidak terindeks (validasi gagal), otoritas lemah, sitemap belum terbaca penuh, tanpa audiens luar negeri', () => {
    const f = analyze(snap, null, { sitemapUrls: 18 });
    const areas = f.map((x) => x.area);
    expect(f[0].severity).toBe('tinggi'); expect(f[0].finding).toMatch(/validasi GAGAL/);
    expect(areas).toEqual(expect.arrayContaining(['Indexing', 'Otoritas', 'Peta situs', 'Kecepatan', 'Pesan', 'Target internasional', 'Peluang']));
    expect(f.find((x) => x.area === 'Otoritas').finding).toMatch(/satu sumber saja/);
    expect(f.find((x) => x.area === 'Target internasional').finding).toMatch(/0%/);
  });
  it('tindakan manual dan keamanan memicu temuan tinggi untuk owner; perubahan indeks dibandingkan audit lalu', () => {
    const f = analyze({ ...snap, manual: false, security: false }, { indexing: { indexed: 12 } }, {});
    expect(f.filter((x) => x.who === 'owner' && x.severity === 'tinggi')).toHaveLength(2);
    expect(f.find((x) => x.area === 'Perubahan').finding).toMatch(/turun 2/);
  });
  it('laporan Markdown memuat ringkasan dan tindakan', () => {
    const md = renderReport(snap, analyze(snap, null, {}), '2026-11-19');
    expect(md).toMatch(/# Audit Search Console 2026-11-19/); expect(md).toMatch(/Terindeks: 10; tidak terindeks: 7/); expect(md).toMatch(/Tindakan:/);
  });
});

describe('riwayat bulanan', () => {
  it('membedakan puncak navigasional dan menandai non-merek nol klik', async () => {
    const { analyzeHistory, monthWindows } = await import('../scripts/marketing/gsc-history.mjs');
    const w = { a: { totals: { clicks: 25, impressions: 105, position: 6.3 }, pages: [{ item: 'https://megaclassdigital.com/', clicks: 25, impressions: 97 }], queries: [{ item: 'landing page', clicks: 0, impressions: 4 }], countries: [{ item: 'Indonesia', clicks: 25, impressions: 101 }] }, b: { totals: { clicks: 2, impressions: 10, position: 10 }, pages: [], queries: [], countries: [] } };
    const r = analyzeHistory(w); expect(r.findings.find((f) => f.area === 'Penurunan').finding).toMatch(/100% klik puncak/); expect(r.findings.find((f) => f.area === 'Non-brand').severity).toBe('tinggi');
    expect(monthWindows('2026-10', new Date('2026-11-20T00:00:00Z'))).toEqual(['20261001-20261031', '20261101-20261118']);
  });
});

describe('tayangan non-merek', () => {
  it('total dikurangi halaman navigasional', async () => {
    const { nonBrandImpressions } = await import('../scripts/marketing/gsc.mjs');
    const pg = [{ item: 'https://megaclassdigital.com/', impressions: 60 }, { item: 'https://megaclassdigital.com/artikel/apa-itu-landing-page', impressions: 20 }, { item: 'https://megaclassdigital.com/meca/faq', impressions: 4 }, { item: 'https://megaclassdigital.com/artikel', impressions: 5 }];
    expect(nonBrandImpressions(142, pg)).toBe(73); expect(nonBrandImpressions(null, pg)).toBe(null);
  });
});
