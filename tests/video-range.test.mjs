import { describe, it, expect } from 'vitest';
import { parseRange } from '../apps/office-view/video-range.mjs';

describe('parseRange untuk pratinjau video', () => {
  it('tanpa header = utuh', () => { expect(parseRange(undefined, 100)).toBeNull(); expect(parseRange('bytes=-', 100)).toBeNull(); });
  it('awal, terbuka, dan ekor berkas', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 });
  });
  it('di luar berkas ditolak', () => { expect(parseRange('bytes=100-', 100)).toBe(false); });
});
