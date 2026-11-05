// content-index.mjs — indeks caption konten kita yang SUDAH diposting live (untuk memetakan video yang dikomentari ke kode EDU-n). Baca-saja.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { latestRunKey, runDirOf } from '../run-registry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUTPUTS = path.join(ROOT, 'workspace', 'agent');
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** [{content, caption, postedAt}] paling baru dulu. Caption dari versi terbaru konten (carousel.json). Tanpa file ledger -> []. */
export function buildContentIndex({ outputs = OUTPUTS, ledgerFile = path.join(outputs, 'autopost', 'ledger.json') } = {}) {
  if (!existsSync(ledgerFile)) return [];
  const raw = readJson(ledgerFile); const ledger = Array.isArray(raw) ? raw : (raw?.entries ?? []);
  const posted = new Map();
  for (const e of ledger) {
    if (e.mode !== 'live' || e.status !== 'diposting' || !/^EDU-\d+$/.test(e.content)) continue;
    if (!posted.has(e.content) || e.at > posted.get(e.content)) posted.set(e.content, e.at);
  }
  const out = [];
  for (const [content, at] of posted) {
    // caption versi asli dan semua revisi: video yang diposting bisa dari versi mana pun
    const keys = new Set([content, latestRunKey(outputs, content)]);
    for (const k of keys) { const c = readJson(path.join(runDirOf(outputs, k), 'carousel.json')); if (c?.caption) out.push({ content, caption: c.caption, postedAt: at }); }
  }
  return out.sort((a, b) => String(b.postedAt).localeCompare(String(a.postedAt)));
}

/** carousel.json (versi terbaru) sebuah konten, atau null. Dipakai membuat JSON konten ringkas untuk balasan komentar. */
export function readContentJson(content, { outputs = OUTPUTS } = {}) {
  if (!/^EDU-\d+$/.test(String(content))) return null;
  return readJson(path.join(runDirOf(outputs, latestRunKey(outputs, content)), 'carousel.json'));
}
