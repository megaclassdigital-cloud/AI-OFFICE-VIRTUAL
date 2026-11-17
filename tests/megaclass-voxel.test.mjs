import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { checkDunia } from '../scripts/megaclass/storyboard-checks.mjs';

const schema = JSON.parse(fs.readFileSync(new URL('../schemas/megaclass-storyboard.json', import.meta.url), 'utf8'));
const find = (o, key) => { if (o && typeof o === 'object') { if (key in o) return o[key]; for (const v of Object.values(o)) { const r = find(v, key); if (r) return r; } } return null; };
const engine = fs.readFileSync(new URL('../scripts/megaclass/world3d.js', import.meta.url), 'utf8');

describe('gaya voxel (adegan dunia)', () => {
  it('skema menerima set voxel dan efek cahaya/kilat', () => {
    const txt = JSON.stringify(schema);
    for (const k of ['voxel_kantor', 'server_digital', 'cahaya', 'kilat']) expect(txt).toContain('"' + k + '"');
  });
  it('mesin 3D mendefinisikan set voxel dan kedua efek', () => {
    for (const k of ['sets.voxel_kantor', 'sets.server_digital', "'kilat'", "'cahaya'"]) expect(engine).toContain(k);
  });
  it('adegan voxel dengan robot dan efek baru lolos checkDunia', () => {
    const d = { set: 'server_digital', benda: [{ id: 'srv', jenis: 'server', di: [0, -3] }], aktor: [{ id: 'a', peran: 'robot', di: [-1.5, 0] }, { id: 'b', peran: 'robot', di: [1.5, 0] }], efek: [{ jenis: 'aliran', t: 0, dari: 'a', ke: 'b' }, { jenis: 'kilat', t: 4, sampai: 5 }, { jenis: 'cahaya', t: 0, sampai: 3 }] };
    expect(checkDunia(d)).toEqual([]);
  });
});
