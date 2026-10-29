import { describe, it, expect } from 'vitest';
import { trimVisualIdeas } from '../scripts/normalize-copy.mjs';

describe('trimVisualIdeas', () => {
  it('memangkas visualIdea >160 di batas kata dan tidak menyentuh heading/body', () => {
    const long = ('foto produk robot humanoid Unitree H2 sedang bertarung di arena ').repeat(5);
    const c = { slides: [{ heading: 'H', body: 'B', visualIdea: long }, { heading: 'H2', body: 'B2', visualIdea: 'logo OpenAI' }] };
    const r = trimVisualIdeas(c);
    expect(r.data.slides[0].visualIdea.length).toBeLessThanOrEqual(160);
    expect(r.data.slides[0].visualIdea.endsWith('…')).toBe(true);
    expect(r.data.slides[0].heading).toBe('H');
    expect(r.data.slides[0].body).toBe('B');
    expect(r.data.slides[1].visualIdea).toBe('logo OpenAI');
    expect(r.fixes).toEqual(['slide 1']);
  });

  it('tanpa spasi di jendela: potong keras tetap ≤160', () => {
    const r = trimVisualIdeas({ slides: [{ visualIdea: 'x'.repeat(400) }] });
    expect(r.data.slides[0].visualIdea.length).toBeLessThanOrEqual(160);
  });

  it('tidak mengubah yang sudah pendek dan toleran terhadap bentuk aneh', () => {
    const c = { slides: [{ visualIdea: 'a'.repeat(160) }, {}, null] };
    const r = trimVisualIdeas(c);
    expect(r.fixes).toEqual([]);
    expect(r.data.slides[0].visualIdea).toBe('a'.repeat(160));
    expect(trimVisualIdeas(null).fixes).toEqual([]);
    expect(trimVisualIdeas({}).fixes).toEqual([]);
  });
});
