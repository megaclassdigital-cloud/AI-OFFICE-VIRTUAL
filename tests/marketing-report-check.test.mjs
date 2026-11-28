import { test } from 'vitest';
import assert from 'node:assert';
import { externalUrls, checkSources } from '../scripts/marketing/report-check.mjs';

const live = async () => ({ status: 200 });

test('laporan tanpa URL ditolak; situs sendiri tidak dihitung', async () => {
  assert.deepEqual(externalUrls('Learn AI Indonesia, Rp 299K. https://megaclassdigital.com/jasa'), []);
  assert.equal((await checkSources('tanpa sumber', { fetcher: live })).ok, false);
});

test('tiga situs hidup lolos; tautan karangan yang mati ditolak', async () => {
  const text = '| A | https://a.id/x | | B | (https://www.b.com/y). | C | <https://c.co> |';
  assert.equal((await checkSources(text, { fetcher: live })).ok, true);
  const half = async (u) => ({ status: u.includes('a.id') ? 403 : 404 });
  const r = await checkSources(text, { fetcher: half });
  assert.equal(r.ok, false); assert.equal(r.hosts, 1); assert.equal(r.dead.length, 2);
});
