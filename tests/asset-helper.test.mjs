import { describe, it, expect } from 'vitest';
import { helperPlan, helperDue, COOLDOWN_MS } from '../scripts/asset-helper.mjs';

describe('asset-helper', () => {
  const requests = { requests: [{ slide: 1, file: 'figma-mcp.png', kind: 'brand', brand: 'Figma', query: 'Figma MCP logo' }] };
  it('satu tab Google Images per gambar yang hilang, folder inbox per konten', () => {
    const p = helperPlan({ issue: 'EDU-138', hold: { missing: [{ file: 'figma-mcp.png' }] }, requests, rootDir: 'C:/x' });
    expect(p.items).toHaveLength(1);
    expect(p.items[0].url).toMatch(/^https:\/\/www\.google\.com\/search\?tbm=isch/);
    expect(p.items[0].file).toBe('figma-mcp.png');
    expect(p.folder.split(String.fromCharCode(92)).join('/')).toBe('C:/x/workspace/inbox/assets/EDU-138');
  });
  it('maksimal 4 tab dan tanpa permintaan tetap menghasilkan kueri dari nama berkas', () => {
    const missing = Array.from({ length: 6 }, (_, i) => ({ file: 'gambar-' + i + '.png' }));
    const p = helperPlan({ issue: 'EDU-1', hold: { missing }, requests: null, rootDir: 'C:/x' });
    expect(p.items).toHaveLength(4);
    expect(decodeURIComponent(p.items[0].url)).toMatch(/gambar 0/);
  });
  it('tanpa gambar hilang => tidak ada tab', () => { expect(helperPlan({ issue: 'EDU-1', hold: { missing: [] }, requests, rootDir: 'C:/x' }).items).toEqual([]); });
  it('jeda per konten', () => {
    expect(helperDue({}, 'EDU-1', Date.now())).toBe(true);
    expect(helperDue({ 'EDU-1': 1000 }, 'EDU-1', 1000 + COOLDOWN_MS - 1)).toBe(false);
    expect(helperDue({ 'EDU-1': 1000 }, 'EDU-1', 1000 + COOLDOWN_MS)).toBe(true);
    expect(helperDue({ 'EDU-1': 1000 }, 'EDU-2', 2000 + COOLDOWN_MS)).toBe(true);
  });
});
