import { describe, it, expect } from 'vitest';
import { parseSitemap, pickPending, DAILY_LIMIT } from '../scripts/marketing/index-request.mjs';

const S = 'https://megaclassdigital.com';
const xml = `<urlset><url><loc>${S}</loc></url><url><loc>${S}/artikel/a</loc><lastmod>2026-11-19T01:00:00.000Z</lastmod></url><url><loc>https://evil.example/x</loc></url><url><loc>${S}/artikel/b</loc><lastmod>2026-11-18T01:00:00.000Z</lastmod></url></urlset>`;
const now = Date.parse('2026-11-19T06:00:00Z');

describe('index-request', () => {
  it('sitemap: hanya URL milik situs', () => {
    const e = parseSitemap(xml); expect(e.map((x) => x.loc)).toEqual([S, `${S}/artikel/a`, `${S}/artikel/b`]);
  });
  it('URL baru diajukan, terbaru dulu; yang sudah diajukan dilewati sampai lastmod berubah', () => {
    const e = parseSitemap(xml);
    const p = pickPending(e, { requests: { [S]: { at: '2026-11-18T00:00:00Z', ok: true } } }, { now });
    expect(p.pick.map((x) => x.loc)).toEqual([`${S}/artikel/a`, `${S}/artikel/b`]);
    const p2 = pickPending(e, { requests: { [`${S}/artikel/b`]: { at: '2026-11-18T05:00:00Z', ok: true }, [S]: { at: 'x', ok: true } } }, { now });
    expect(p2.pick.map((x) => x.loc)).toEqual([`${S}/artikel/a`]);
  });
  it('kuota harian dijaga; gagal 3x ditahan 24 jam', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ loc: `${S}/artikel/x${i}`, lastmod: `2026-11-19T0${i % 9}:00:00Z` }));
    expect(pickPending(many, { requests: {} }, { now }).pick).toHaveLength(DAILY_LIMIT);
    const done = Object.fromEntries(many.slice(0, DAILY_LIMIT).map((m) => [m.loc, { at: '2026-11-19T03:00:00Z', ok: true }]));
    expect(pickPending(many, { requests: done }, { now }).pick).toHaveLength(0);
    const failing = { [many[0].loc]: { at: '2026-11-19T05:00:00Z', ok: false, fail: 3 } };
    expect(pickPending([many[0]], { requests: failing }, { now }).pick).toHaveLength(0);
  });
});
