// Jalur keputusan owner di Office View (opt-in --enable-owner; ADR-0004): tombol Setujui / Tolak berPIN.
// Semua keputusan tetap lewat decide() (hash paket + handoff + record bertanda tangan); modul ini hanya pintu HTTP-nya.
// Loopback + same-origin + PIN (hash scrypt di .env) + pembatas percobaan salah. Tidak ada LLM di sini.
import { readFile, readdir } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { awayView } from '../../scripts/away-core.mjs';
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { verifyPin, readPinHash, createLimiter, hashPin, writePinHash, MIN_PIN } from '../../scripts/owner-pin.mjs';
import { appendDecision, loadQueue, makeDecision, ReplyError } from '../../scripts/engagement/reply-queue.mjs';
import { recordLead } from '../../scripts/megaclass/leads.mjs';
import { recordDecision as megaDecision, readSettings as megaReadSettings, writeSettings as megaWriteSettings } from '../../scripts/megaclass/owner-gate.mjs';
import { recordMetrics as megaRecordMetrics } from '../../scripts/megaclass/metrics.mjs';
import { decide, httpClient, DecideError } from '../../scripts/owner-decide.mjs';
import { ApprovalError, readOwnerToken, initOwnerToken, defaultApprovalDir } from '../../scripts/owner-approval.mjs';
import { routingDirFor, cancelFile, doneFile, ROUTE_STAGES } from '../../scripts/revision-router.mjs';
import { runDirOf, runKeyForMaster } from '../../scripts/run-registry.mjs';
import { STAGES } from '../../scripts/orchestrator-core.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_RE = /^EDU-[0-9]+$/;
const MAX_NOTE = 2000;

export function createOwner({ base, port, repoRoot, envFile = path.join(repoRoot, '.env'), now = Date.now, limiter = createLimiter({ now }), deps = {} }) {
  const recordLeadFn = deps.recordLead ?? recordLead;
  const megaDecisionFn = deps.megaDecision ?? megaDecision;
  const megaSettingsFns = deps.megaSettings ?? { read: megaReadSettings, write: megaWriteSettings };
  const megaMetricsFn = deps.megaMetrics ?? megaRecordMetrics;
  const decideFn = deps.decide ?? decide;
  const clientFn = deps.httpClient ?? httpClient;
  const tokenFn = deps.readOwnerToken ?? (() => readOwnerToken(path.join(repoRoot, '.env')));
  const initTokenFn = deps.initOwnerToken ?? (() => initOwnerToken(path.join(repoRoot, '.env')));
  const approvalDirFn = deps.approvalDir ?? (() => defaultApprovalDir());
  const routingDir = routingDirFor(repoRoot);
  // Menjalankan manager-failover.mjs (satu-satunya yang menyentuh model agent). Dapat diganti di tes lewat deps.runFailover.
  const runFailover = deps.runFailover ?? ((args) => new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(repoRoot, 'scripts', 'manager-failover.mjs'), ...args], { cwd: repoRoot, timeout: 90_000, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message).slice(0, 300))) : resolve(String(stdout))));
  }));

  // Mode pergi (tombol "Matikan aman"): menjalankan scripts/away-mode.mjs terpisah (proses ini ikut dimatikan pengawas setelah semua pekerjaan selesai). Dapat diganti di tes.
  const runAway = deps.runAway ?? ((args) => { const p = spawn(process.execPath, [path.join(repoRoot, 'scripts', 'away-mode.mjs'), ...args], { cwd: repoRoot, detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => {}); p.unref(); });
  // Pengirim balasan (browser) berjalan terpisah dan lepas dari server; dapat diganti di tes lewat deps.runPublish.
  const runPublish = deps.runPublish ?? (() => { const c = spawn(process.execPath, [path.join(repoRoot, 'scripts', 'engagement', 'reply-publish.mjs')], { cwd: repoRoot, detached: true, stdio: 'ignore', windowsHide: true }); c.unref(); });
  const engDir = path.join(repoRoot, 'workspace', 'agent', 'engagement');
  const readJsonFile = async (rel) => { try { return JSON.parse((await readFile(path.join(repoRoot, ...rel), 'utf8')).replace(/^\uFEFF/, '')); } catch { return null; } };
  async function awayState() {
    const [away, settings, autoPause, launcher] = await Promise.all([readJsonFile(['workspace', 'away.json']), readJsonFile(['workspace', 'orchestrator-settings.json']), readJsonFile(['workspace', 'auto-pause.json']), readJsonFile(['workspace', 'launcher-status.json'])]);
    return awayView({ away, paused: settings?.paused === true, autoPause, launcher });
  }

  const sameOrigin = (req) => {
    if (req.headers.host !== `127.0.0.1:${port}`) return false;
    const o = req.headers.origin;
    return !o || o === `http://127.0.0.1:${port}`;
  };
  async function readBody(req, limit = 32 * 1024) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > limit) throw Object.assign(new Error('terlalu besar'), { code: 413 }); chunks.push(c); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  }

  /** Verifikasi PIN dengan pembatas. Mengembalikan { ok } atau { status, error }. */
  function checkPin(pin) {
    const stored = readPinHash(envFile);
    if (!stored) return { status: 503, error: 'PIN owner belum diatur: jalankan "node scripts/owner-pin.mjs set" di terminal Anda lalu mulai ulang Office View' };
    const lock = limiter.check();
    if (lock.locked) return { status: 429, error: `terlalu banyak PIN salah; coba lagi dalam ${Math.ceil(lock.retryAfterMs / 60_000)} menit` };
    if (!verifyPin(String(pin ?? ''), stored)) { limiter.fail(); return { status: 403, error: 'PIN salah' }; }
    limiter.ok();
    return { ok: true };
  }

  async function pendingRoutings() {
    if (!existsSync(routingDir)) return [];
    const out = [];
    for (const n of await readdir(routingDir)) {
      if (!n.endsWith('.request.json')) continue;
      const id = n.replace('.request.json', '');
      if (!ID_RE.test(id) || existsSync(doneFile(routingDir, id))) continue;
      try {
        const r = JSON.parse((await readFile(path.join(routingDir, n), 'utf8')).replace(/^﻿/, ''));
        out.push({ identifier: id, issueId: r.issueId ?? null, reason: String(r.reason ?? '').slice(0, 300), forceStage: r.forceStage ?? null, readyAt: r.readyAt, requestedAt: r.requestedAt, managerAnswered: existsSync(path.join(routingDir, `${id}.json`)), cancelled: existsSync(cancelFile(routingDir, id)) });
      } catch { /* abaikan berkas rusak */ }
    }
    return out;
  }


  /**
   * Konten terblokir boleh "dibiarkan" ke antrean approval owner hanya bila paketnya lengkap untuk ditinjau: tahap QA, naskah + desain + render ada, dan QA menolak
   * (jalur accept-owner: owner yang memutuskan, tidak ada yang diposting). Selain itu tidak ada isi lengkap yang bisa diperlihatkan.
   */
  function leaveCheck(identifier, stageIndex) {
    if (STAGES[stageIndex] !== 'qa') return { ok: false, why: 'terhenti di tahap ' + (STAGES[stageIndex] ?? '?') + ', sebelum paket lengkap (belum ada isi lengkap untuk ditinjau)' };
    const outputs = path.join(repoRoot, 'workspace', 'agent');
    const dir = runDirOf(outputs, runKeyForMaster(outputs, identifier));
    for (const f of ['carousel.json', 'carousel-design.json', path.join('render', 'hashes.json')]) if (!existsSync(path.join(dir, f))) return { ok: false, why: 'paket belum lengkap: ' + f.split(path.sep).join('/') + ' tidak ada' };
    const qa = ['qa-result.json.accepted', 'qa-result.json'].map((f) => path.join(dir, f)).find((f) => existsSync(f));
    if (!qa) return { ok: false, why: 'belum ada hasil QA' };
    try { if (JSON.parse(readFileSync(qa, 'utf8').replace(/^﻿/, '')).passed === true) return { ok: false, why: 'QA tidak menolak; cukup di-retry' }; } catch { return { ok: false, why: 'hasil QA tidak terbaca' }; }
    return { ok: true };
  }

  /** Konten terblokir yang bisa di-retry (tahap sudah jelas) + perintah retry yang sudah antre. Hanya baca; tanpa LLM. */
  async function blockedState() {
    const st = (await readJsonFile(['workspace', 'orchestrator-state.json'])) ?? {};
    const live = [st.job, ...(st.followers ?? [])].filter((x) => x && x.phase !== 'blocked' && x.identifier);
    const liveIds = new Set(live.map((x) => x.identifier));
    const byId = new Map();
    for (const x of [st.job, ...(st.followers ?? []), ...(st.history ?? [])]) {
      if (!x || x.phase !== 'blocked' || !ID_RE.test(String(x.identifier ?? '')) || !(x.stageIndex >= 0) || liveIds.has(x.identifier)) continue;
      const prev = byId.get(x.identifier);
      if (!prev || (x.endedMs ?? 0) >= (prev.endedMs ?? 0)) byId.set(x.identifier, x);
    }
    const dir = path.join(repoRoot, 'workspace', 'commands');
    const queued = new Set();
    try { for (const n of readdirSync(dir)) { const m = /-(?:retry|accept-owner)-(EDU-[0-9]+)\.json$/.exec(n); if (m) queued.add(m[1]); } } catch { /* belum ada antrean */ }
    const blocked = [...byId.values()].map((x) => ({ identifier: x.identifier, stageIndex: x.stageIndex, reason: String(x.blockReason ?? '').slice(0, 200), queued: queued.has(x.identifier), leave: leaveCheck(x.identifier, x.stageIndex) }));
    return { blocked, queued: [...queued] };
  }

  /** Returns true when the request was handled here. */
  return async function handle(req, res, u, json) {
    if (!u.pathname.startsWith('/api/owner')) return false;
    try {
      if (u.pathname === '/api/owner/info' && req.method === 'GET') { json(res, 200, { enabled: true, pinSet: Boolean(readPinHash(envFile)), stages: ROUTE_STAGES }); return true; }
      if (u.pathname === '/api/owner/models' && req.method === 'GET') {
        const out = JSON.parse((await runFailover(['--status-json', '--agent', 'Manager'])).trim().split(/\r?\n/).pop());
        json(res, 200, { agent: 'Manager', ...out.Manager, now: now() });
        return true;
      }
      if (u.pathname === '/api/owner/away' && req.method === 'GET') { json(res, 200, { now: now(), ...(await awayState()) }); return true; }
      if (u.pathname === '/api/owner/blocked' && req.method === 'GET') { json(res, 200, { now: now(), ...(await blockedState()) }); return true; }
      if (u.pathname === '/api/owner/routing' && req.method === 'GET') { json(res, 200, { now: now(), pending: await pendingRoutings() }); return true; }
      if (req.method !== 'POST') { json(res, 405, { error: 'metode tidak didukung' }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: 'origin ditolak' }); return true; }
      const body = await readBody(req);

      // Matikan aman / lanjutkan. Tanpa PIN: aksi aman dan dapat dibalik (hanya menjeda pekerjaan); tetap loopback + same-origin.
      if (u.pathname === '/api/owner/away') {
        const { action } = body;
        if (action === 'on') {
          const hours = Number(body.hours ?? 0);
          if (!Number.isFinite(hours) || hours < 0 || hours > 72) { json(res, 400, { error: 'jam harus 0-72 (0 = sampai Anda lanjutkan)' }); return true; }
          if (body.power != null && !['shutdown', 'sleep'].includes(body.power)) { json(res, 400, { error: 'power harus shutdown atau sleep' }); return true; }
          if (body.mode != null && !['park', 'full'].includes(body.mode)) { json(res, 400, { error: 'mode harus park atau full' }); return true; }
          // Idempotent: klik ganda/permintaan ulang saat sudah dalam proses mematikan, aman ditutup, atau mode pergi TIDAK memulai proses kedua.
          const cur = await awayState();
          if (['menguras', 'aman', 'pergi'].includes(cur.phase)) { json(res, 200, { ok: true, started: false, already: true, phase: cur.phase }); return true; }
          const args = ['on', ...(hours > 0 ? ['--hours', String(hours)] : []), ...(body.power ? ['--power', body.power] : []), ...(body.mode ? ['--mode', body.mode] : [])];
          runAway(args);
          json(res, 200, { ok: true, started: true });
          return true;
        }
        if (action === 'off') { runAway(['off']); json(res, 200, { ok: true }); return true; }
        json(res, 400, { error: 'action harus on atau off' });
        return true;
      }
      // Retry semua konten terblokir sekaligus (satu tombol konfirmasi di TV). Aman dan dapat dibalik: hanya mengantrekan perintah yang sama dengan `orchestrator --retry`; orkestrator menerapkannya saat ada slot. Tanpa PIN.
      if (u.pathname === '/api/owner/retry-blocked') {
        const st = await blockedState();
        const want = Array.isArray(body.identifiers) ? body.identifiers.map(String) : null;
        const todo = st.blocked.filter((b) => !b.queued && (!want || want.includes(b.identifier)));
        const dir = path.join(repoRoot, 'workspace', 'commands');
        mkdirSync(dir, { recursive: true });
        todo.forEach((b, i) => writeFileSync(path.join(dir, `${now() + i}-retry-${b.identifier}.json`), JSON.stringify({ type: 'retry', id: b.identifier, at: now() + i, note: 'owner: retry dari TV' })));
        json(res, 200, { ok: true, queued: todo.map((b) => b.identifier), alreadyQueued: st.blocked.filter((b) => b.queued).map((b) => b.identifier) });
        return true;
      }
      // "Biarkan": konten terblokir dibawa ke antrean approval owner (accept-owner) dengan seluruh isinya; owner yang memutuskan. Tanpa PIN: tidak menyetujui apa pun dan tidak memposting.
      if (u.pathname === '/api/owner/leave-blocked') {
        const st = await blockedState();
        const want = Array.isArray(body.identifiers) ? body.identifiers.map(String) : null;
        const pick = st.blocked.filter((b) => !want || want.includes(b.identifier));
        const toApproval = []; const notEligible = [];
        const dir = path.join(repoRoot, 'workspace', 'commands');
        for (const [i, b] of pick.entries()) {
          if (b.queued) continue; // sudah ada perintah yang antre: klik ganda tidak menggandakan
          if (!b.leave.ok) { notEligible.push({ identifier: b.identifier, why: b.leave.why }); continue; }
          mkdirSync(dir, { recursive: true });
          writeFileSync(path.join(dir, `${now() + i}-accept-owner-${b.identifier}.json`), JSON.stringify({ type: 'accept-owner', id: b.identifier, at: now() + i, note: 'owner: dibiarkan dari TV; keputusan akhir di antrean approval' }));
          toApproval.push(b.identifier);
        }
        json(res, 200, { ok: true, toApproval, notEligible });
        return true;
      }
      if (u.pathname === '/api/owner/set-pin') {
        // Pengaturan PIN pertama kali dari panel; hanya selama belum ada PIN. Mengganti PIN = terminal (owner-pin.mjs set).
        if (readPinHash(envFile)) { json(res, 409, { error: 'PIN sudah diatur; untuk menggantinya jalankan "node scripts/owner-pin.mjs set" di terminal Anda' }); return true; }
        const pin = String(body.pin ?? '');
        if (pin.length < MIN_PIN || pin.length > 64) { json(res, 400, { error: `PIN harus ${MIN_PIN}-64 karakter` }); return true; }
        writePinHash(hashPin(pin), envFile);
        json(res, 200, { ok: true });
        return true;
      }

      if (u.pathname === '/api/owner/decide') {
        const { issueId, decision, note, stage, pin } = body;
        if (!UUID_RE.test(String(issueId ?? ''))) { json(res, 400, { error: 'issueId tidak valid' }); return true; }
        if (!['approve', 'reject'].includes(decision)) { json(res, 400, { error: 'decision harus approve atau reject' }); return true; }
        const text = typeof note === 'string' ? note.trim() : '';
        if (decision === 'reject' && !text) { json(res, 400, { error: 'alasan tolak wajib diisi' }); return true; }
        if (text.length > MAX_NOTE) { json(res, 400, { error: `alasan maksimal ${MAX_NOTE} karakter` }); return true; }
        if (stage != null && stage !== '' && !ROUTE_STAGES.includes(stage)) { json(res, 400, { error: `tahap tujuan harus ${ROUTE_STAGES.join(' atau ')} atau kosong (Manager menentukan)` }); return true; }
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        try {
          const company = (await (await fetch(`${base}/api/companies`)).json()).find((c) => /edukasi/i.test(c.name) && !/mega\s*class/i.test(c.name));
          if (!company) throw new DecideError('company EdukasiAI tidak ditemukan');
          // Pemakaian pertama: token owner dibuat otomatis setelah PIN lolos (sebelumnya langkah manual owner-approval.mjs init).
          let token = tokenFn();
          if (!token) { initTokenFn(); token = tokenFn(); }
          if (!token) throw new DecideError('token owner tidak dapat dibuat di .env');
          const r = await decideFn({
            client: clientFn(`${base}/api`, company.id), token, expectedToken: token, issueId, decision: decision === 'approve' ? 'approved' : 'rejected', note: text || undefined,
            approvalDir: approvalDirFn(), routing: decision === 'reject' ? { dir: routingDir, forceStage: stage || null } : null,
          });
          json(res, 200, { ok: true, decision, status: r.issueStatus, returnedTo: r.returnedTo, record: r.record?.record_id ?? null });
        } catch (e) {
          json(res, e instanceof DecideError || e instanceof ApprovalError ? 409 : 502, { error: String(e?.message ?? e).slice(0, 300) });
        }
        return true;
      }

      // Catat lead Mega Class (owner, dari chat WhatsApp). Butuh PIN; validasi skema oleh recordLead.
      if (u.pathname === '/api/owner/lead') {
        const { platform, content, segment, outcome, note, pin } = body;
        if (String(note ?? '').length > 500) { json(res, 400, { error: 'catatan terlalu panjang' }); return true; }
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        try { const l = recordLeadFn({ platform, content: content || null, segment: segment || null, outcome: outcome || 'baru', note: String(note ?? '') }, { now: new Date(now()) }); json(res, 200, { ok: true, id: l.id }); }
        catch (e) { json(res, 400, { error: String(e?.message ?? e).slice(0, 200) }); }
        return true;
      }

      // Mega Class: keputusan owner atas konten (approve/reject/revise). Butuh PIN. approve mencatat hash paket; posting hanya bila hash cocok dan saklar live menyala.
      if (u.pathname === '/api/owner/megaclass/decide') {
        const { id, decision, note, platforms, to, pin } = body;
        if (!/^MC-[0-9]{3,4}$/.test(String(id ?? ''))) { json(res, 400, { error: 'kode konten tidak valid' }); return true; }
        if (String(note ?? '').length > 800) { json(res, 400, { error: 'catatan terlalu panjang' }); return true; }
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        const r = megaDecisionFn({ id, decision, note: String(note ?? ''), platforms: Array.isArray(platforms) ? platforms.filter((p) => ['instagram', 'tiktok', 'threads'].includes(p)) : null, to, now: new Date(now()) });
        json(res, r.ok ? 200 : 409, r.ok ? { ok: true, decision: r.record.decision } : { error: r.error });
        return true;
      }

      // Mega Class: pengaturan penerbitan (jeda/lanjut, saklar live per platform). Butuh PIN. Default: dijeda dan live mati.
      if (u.pathname === '/api/owner/megaclass/publish') {
        const { action, platform, value, pin } = body;
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        const s = megaSettingsFns.read();
        if (action === 'pause') s.paused = true;
        else if (action === 'resume') s.paused = false;
        else if (action === 'live' && ['instagram', 'tiktok', 'threads'].includes(platform)) s.platforms[platform].live = value === true;
        else { json(res, 400, { error: 'aksi tidak dikenal' }); return true; }
        megaSettingsFns.write(s); json(res, 200, { ok: true, paused: s.paused, platforms: s.platforms });
        return true;
      }

      // Mega Class: metrik input owner (mis. views Instagram dari Insights). Butuh PIN; null bila dikosongkan, tidak pernah ditebak.
      if (u.pathname === '/api/owner/megaclass/metrics') {
        const { content, platform, views, likes, comments, shares, saves, pin } = body;
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        const num = (v) => (v === '' || v == null ? null : Number(v));
        try { megaMetricsFn({ content, platform, source: 'owner', metrics: { views: num(views), likes: num(likes), comments: num(comments), shares: num(shares), saves: num(saves) } }, { now: new Date(now()) }); json(res, 200, { ok: true }); }
        catch (e) { json(res, 400, { error: String(e?.message ?? e).slice(0, 200) }); }
        return true;
      }

      // Keputusan atas draf balasan komentar: approve (pakai draf), edit (owner menulis perbaikan; langsung siap kirim), skip. Butuh PIN.
      if (u.pathname === '/api/owner/reply-decide') {
        const { commentId, action, text, pin } = body;
        if (!/^[0-9a-f]{16}$/.test(String(commentId ?? ''))) { json(res, 400, { error: 'commentId tidak valid' }); return true; }
        if (String(text ?? '').length > 4000) { json(res, 400, { error: 'teks terlalu panjang' }); return true; }
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        try {
          const rec = makeDecision({ queue: loadQueue(engDir).queue, commentId, action, text, nowMs: now() });
          appendDecision(rec, path.join(engDir, 'reply-decisions.jsonl'));
          if (rec.action !== 'skip') { try { runPublish(); } catch { /* pengirim dijalankan ulang oleh pemicu berikutnya */ } }
          json(res, 200, { ok: true, state: rec.action === 'skip' ? 'dilewati' : 'siap-kirim', text: rec.text });
        } catch (e) {
          if (e instanceof ReplyError) json(res, e.code, { error: e.message }); else json(res, 500, { error: String(e?.message ?? e).slice(0, 300) });
        }
        return true;
      }

      if (u.pathname === '/api/owner/switch-model') {
        const { entry, pin } = body;
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        const info = JSON.parse((await runFailover(['--status-json', '--agent', 'Manager'])).trim().split(/\r?\n/).pop()).Manager;
        if (entry === 'auto') { await runFailover(['--unpin', '--agent', 'Manager']); json(res, 200, { ok: true, mode: 'otomatis' }); return true; }
        if (!info.chain.some((e) => e.id === entry)) { json(res, 400, { error: 'model tidak dikenal untuk Manager' }); return true; }
        const out = await runFailover(['--pin', entry, '--agent', 'Manager']);
        json(res, 200, { ok: true, mode: 'terkunci', entry, deferred: /sedang bekerja/.test(out) });
        return true;
      }
      if (u.pathname === '/api/owner/cancel-revision') {
        const { identifier, pin } = body;
        if (!ID_RE.test(String(identifier ?? ''))) { json(res, 400, { error: 'identifier tidak valid' }); return true; }
        const pc = checkPin(pin);
        if (!pc.ok) { json(res, pc.status, { error: pc.error }); return true; }
        const pend = (await pendingRoutings()).find((p) => p.identifier === identifier);
        if (!pend) { json(res, 404, { error: 'tidak ada revisi yang menunggu untuk berkas itu' }); return true; }
        if (now() >= pend.readyAt) { json(res, 409, { error: 'jendela batal 60 detik sudah lewat; revisi sedang dijadwalkan' }); return true; }
        mkdirSync(routingDir, { recursive: true });
        writeFileSync(cancelFile(routingDir, identifier), JSON.stringify({ at: now() }) + String.fromCharCode(10), 'utf8');
        json(res, 200, { ok: true, identifier });
        return true;
      }
      json(res, 404, { error: 'endpoint tidak dikenal' });
      return true;
    } catch (e) {
      json(res, e.code === 413 ? 413 : 400, { error: String(e?.message ?? e).slice(0, 200) });
      return true;
    }
  };
}
