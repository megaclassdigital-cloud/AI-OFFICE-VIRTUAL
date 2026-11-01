#!/usr/bin/env node
// normalize-design-slots.mjs — memperbaiki salah ketik nama slot yang MIRIP di carousel-design.json (mis. "sources" untuk slot template "source").
// Murni mekanis dan tanpa kehilangan isi: kunci slot yang tidak dikenal hanya diganti namanya bila tepat SATU slot template yang belum terisi sama bentuknya
// (huruf kecil, tanpa akhiran "s"/"_"/"-"). Yang ambigu atau tidak mirip dibiarkan (tetap ditolak validasi desain). Nilai tidak pernah diubah.
// Pemakaian: node scripts/normalize-design-slots.mjs EDU-117 [--dry]
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJ = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, ''));
const shape = (k) => String(k).toLowerCase().replace(/[_-]/g, '').replace(/s$/, '');

/** Murni. design = carousel-design.json, templates = isi templates.json (dengan atau tanpa pembungkus "templates"). Mengembalikan { design, renames:[{slide,from,to}] }. */
export function normalizeSlots(design, templates) {
  const defs = templates?.templates ?? templates ?? {};
  const renames = [];
  const out = { ...design, slides: (design?.slides ?? []).map((sl) => {
    const known = Object.keys(defs[sl.template]?.slots ?? {});
    if (!known.length || !sl.slots) return sl;
    const slots = { ...sl.slots };
    for (const k of Object.keys(sl.slots)) {
      if (known.includes(k)) continue;
      const cands = known.filter((c) => !(c in slots) && shape(c) === shape(k));
      if (cands.length === 1) { slots[cands[0]] = slots[k]; delete slots[k]; renames.push({ slide: sl.index, from: k, to: cands[0] }); }
    }
    return { ...sl, slots };
  }) };
  return { design: out, renames };
}

/**
 * Murni. Kata tekanan (emphasis) hanyalah gaya: bila kata itu tidak ada persis di slot teks mana pun, render ditolak dan satu putaran Designer penuh terbuang.
 * Rapikan mekanis: huruf besar/kecil dicocokkan ke teks asli; yang tetap tidak ditemukan dibuang. Teks slide TIDAK diubah. Slot tombol (action) dikecualikan: kata tekanan di dalamnya berwarna sama dengan latar tombol (kontras 1, kasus EDU-356 slide 6).
 * Mengembalikan { design, fixes:[{slide, from, to|null}] }.
 */
export function pruneEmphasis(design, templates) {
  const defs = templates?.templates ?? templates ?? {};
  const fixes = [];
  const out = { ...design, slides: (design?.slides ?? []).map((sl) => {
    if (!Array.isArray(sl.emphasis) || !sl.emphasis.length) return sl;
    const tpl = defs[sl.template];
    const texts = Object.entries(sl.slots ?? {}).filter(([k]) => !tpl?.slots?.[k]?.type && k !== 'action').map(([, v]) => String(v));
    const keep = [];
    for (const w of sl.emphasis) {
      if (texts.some((t) => t.includes(w))) { keep.push(w); continue; }
      let found = null;
      for (const t of texts) { const i = t.toLowerCase().indexOf(String(w).toLowerCase()); if (i >= 0) { found = t.slice(i, i + String(w).length); break; } }
      fixes.push({ slide: sl.index, from: w, to: found });
      if (found && !keep.includes(found)) keep.push(found);
    }
    return fixes.some((f) => f.slide === sl.index) ? { ...sl, emphasis: keep } : sl;
  }) };
  return { design: out, fixes };
}

/**
 * Murni. Teks slot yang melebihi maxChars hanya karena titik penutup/spasi ganda dirapikan (kata tidak diubah); yang lebih panjang dibiarkan ditolak
 * (render.mjs tidak memotong teks). Kasus EDU-356: subtitle 101 karakter dari batas 100 membuang satu putaran Designer penuh.
 * Mengembalikan { design, fixes:[{slide, slot, from, to}] }.
 */
export function tightenText(design, templates) {
  const defs = templates?.templates ?? templates ?? {};
  const fixes = [];
  const slides = (design?.slides ?? []).map((sl) => {
    const slots = { ...(sl.slots ?? {}) };
    for (const [k, v] of Object.entries(slots)) {
      const max = defs[sl.template]?.slots?.[k]?.maxChars;
      if (!max || typeof v !== 'string' || v.length <= max) continue;
      let t = v.replace(/\s{2,}/g, ' ').trim();
      if (t.length > max) t = t.replace(/[.\s]+$/, '');
      if (t.length > max) { // kalimat terakhir dibuang bila sisanya masih utuh dan memadai (R-FAKTA membolehkan memendekkan); tidak pernah memotong di tengah kalimat
        const parts = t.split(/(?<=[.!?])\s+/);
        while (parts.length > 1 && parts.join(' ').length > max) parts.pop();
        const cut = parts.join(' ').replace(/[.\s]+$/, '');
        if (cut.length <= max && cut.length >= max * 0.5) t = cut;
      }
      if (t.length <= max && t !== v) { slots[k] = t; fixes.push({ slide: sl.index, slot: k, from: v.length, to: t.length }); }
    }
    return fixes.some((f) => f.slide === sl.index) ? { ...sl, slots } : sl;
  });
  return { design: { ...design, slides }, fixes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv.slice(2).find((x) => /^EDU-[0-9]+/.test(x));
  if (!id) { console.error('Pakai: node scripts/normalize-design-slots.mjs EDU-n [--dry]'); process.exit(1); }
  const file = path.join(ROOT, 'workspace', 'agent', 'runs', ...id.split('/'), 'carousel-design.json');
  const { design, renames } = normalizeSlots(readJ(file), readJ(path.join(ROOT, 'divisions', 'edukasiai', 'brand', 'templates.json')));
  if (!renames.length) { console.log('tidak ada nama slot yang perlu dirapikan'); process.exit(0); }
  console.log(`rapikan: ${renames.map((r) => `slide ${r.slide} "${r.from}" -> "${r.to}"`).join('; ')}`);
  if (!process.argv.includes('--dry')) { copyFileSync(file, file + '.bak-slot'); writeFileSync(file, JSON.stringify(design, null, 2) + '\n'); console.log('tersimpan (cadangan: carousel-design.json.bak-slot)'); }
}
