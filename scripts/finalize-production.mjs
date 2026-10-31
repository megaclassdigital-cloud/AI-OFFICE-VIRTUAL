#!/usr/bin/env node
// finalize-production.mjs — deterministic hand-off of a finished production to the owner approval gate.
// All provenance lives on ONE issue (the production/master issue): documents, verify_candidate records, render seal, QA result, handoff.
// Steps (code, not LLM): attach docs -> verify_candidate per verified candidate -> render_carousel (seal) -> qa_submit_result -> handoff_to_owner.
// The QA *judgement* (textOk/designOk) always comes from the QA agent's own accepted result; this script never invents it.
// Usage: node scripts/finalize-production.mjs EDU-27 [--text-ok true --design-ok true]   (flags only override a missing QA judgement)
import { readFileSync, existsSync, readdirSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readValidOverride, llmWithOverride, overrideComment } from './owner-override.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'http://127.0.0.1:3177/api';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, ''));

/** Pure: QA judgement from the QA agent's accepted result. Returns { textOk, designOk } or null. */
export function llmFromQaResult(q, override = {}) {
  const r = q?.llmReview;
  if (r && typeof r.textOk === 'boolean' && typeof r.designOk === 'boolean') return { textOk: r.textOk, designOk: r.designOk };
  if (typeof override.textOk === 'boolean' && typeof override.designOk === 'boolean') return { textOk: override.textOk, designOk: override.designOk };
  return null;
}

/**
 * Pure: API dokumen Paperclip (format markdown) mengubah escape \n \r \t di dalam teks menjadi karakter kontrol sungguhan, sehingga JSON yang disimpan lewat PUT rusak
 * ("Bad control character in string literal"). Tulis escape itu sebagai \uXXXX (nilai setelah JSON.parse sama persis) supaya tidak disentuh. Dibuktikan pada EDU-171 (23 Okt 2026).
 */
export function escapeControlForDoc(jsonText) {
  const BS = String.fromCharCode(92);
  const MAP = { n: BS + 'u000a', r: BS + 'u000d', t: BS + 'u0009' };
  // Pasangan escape dibaca berurutan, jadi "\\\\n" (garis miring ganda lalu huruf n) tidak salah terbaca sebagai baris baru.
  return String(jsonText).replace(/\\([\s\S])/g, (m, c) => MAP[c] ?? m);
}

/** Pure: id kandidat yang BENAR-BENAR dikutip carousel (di mana pun muncul "candidateId"). */
export function citedCandidateIds(carousel) {
  const cited = new Set(); if (carousel) JSON.stringify(carousel).replace(/"candidateId"\s*:\s*"([^"]+)"/g, (m, id) => { cited.add(id); return m; });
  return cited;
}

/**
 * Pure: plugin QA menolak paket bila catatan verify_candidate (cek langsung SAAT FINALISASI) berbeda dari hasil verifikasi yang tertulis. Kandidat "verified" yang TIDAK dipakai carousel
 * dan kini gagal cek langsung (URL mati/tanggal) diturunkan menjadi "rejected" dengan status cek yang sebenarnya, supaya sumber yang tidak dipakai tidak menggagalkan paket.
 * Kandidat yang DIKUTIP carousel tidak disentuh: sumber yang dipakai harus benar-benar valid (bila tidak, paket memang harus ditolak).
 */
export function reconcileVerification(verification, fresh, cited) {
  const demoted = [];
  const results = (verification?.results ?? []).map((r) => {
    if (r.status !== 'verified' || cited.has(r.candidateId)) return r;
    const f = fresh?.[r.candidateId]; if (!f) return r;
    const same = f.urlOk === r.checks?.urlReachable?.ok && f.dateOk === r.checks?.dateWithinWindow?.ok;
    if (same && f.urlOk && f.dateOk) return r;
    demoted.push(r.candidateId);
    const why = [!f.urlOk ? 'URL tidak terjangkau saat finalisasi' : null, !f.dateOk ? 'tanggal di luar jendela saat finalisasi' : null].filter(Boolean).join('; ');
    return { ...r, status: 'rejected', reason: `Tidak dipakai carousel; cek ulang saat finalisasi gagal (${why}).`, checks: { ...r.checks, urlReachable: { ...r.checks.urlReachable, ok: f.urlOk }, dateWithinWindow: { ...r.checks.dateWithinWindow, ok: f.dateOk } } };
  });
  return { verification: { ...verification, results }, demoted };
}

/** Pure: which candidates need a verify_candidate record, with the published date taken from the research output. */
export function verificationTargets(verification, research) {
  const byId = new Map((research?.candidates ?? []).map((c) => [c.id, c]));
  return (verification?.results ?? []).filter((r) => r.status === 'verified').map((r) => ({ candidateId: r.candidateId, url: r.url, published_at: byId.get(r.candidateId)?.published_at ?? r.checks?.dateWithinWindow?.publishedAt ?? '' }));
}

async function main() {
  const a = process.argv.slice(2);
  const prod = a[0];
  if (!/^EDU-[0-9]+$/.test(prod ?? '')) { console.error('Pemakaian: node scripts/finalize-production.mjs EDU-27'); return 2; }
  const runKey = a.includes('--run') ? a[a.indexOf('--run') + 1] : prod; // folder run (EDU-49/revision-N untuk revisi); prod = identifier issue master Paperclip
  if (!/^EDU-[0-9]+(?:\/revision-[0-9]+)?$/.test(runKey)) { console.error('--run tidak valid'); return 2; }
  const flag = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] === 'true' : undefined);
  const dir = path.join(ROOT, 'workspace', 'agent', 'runs', ...runKey.split('/'));
  const j = async (p, o) => { const r = await fetch(API + p, o); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
  const jb = (b) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(b), 'utf8') });
  const log = (m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

  const company = (await j('/companies')).find((c) => /edukasi/i.test(c.name));
  const agents = await j(`/companies/${company.id}/agents`);
  const issues = await j(`/companies/${company.id}/issues`);
  const master = issues.find((i) => i.identifier === prod);
  if (!master) throw new Error(`issue produksi ${prod} tidak ditemukan`);
  const project = (await j(`/companies/${company.id}/projects`))[0];
  const runs = await j(`/companies/${company.id}/heartbeat-runs?limit=300`);
  const ctxFor = (name) => {
    const ag = agents.find((x) => x.name === name);
    const run = runs.find((r) => r.agentId === ag.id);
    if (!run) throw new Error(`tidak ada run untuk ${name}`);
    return { companyId: company.id, agentId: ag.id, runId: run.id, projectId: project.id };
  };
  async function tool(name, parameters, who) {
    const r = await fetch(`${API}/plugins/tools/execute`, jb({ tool: `aao-approval-gate:${name}`, parameters, runContext: ctxFor(who) }));
    const x = await r.json().catch(() => ({}));
    return x.result?.data ?? x.result ?? x;
  }

  const research = readJson(path.join(dir, 'research-output.json'));
  let verification = readJson(path.join(dir, 'verification-result.json'));
  const carousel = readJson(path.join(dir, 'carousel.json'));
  const design = readJson(path.join(dir, 'carousel-design.json'));
  // Penjaga terakhir sebelum paket ke owner: semua gambar harus asli (manifest + bukti merek). Tidak ada gambar pengganti yang lolos.
  {
    const { checkAssets } = await import('./asset-gate.mjs');
    const templates = readJson(path.join(ROOT, 'divisions', 'edukasiai', 'brand', 'templates.json')).templates;
    const manifestFile = path.join(dir, 'assets-manifest.json');
    const assetErrors = checkAssets({ design, templates, manifest: existsSync(manifestFile) ? readJson(manifestFile) : null, identifier: runKey, carousel, rootDir: ROOT });
    if (assetErrors.length) throw new Error(`aset gambar tidak lolos: ${assetErrors.join(' | ').slice(0, 400)}`);
  }
  const qaFile = ['qa-result.json.accepted', 'qa-result.json'].map((f) => path.join(dir, f)).find((f) => existsSync(f));
  const ownerOverride = readValidOverride(dir); // keputusan owner terikat hash hasil QA; hasil QA asli tidak diubah
  const llm = llmWithOverride(llmFromQaResult(qaFile ? readJson(qaFile) : null, { textOk: flag('--text-ok'), designOk: flag('--design-ok') }), ownerOverride);
  if (!llm) throw new Error('penilaian QA (llmReview.textOk/designOk) tidak ada; QA harus menulisnya, atau beri --text-ok/--design-ok secara sadar');
  const id = master.id;
  const qaAgent = agents.find((x) => x.name === 'QA'); const managerAgent = agents.find((x) => x.name === 'Manager');
  log(`produksi ${prod} (issue ${id.slice(0, 8)}); penilaian QA: ${JSON.stringify(llm)}`);

  // Handoff harus bertransisi dari in_progress. QA dipause sementara supaya penugasan ini tidak membangunkannya (pola yang sama dengan e2e-fixture).
  const wasQaStatus = qaAgent.status;
  // PENANDA JEDA: bila proses ini mati mendadak di tengah (RAM habis, orkestrator di-restart, batas waktu) blok "finally" di bawah tidak berjalan dan QA tertinggal berstatus
  // "paused manual" selamanya: semua tahap QA berikutnya langsung terblokir ("original assignee is not invokable"). Penanda ini memungkinkan orkestrator memulihkannya sendiri
  // (membedakan jeda milik finalisasi dari jeda yang sengaja dibuat owner).
  const pauseMark = path.join(ROOT, 'workspace', 'finalize-qa-pause.json');
  if (wasQaStatus !== 'paused') { try { writeFileSync(pauseMark, JSON.stringify({ at: Date.now(), pid: process.pid, agentId: qaAgent.id })); } catch { /* pemulihan tanpa penanda tetap manual */ } await j(`/agents/${qaAgent.id}/pause`, jb({})); }
  let handedOff = false; // true setelah handoff berhasil (issue master lalu milik Manager); selain itu issue master dikembalikan ke keadaan "parkir" di blok finally
  try {
  await fetch(`${API}/issues/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assigneeAgentId: qaAgent.id, status: 'in_progress' }) });
  // 1. documents on the production issue
  const existingDocs = await j(`/issues/${id}/documents`);
  const docList = Array.isArray(existingDocs) ? existingDocs : existingDocs.documents ?? [];
  for (const [key, body] of [['research-output', research], ['verification-result', verification], ['carousel', carousel], ['carousel-design', design]]) {
    const have = docList.find((d) => d.key === key);
    if (have) {
      // Plugin tidak mendukung pembaruan dokumen: bila isinya sama lewati (idempoten), bila beda hentikan dengan pesan jelas.
      let same = false; try { same = JSON.stringify(JSON.parse(have.body ?? have.latestBody ?? 'null')) === JSON.stringify(body); } catch { same = false; }
      if (same) { log(`attach ${key}: sudah ada (sama), dilewati`); continue; }
      // Dokumen sudah ada tetapi BERBEDA. Bila produksi BELUM diserahkan ke owner (tidak ada dokumen "handoff"), ini hanya putaran revisi QA di dalam produksi yang sama
      // (percobaan finalisasi sebelumnya sempat melampirkan versi lama): perbarui sebagai REVISI BARU lewat API dokumen (riwayat revisi tetap tersimpan, tidak ada yang hilang).
      // Setelah handoff ke owner dokumen dikunci: hentikan seperti semula (buat produksi baru, jangan menimpa konten yang sudah diajukan).
      if (docList.some((d) => d.key === 'handoff')) throw new Error(`dokumen ${key} sudah ada di issue produksi dan berbeda; buat produksi baru, bukan menimpa`);
      const put = await fetch(`${API}/issues/${id}/documents/${key}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ title: have.title ?? key, format: have.format ?? 'markdown', body: escapeControlForDoc(JSON.stringify(body)), baseRevisionId: have.latestRevisionId }), 'utf8') });
      if (!put.ok) throw new Error(`dokumen ${key} berbeda dan pembaruan revisi gagal (HTTP ${put.status}); buat produksi baru`);
      log(`attach ${key}: diperbarui sebagai revisi baru (belum diserahkan ke owner)`);
      continue;
    }
    const r = await tool('attach_file', { issueId: id, key, body: JSON.stringify(body) }, 'Researcher');
    log(`attach ${key}: ${r.ok === true ? 'ok' : JSON.stringify(r).slice(0, 160)}`);
    if (r.ok !== true) throw new Error(`gagal melampirkan ${key}`);
  }
  // 2. deterministic verification records (code, not LLM)
  // Jendela tanggal dihitung sejak VERIFIKASI dilakukan, bukan sejak finalisasi: bila produksi tertunda (laptop mati, Paperclip/plugin putus, kuota model) berhari-hari,
  // berita yang valid saat diverifikasi tidak boleh gugur hanya karena waktu menunggu. Pergeseran = hari penuh sejak berkas verifikasi diterima (tercatat di log).
  const verifiedAt = (() => { for (const n of ['verification-result.json.accepted', 'verification-result.json']) { try { return statSync(path.join(dir, n)).mtimeMs; } catch { /* coba berkas berikutnya */ } } return Date.now(); })();
  const delayDays = Math.max(0, Math.ceil((Date.now() - verifiedAt) / 86_400_000) - 1 + 1); // dibulatkan ke atas + toleransi bawaan jendela plugin (kandidat yang lolos saat diverifikasi harus tetap lolos)
  const windowDays = (verification.windowDays ?? 7) + delayDays;
  if (delayDays > 0) log(`jendela tanggal digeser +${delayDays} hari (verifikasi dilakukan ${delayDays} hari lalu; produksi tertunda)`);
  const fresh = {}; // hasil cek langsung per kandidat (untuk rekonsiliasi di bawah)
  for (const t of verificationTargets(verification, research)) {
    const r = await tool('verify_candidate', { issueId: id, url: t.url, published_at: t.published_at, windowDays }, 'Verifier');
    if (r.ok === true) fresh[t.candidateId] = { urlOk: r.checks?.urlReachable?.ok === true, dateOk: r.checks?.dateWithinWindow?.ok === true };
    log(`verify ${t.candidateId}: ${r.ok === true ? `url=${r.checks?.urlReachable?.ok} tanggal=${r.checks?.dateWithinWindow?.ok}` : JSON.stringify(r).slice(0, 160)}`);
  }
  // Rekonsiliasi: kandidat verified yang TIDAK dikutip carousel dan gagal cek langsung diturunkan menjadi rejected (berkas + dokumen issue), supaya sumber yang tidak dipakai
  // tidak menggagalkan paket (plugin QA menuntut catatan verify_candidate sama dengan hasil verifikasi). Sumber yang dikutip tidak disentuh.
  {
    const rec = reconcileVerification(verification, fresh, citedCandidateIds(carousel));
    if (rec.demoted.length) {
      verification = rec.verification;
      for (const n of ['verification-result.json', 'verification-result.json.accepted']) { const p = path.join(dir, n); if (existsSync(p)) writeFileSync(p, JSON.stringify(verification, null, 2) + '\n', 'utf8'); }
      const dl = await j(`/issues/${id}/documents`); const have = (Array.isArray(dl) ? dl : dl.documents ?? []).find((d) => d.key === 'verification-result');
      if (have && !(Array.isArray(dl) ? dl : dl.documents ?? []).some((d) => d.key === 'handoff')) {
        const put = await fetch(`${API}/issues/${id}/documents/verification-result`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ title: have.title ?? 'verification-result', format: have.format ?? 'markdown', body: escapeControlForDoc(JSON.stringify(verification)), baseRevisionId: have.latestRevisionId }), 'utf8') });
        if (!put.ok) throw new Error(`pembaruan verification-result gagal (HTTP ${put.status})`);
      }
      log(`rekonsiliasi: kandidat tidak dipakai carousel dan gagal cek langsung diturunkan menjadi rejected: ${rec.demoted.join(', ')}`);
    }
  }
  // 3. render seal (the plugin RPC is capped at ~30 s on this machine; the worker keeps going, so we wait for the render to settle)
  const renderDir = path.join(ROOT, 'workspace', 'issues', id, 'render');
  const t0 = Date.now();
  const rr = await tool('render_carousel', { issueId: id, designPath: `agent/runs/${runKey}/carousel-design.json` }, 'Designer');
  log(`render_carousel: ${rr.sealed === true ? 'tersegel' : (rr.error ? 'RPC habis waktu, menunggu worker' : JSON.stringify(rr).slice(0, 160))}`);
  if (rr.sealed !== true) {
    let stable = 0; let last = '';
    for (let i = 0; i < 24 && stable < 3; i++) {
      await sleep(8000);
      const files = existsSync(renderDir) ? readdirSync(renderDir).filter((f) => /\.png$/.test(f)).map((f) => `${f}:${statSync(path.join(renderDir, f)).mtimeMs}`).join('|') : '';
      const fresh = files && readdirSync(renderDir).some((f) => statSync(path.join(renderDir, f)).mtimeMs >= t0 - 1000);
      if (fresh && files === last) stable += 1; else { stable = 0; last = files; }
    }
    await sleep(10000);
  }
  // 4. QA (retry while the seal is still being written)
  let qa;
  for (let i = 0; i < 6; i++) {
    qa = await tool('qa_submit_result', { issueId: id, llm }, 'QA');
    log(`qa_submit_result (${i + 1}): ${JSON.stringify(qa).slice(0, qa?.action === 'pass' ? 260 : 1500)}`); // bila tidak lolos, sertakan rincian cek deterministik (bukan hanya ringkasan)
    // Segel render belum selesai ATAU RPC plugin habis waktu (30 dtk; laptop berat): coba lagi, jangan menggagalkan finalisasi karena kemacetan sesaat.
    if (!/belum ada hasil render|segel|timed out|habis waktu/i.test(JSON.stringify(qa))) break;
    await sleep(15000);
  }
  // Owner/kantor sudah memutuskan menyerahkan paket ke approval (override terikat hash): hitungan putaran plugin bisa tertinggal dari hitungan orkestrator
  // (mis. QA menolak lewat jalur lain). Panggil ulang sampai jatah plugin habis (maks 3x): hasilnya pass atau needs_human -> quotaHandoff. Cek deterministik tidak dilewati.
  for (let i = 0; ownerOverride && /^return_to_/.test(qa?.action ?? '') && qa?.quotaHandoff !== true && i < 3; i++) {
    qa = await tool('qa_submit_result', { issueId: id, llm }, 'QA');
    log(`qa_submit_result (override ${i + 1}): ${JSON.stringify(qa).slice(0, 400)}`);
  }
  if (qa?.action !== 'pass' && qa?.quotaHandoff !== true) { console.log(JSON.stringify({ ok: false, step: 'qa_submit_result', qa })); return 1; }
  if (qa?.quotaHandoff === true) log('jatah revisi QA habis: paket diteruskan ke antrean approval owner dengan penanda dan daftar temuan');
  // 5. hand-off
  // Selama render/QA berjalan (bisa puluhan detik), pemulihan eksekusi Paperclip dapat memblokir issue karena penerimanya (QA) sengaja dipause: pastikan in_progress tepat sebelum handoff.
  await fetch(`${API}/issues/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assigneeAgentId: qaAgent.id, status: 'in_progress' }) });
  // Dokumen handoff dari paket sebelumnya (mis. versi asli sebelum revisi) membuat Paperclip menolak pembaruan tanpa baseRevisionId (kasus EDU-276).
  // handoff_to_owner selalu menulis ulang dokumen ini dari paket yang sekarang, jadi yang lama dibuang dulu.
  await fetch(`${API}/issues/${id}/documents/handoff`, { method: 'DELETE' }).catch(() => {});
  const ho = await tool('handoff_to_owner', { issueId: id }, 'QA');
  if (ho.ok === true && ownerOverride) await fetch(`${API}/issues/${id}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ body: overrideComment(ownerOverride) }), 'utf8') }).catch(() => {});
  log(`handoff_to_owner: ${JSON.stringify(ho).slice(0, 260)}`);
  if (ho.ok === true) {
    handedOff = true;
    // Manager = pengelola: paket diserahkan ke Manager untuk laporan akhir; keputusan tetap di Owner (owner-decide).
    await fetch(`${API}/issues/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assigneeAgentId: managerAgent.id }) });
    log('diserahkan ke Manager untuk laporan akhir');
  }
  // Alasan penolakan handoff ikut dicetak: orkestrator hanya membaca baris terakhir stdout, jadi tanpa ini blokir tampak tanpa sebab ("ok":false saja).
  console.log(JSON.stringify({ ok: ho.ok === true, step: ho.ok === true ? undefined : 'handoff_to_owner', status: ho.status, contentHash: ho.contentHash, ...(ho.ok === true ? {} : { error: String(ho.error ?? ho.reason ?? (ho.errors ? JSON.stringify(ho.errors) : '')).slice(0, 220) }), issue: prod, issueId: id }));
  return ho.ok === true ? 0 : 1;
  } finally {
    // Finalisasi gagal/berhenti: issue master TIDAK boleh tertinggal ditugaskan ke QA berstatus in_progress/blocked (QA tampak "butuh manusia" di Pojok Bug). Kembalikan ke parkir (seperti parkMaster orkestrator).
    if (!handedOff) await fetch(`${API}/issues/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assigneeAgentId: null, status: 'backlog' }) }).catch(() => {});
    if (wasQaStatus !== 'paused') { await j(`/agents/${qaAgent.id}/resume`, jb({})).catch(() => {}); try { unlinkSync(pauseMark); } catch { /* sudah hilang */ } }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { process.exitCode = await main().catch((e) => { console.log(JSON.stringify({ ok: false, error: String(e.message ?? e) })); return 1; }); }
