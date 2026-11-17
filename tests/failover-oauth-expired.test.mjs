import { describe, it, expect } from 'vitest';
import { isFailoverError } from '../scripts/manager-failover.mjs';
describe('login Claude kedaluwarsa memicu failover', () => {
  it('pesan OAuth expired dikenali', () => {
    expect(isFailoverError('Claude run failed: subtype=success: Failed to authenticate: OAuth session expired and could not be refreshed')).toBe(true);
  });
  it('galat tugas biasa tidak memicu failover', () => {
    expect(isFailoverError('Output tidak valid: caption terlalu panjang')).toBe(false);
  });
});
