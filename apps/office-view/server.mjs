#!/usr/bin/env node
// Office View server: read-only by default (opt-in --enable-talk adds one owner->Manager message path), bind 127.0.0.1:3190. Tidak ada aksi tulis ke Paperclip dan tidak ada panggilan LLM.
//
// Pemakaian: node apps/office-view/server.mjs [--port 3190] [--paperclip http://127.0.0.1:3177] [--open] [--poll-ms 2000]

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBridge } from './bridge.mjs';
import { createMultiBridge } from './multi-bridge.mjs';
import { megaOverlayFor } from './mega-overlay.mjs';
import { marketingOverlayFor, readActivity } from '../../scripts/marketing/activity.mjs';
import { createTalk } from './talk.mjs';
import { createMegaTalk } from './mega-talk.mjs';
import { createInspector } from './inspect.mjs';
import { createOwner } from './owner.mjs';
import { createGate } from './gate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const pub = path.join(here, 'public');
const a = process.argv.slice(2);
const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);

export const PORT = Number(arg('--port', process.env.AAO_OFFICE_PORT ?? 3190));
const PAPERCLIP = arg('--paperclip', process.env.AAO_API_BASE ?? 'http://127.0.0.1:3177');
const POLL_MS = Number(arg('--poll-ms', 1500));
const LAYOUT_FILE = path.join(repoRoot, 'divisions', 'edukasiai', 'office', 'layout.json');
const REPLAY_FILE = path.join(repoRoot, 'fixtures', 'office-events', 'demo-carousel.jsonl');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };

const TALK = a.includes('--enable-talk');
const talk = TALK ? createTalk({ base: PAPERCLIP, port: PORT, outputRoot: path.join(repoRoot, 'workspace', 'agent'), inboxRoot: path.join(repoRoot, 'workspace', 'inbox'), stateFile: path.join(repoRoot, 'workspace', 'orchestrator-state.json'), orchLogFile: path.join(repoRoot, 'reports', 'orchestrator.log'), netFile: path.join(repoRoot, 'workspace', 'network-state.json') }) : null;

const megaTalk = TALK ? createMegaTalk({ port: PORT }) : null;

// Tombol keputusan owner (opt-in --enable-owner): Setujui/Tolak berPIN; semua keputusan tetap lewat decide() (ADR-0004).
const owner = a.includes('--enable-owner') ? createOwner({ base: PAPERCLIP, port: PORT, repoRoot }) : null;

// Inspeksi hanya-baca (memori agen, approval, berkas hasil) untuk dock UI; selalu aktif, hanya GET.
const inspector = createInspector({ cacheFile: path.join(repoRoot, 'workspace', 'board-cache.json'), base: PAPERCLIP, outputRoot: path.join(repoRoot, 'workspace', 'agent'), stateFile: path.join(repoRoot, 'workspace', 'orchestrator-state.json') });
// Tab Agen untuk divisi Mega Class: inspektur kedua yang terikat ke company Mega (agen, run, issue, komentar).
const inspectorMarketing = createInspector({ cacheFile: path.join(repoRoot, 'workspace', 'board-cache-marketing.json'), base: PAPERCLIP, outputRoot: path.join(repoRoot, 'workspace', 'agent'), stateFile: path.join(repoRoot, 'workspace', 'orchestrator-state.json'), companyMatch: /^marketing mega class digital$/i });
const inspectorMega = createInspector({ cacheFile: path.join(repoRoot, 'workspace', 'board-cache-mega.json'), base: PAPERCLIP, outputRoot: path.join(repoRoot, 'workspace', 'agent'), stateFile: path.join(repoRoot, 'workspace', 'orchestrator-state.json'), companyMatch: /^mega class digital$/i });
const sendBuffer = (res, code, type, buf, filename, etag) => { res.writeHead(code, { 'content-type': type, 'cache-control': etag ? 'no-cache' : 'no-store', ...(etag ? { etag } : {}), ...(filename ? { 'content-disposition': `attachment; filename="${String(filename).replace(/[^A-Za-z0-9._-]/g, '_')}"` } : {}) }); res.end(buf); };

// Rahasia akses review dibaca dari .env tiap 5 dtk (tanpa restart setelah setup-review-access.mjs); nilai di proses ini menang bila ada.
let envCache = { at: 0, vals: {} };
const envNow = () => {
  if (Date.now() - envCache.at > 5000) {
    const vals = {};
    try { for (const l of strip(readFileSync(path.join(repoRoot, '.env'), 'utf8')).split(/\r?\n/)) { const m = /^(AAO_SESSION_SECRET|AAO_REVIEW_KEY)=(.*)$/.exec(l); if (m) vals[m[1]] = m[2].trim(); } } catch { /* belum ada .env */ }
    envCache = { at: Date.now(), vals };
  }
  return { ...envCache.vals, ...Object.fromEntries(['AAO_SESSION_SECRET', 'AAO_REVIEW_KEY'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])) };
};
const gate = createGate({ port: PORT, publicMode: a.includes('--public'), env: envNow });
// Pekerjaan Mega yang dikerjakan/ditunggu KODE (tahap berjalan, render) tampil di meja agennya; logika murni ada di mega-overlay.mjs.
function megaOverlay(agent) {
  const rd = (n) => { try { return JSON.parse(readFileSync(path.join(here, '..', '..', 'workspace', 'agent', 'megaclass', n), 'utf8').replace(/^﻿/, '')); } catch { return null; } };
  const st = rd('pipeline-state.json'); if (!st) return null;
  return megaOverlayFor(agent.name, st.jobs ?? [], rd('plan.json')?.items ?? [], Date.now(), { research: st.research, planning: st.planning });
}
// Pekerjaan Marketing yang dijalankan KODE (GSC, Maps, pengirim email, sinkron admin) tampil di meja agennya; dicatat orkestrator di activity.json.
function marketingOverlay(agent) { return marketingOverlayFor(agent.name, readActivity(path.join(here, '..', '..')), Date.now()); }
// EdukasiAI = bridge utama; Mega Class Digital (company terpisah, division 'mega') ikut tampil di ruangnya sendiri.
export const bridge = createMultiBridge(
  createBridge({ base: PAPERCLIP, log: (m) => console.error(m) }),
  [createBridge({ base: PAPERCLIP, companyMatch: (n) => /^mega class digital$/i.test(n), division: 'mega', overlay: megaOverlay, log: () => {} }),
    createBridge({ base: PAPERCLIP, companyMatch: (n) => /^marketing mega class digital$/i.test(n), division: 'marketing', overlay: marketingOverlay, log: () => {} })],
  { log: () => {} },
);

const markViewer = () => { const first = Date.now() - viewerAt > 90_000; viewerAt = Date.now(); if (first && timer) { clearTimeout(timer); timer = setTimeout(() => startPolling.tick?.(), 0); } };
const json = (res, code, body) => { res.writeHead(code, { 'content-type': MIME['.json'], 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const strip = (s) => s.replace(/^﻿/, '');

export async function readReplay() {
  const text = strip(await readFile(REPLAY_FILE, 'utf8'));
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
}

export const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    // Gerbang akses PALING DEPAN: lokal = perilaku lama; tautan review = hanya-baca + data disaring; selain itu ditolak.
    const g = gate(req, res, u, json); if (g.handled) return;
    const J = g.json;
    const division = u.searchParams.get('division');
    const scopedInspect = ['/api/inspect/agent', '/api/inspect/division-summary', '/api/inspect/usage'].includes(u.pathname);
    const selectedInspector = scopedInspect && division === 'mega' ? inspectorMega
      : scopedInspect && division === 'marketing' ? inspectorMarketing : inspector;
    if (await selectedInspector(req, res, u, J, sendBuffer)) return;
    if (owner && (await owner(req, res, u, J))) return;
    if (u.pathname === '/api/owner/info' && !owner) return J(res, 200, { enabled: false });
    if (megaTalk && (await megaTalk(req, res, u, J))) return;
    if (talk && (await talk(req, res, u, J))) return;
    if (u.pathname === '/api/talk/info') return J(res, 200, { enabled: false });
    if (req.method !== 'GET') return J(res, 405, { error: 'Office View read-only' });
    const p = u.pathname;
    if (p === '/api/layout') return J(res, 200, JSON.parse(strip(await readFile(LAYOUT_FILE, 'utf8'))));
    if (p === '/api/network') {
      // Status internet dari sentinel orkestrator (read-only). Berkas basi = tidak dianggap offline.
      let st = null; try { st = JSON.parse(strip(await readFile(path.join(repoRoot, 'workspace', 'network-state.json'), 'utf8'))); } catch { /* belum ada */ }
      const fresh = st && Date.now() - (st.updatedAtMs ?? 0) < 120_000;
      return J(res, 200, { offline: !!(fresh && st.hold === true), announced: !!(fresh && st.announcedOffline), since: fresh ? st.since : null, known: !!fresh });
    }
    if (p === '/api/status') return J(res, 200, bridge.status());
    if (p === '/api/snapshot') { markViewer(); return J(res, 200, bridge.snapshot()); }
    if (p === '/api/events') return markViewer() ?? J(res, 200, bridge.eventsSince(Number(u.searchParams.get('since') ?? 0) || 0));
    if (p === '/api/replay') return J(res, 200, { events: await readReplay() });
    if (p.startsWith('/api/')) return J(res, 404, { error: 'rute tidak ada' });
    const rel = p === '/' ? '/index.html' : decodeURIComponent(p);
    const file = path.join(pub, rel);
    if (!file.startsWith(pub + path.sep)) return J(res, 403, { error: 'dilarang' });
    // Berkas statis (JS/CSS/sprite): ETag dari ukuran+waktu ubah, divalidasi tiap muat (304 tanpa membaca berkas) alih-alih no-store yang mengunduh ulang semuanya.
    const fst = await stat(file).catch(() => null);
    if (!fst || !fst.isFile()) return J(res, 404, { error: 'tidak ada' });
    const etag = `W/"${fst.size}-${Math.floor(fst.mtimeMs)}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag, 'cache-control': 'no-cache' }); return res.end(); }
    const buf = await readFile(file).catch(() => null);
    if (!buf) return J(res, 404, { error: 'tidak ada' });
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', etag });
    res.end(buf);
  } catch (e) {
    json(res, 500, { error: String(e?.message ?? e) });
  }
});

let timer;
let viewerAt = 0; // terakhir ada UI yang meminta data
let running = false;
export function startPolling(ms = POLL_MS) {
  // Adaptif: cepat (ms) selama ada agen bekerja; saat sepi 4 dtk; saat Paperclip tidak terjangkau mundur bertahap sampai 15 dtk (tidak menghantam yang sedang pulih).
  // Hemat RAM/CPU Paperclip: tanpa penonton (tidak ada permintaan data UI > 90 dtk) cukup satu detak per 60 dtk untuk kesehatan; poll lambat memperpanjang jeda.
  let fails = 0;
  const tick = async () => {
    if (running) return; running = true;
    const t0 = Date.now();
    await bridge.poll();
    const took = Date.now() - t0;
    const st = bridge.status();
    fails = st.connected ? 0 : Math.min(fails + 1, 5);
    const watched = Date.now() - viewerAt < 90_000;
    let next = !st.connected ? Math.min(30_000, ms * 2 ** fails) : !watched ? 60_000 : bridge.isBusy() ? ms : Math.max(ms, 6000);
    next = Math.max(next, took * 2); // pembacaan yang memakan waktu lama berarti Paperclip sedang tertekan: beri napas
    running = false;
    timer = setTimeout(tick, next);
  };
  startPolling.tick = tick;
  tick();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${PORT}`;
    console.log(`Office View: ${url}  (read-only; Paperclip ${PAPERCLIP}; polling ${POLL_MS} ms)`);
    startPolling();
    if (a.includes('--open')) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  });
}
