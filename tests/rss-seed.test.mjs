import { describe, it, expect } from 'vitest';
import { parseFeed, pickFresh } from '../scripts/megaclass/rss-seed.mjs';

const NOW = Date.parse('2026-11-17T12:00:00Z');
const rss = `<rss><channel><item><title><![CDATA[Chrome ubah aturan cookie]]></title><link>https://a.example/1</link><pubDate>Mon, 16 Nov 2026 10:00:00 GMT</pubDate><description>Ringkas &amp; jelas</description></item>
<item><title>Berita lama</title><link>https://a.example/2</link><pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate></item>
<item><title>OpenAI rilis model baru</title><link>https://a.example/3</link><pubDate>Mon, 16 Nov 2026 11:00:00 GMT</pubDate></item></channel></rss>`;
const atom = `<feed><entry><title>Patch WordPress</title><link href="https://b.example/p"/><updated>2026-11-17T08:00:00Z</updated><summary>Perbaikan keamanan</summary></entry></feed>`;

describe('rss-seed', () => {
  it('mem-parse RSS dan Atom', () => {
    expect(parseFeed(rss)).toHaveLength(3); expect(parseFeed(rss)[0]).toMatchObject({ judul: 'Chrome ubah aturan cookie', url: 'https://a.example/1', ringkasan: 'Ringkas & jelas' });
    expect(parseFeed(atom)[0]).toMatchObject({ url: 'https://b.example/p', terbit: '2026-11-17T08:00:00.000Z' });
  });
  it('memilih yang segar, bukan AI, tanpa duplikat', () => {
    const items = parseFeed(rss).map((x) => ({ ...x, sumberNama: 'A' }));
    expect(pickFresh(items, NOW).map((x) => x.url)).toEqual(['https://a.example/1']);
  });
});
