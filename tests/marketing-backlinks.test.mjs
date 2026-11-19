import { describe, it, expect } from 'vitest';
import { findLinks, nextStatus, summarize } from '../scripts/marketing/backlinks.mjs';

const HTML = '<p>Lihat <a href="https://megaclassdigital.com/artikel/x" rel="nofollow">artikel <b>ini</b></a> dan <a href="https://www.megaclassdigital.com/">Mega Class</a> <a href="https://lain.com">lain</a></p>';
describe('backlink aktif', () => {
  it('menemukan tautan ke situs kita beserta rel dan jangkar', () => {
    const l = findLinks(HTML); expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ anchor: 'artikel ini', follow: false }); expect(l[1]).toMatchObject({ anchor: 'Mega Class', follow: true });
    expect(findLinks('<a href="https://lain.com">x</a>')).toEqual([]);
  });
  it('sent -> live bila tautan ada; live -> lost bila tautan hilang; satu kegagalan jaringan belum dianggap hilang', () => {
    const it0 = { url: 'https://a.com/', status: 'sent' };
    const live = nextStatus(it0, { ok: true, html: HTML }); expect(live.status).toBe('live'); expect(live.follow).toBe(true);
    expect(nextStatus(live, { ok: true, html: '<p>kosong</p>' }).status).toBe('lost');
    const f1 = nextStatus(live, { ok: false, status: 0 }); expect(f1.status).toBe('live'); expect(f1.failChecks).toBe(1);
    expect(nextStatus(f1, { ok: false, status: 500 }).status).toBe('lost');
    expect(nextStatus(it0, { ok: true, html: '<p>belum</p>' }).status).toBe('sent'); // belum pernah live: tetap menunggu
  });
  it('ringkasan menghitung domain dan dofollow aktif', () => {
    const s = summarize([{ url: 'https://a.com/x', status: 'live', follow: true }, { url: 'https://www.a.com/y', status: 'live', follow: false }, { url: 'https://b.com', status: 'target' }]);
    expect(s).toMatchObject({ total: 3, live: 2, target: 1, domainAktif: 1, dofollowAktif: 1 });
  });
});
