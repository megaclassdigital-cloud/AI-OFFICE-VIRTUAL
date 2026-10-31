import { describe, it, expect } from 'vitest';
import { pluginHold } from '../scripts/infra-hold.mjs';

const now = 1_000_000;
const st = (plugin, paperclip = 'ok', at = now - 1000) => ({ at, components: [{ key: 'paperclip', state: paperclip }, { key: 'plugin', state: plugin, detail: 'belum siap' }] });

describe('pluginHold', () => {
  it('menahan tahap baru saat Paperclip sehat tetapi plugin tidak terhubung', () => {
    const r = pluginHold(st('tidak-terhubung'), now);
    expect(r.hold).toBe(true); expect(r.why).toMatch(/token/);
  });
  it('tidak menahan saat plugin ok atau sedang mulai', () => {
    expect(pluginHold(st('ok'), now).hold).toBe(false);
    expect(pluginHold(st('mulai'), now).hold).toBe(false);
  });
  it('Paperclip mati ditangani backoff koneksi, bukan di sini', () => {
    expect(pluginHold(st('tidak-terhubung', 'mati'), now).hold).toBe(false);
  });
  it('berkas status basi atau rusak tidak pernah menahan (fail-open)', () => {
    expect(pluginHold(st('tidak-terhubung', 'ok', now - 10 * 60_000), now).hold).toBe(false);
    expect(pluginHold(null, now).hold).toBe(false);
    expect(pluginHold({ at: now }, now).hold).toBe(false);
  });
});
