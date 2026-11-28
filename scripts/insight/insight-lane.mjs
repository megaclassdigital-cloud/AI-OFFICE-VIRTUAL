// Weekly insight meeting + product pipeline. Run by the Marketing Manager agent wearing the Product Manager charter
// (divisions/edukasiai/agents/product-manager.md), because that agent already has the strongest model chain.
// Ticked from engagement/edu-engage-watch.mjs.
//   node scripts/insight/insight-lane.mjs status | once | setujui <week> "catatan" | tolak <week> "alasan"
// Only the owner runs setujui/tolak. Nothing here publishes, sells, spends, or sends anything outside this machine.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readiness, buildDigest, parseDirectives, checkProposal, nextStep, DIRECTIVE, DIRECTIVE_RE, PROPOSAL_SECTIONS, MAX_FAILS } from './insight-core.mjs';
import { checkSources } from '../marketing/report-check.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const API = process.env.PAPERCLIP_API || 'http://127.0.0.1:3177/api';
const DIR = path.join(ROOT, 'workspace/insight');
const f = (...p) => path.join(DIR, ...p);
const AGENT = 'Marketing Manager';
const COMPANY = 'Marketing Mega Class Digital';
const CHARTER = 'Untuk tugas ini Anda berperan sebagai Product Manager lintas divisi. Baca dulu piagamnya: ' + path.join(ROOT, 'divisions/edukasiai/agents/product-manager.md').split(path.sep).join('/');

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const readLines = (p) => { try { return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } };
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(p + '.tmp', p); };
const api = async (p, method = 'GET', body) => {
  const r = await fetch(API + p, { method, signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json' }, body: body ? Buffer.from(JSON.stringify(body)) : undefined });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${p}`);
  return r.json();
};

function loadInputs(root = ROOT) {
  const w = (p) => path.join(root, 'workspace', p);
  const history = readLines(w('agent/engagement/social-stats.jsonl'));
  const wa = readLines(w('marketing/coldreach/ledger.jsonl')); const mail = readLines(w('marketing/email/queue.jsonl'));
  const outreach = { waSent: wa.filter((x) => x.type === 'sent').length, emailSent: mail.filter((x) => x.status === 'terkirim').length, replies: mail.filter((x) => x.replied).length + wa.filter((x) => x.type === 'reply').length };
  const digest = buildDigest({ stats: readJson(w('agent/engagement/social-stats.json'), {}), comments: readLines(w('agent/engagement/comments.jsonl')), gsc: readJson(w('marketing/seo/gsc-latest.json'), null), outreach });
  return { history, digest };
}

const abs = (p) => p.replace(/\\/g, '/');

function meetingTask(week, digest) {
  return {
    title: `Rapat insight lintas divisi ${week}`,
    description: [
      CHARTER,
      'Anda memimpin rapat insight mingguan sebagai pemilik bisnis dan strategi pasar. Dua lini jualan berdiri sendiri tetapi saling menguatkan: Mega Class Digital menjual jasa pembuatan website; EdukasiAI menjual produk digital murah (belum ada produk). Konten Mega Class mendukung jasa website.',
      'DATA (dibaca kode; hanya ini yang boleh dipakai sebagai angka):', digest.text, '',
      'Jawab ringkas dalam bahasa Indonesia: "Tren yang terbukti", "Hipotesis minggu ini" (satu variabel per eksperimen), "Sinergi" (cara divisi saling mengirim perhatian, data, atau calon pembeli tanpa merusak fokus masing-masing), "Yang belum diketahui". Sampel kecil wajib disebut sebagai dugaan.',
      `Lalu tulis arahan strategi bila memang perlu (boleh tidak ada), maksimal ${DIRECTIVE.perDivision} per divisi, tiap baris persis:`,
      'ARAHAN edukasiai|marketing|megaclassdigital: <perintah konkret, maks 300 huruf> | bukti: <ID dari data, pisahkan koma>',
      'Kode menolak arahan tanpa ID bukti yang ada di data. Jangan membuat berkas, jangan mengirim atau menerbitkan apa pun.',
    ].join('\n'),
  };
}

function productTask(week, digest, meetingNote) {
  const file = abs(f('produk', `pengajuan-${week}.md`));
  return {
    title: `Pengajuan produk digital ${week}`,
    description: [
      CHARTER,
      'Rancang SATU produk digital yang layak diajukan ke owner untuk dijual EdukasiAI. Boleh murah. Pembeli di Indonesia. Nilai: bukti permintaan, kemudahan dibuat tim agen, biaya, harga pesaing, cara jual tanpa iklan, kaitan dengan jasa website Mega Class.',
      'Baca bila ada: ' + abs(path.join(ROOT, 'workspace/marketing/produk/usulan-produk-edukasiai.md')) + ' (usulan lama; perbaiki, jangan menyalin klaim yang tidak terbukti).',
      'Cari bukti nyata (WebSearch/WebFetch atau node ' + abs(path.join(ROOT, 'scripts/marketing/browse.mjs')) + ' search|open). Setiap kompetitor dan harga wajib punya URL yang benar-benar Anda buka. Dilarang mengarang volume pencarian, jumlah pembeli, testimoni, atau janji hasil.',
      'DATA INTERNAL (kutip dengan ID dalam kurung siku, mis. [ED-TOP1]):', digest.text, '',
      meetingNote ? 'CATATAN RAPAT MINGGU INI:\n' + meetingNote.slice(0, 2500) : '',
      `TULIS satu berkas UTF-8 di ${file} dengan judul bagian persis: ${PROPOSAL_SECTIONS.map((s) => '"## ' + s + '"').join(', ')}.`,
      '"Uji 14 hari" memuat angka lanjut atau berhenti. "Yang dibutuhkan dari owner" menyebut platform (mis. lynk.id), akses, dan keputusan harga. Anda tidak membuat akun, tidak menjual, tidak memposting.',
      `Setelah selesai balas: PENGAJUAN: ${file}`,
    ].filter(Boolean).join('\n'),
  };
}

async function company() {
  const c = (await api('/companies')).find((x) => x.name === COMPANY);
  if (!c) throw new Error(`company ${COMPANY} tidak ada`);
  const agent = (await api(`/companies/${c.id}/agents`)).find((a) => a.name === AGENT);
  return { c, agent };
}

function ownerQueue(root, line) {
  const p = path.join(root, 'loop/OWNER-QUEUE.md');
  try { fs.appendFileSync(p, `\n- ${line}\n`); } catch { /* optional */ }
}

export async function tickInsight({ nowMs = Date.now(), log = console.log } = {}) {
  const state = readJson(f('state.json'), {});
  const products = readJson(f('products.json'), []);
  const { history, digest } = loadInputs();
  const ready = readiness(history, nowMs);
  const step = nextStep(state, { nowMs, ready, products });
  const save = (s) => writeJson(f('state.json'), { ...s, ready, checkedAt: new Date(nowMs).toISOString() });

  if (step.action === 'wait') { save(state); return step.reason; }

  if (step.action === 'check') {
    const cur = state.current;
    const issue = await api(`/issues/${cur.issueId}`);
    const comments = (await api(`/issues/${cur.issueId}/comments`)).map((c) => String(c.body)).reverse();
    const open = !['done', 'cancelled', 'blocked'].includes(issue.status);
    const marker = cur.kind === 'meeting' ? new RegExp(DIRECTIVE_RE.source, 'im') : /PENGAJUAN:\s*\S+\.md/i;
    const body = comments.find((b) => marker.test(b)) ?? comments[0] ?? '';
    const stale = nowMs - Date.parse(cur.at) > 2 * 3600e3;
    if (open && !marker.test(body) && !stale) return `menunggu ${cur.kind}`;
    const s = { ...state, current: null };
    let ok = false; let note = '';
    if (cur.kind === 'meeting') {
      ok = marker.test(body) || (issue.status === 'done' && /Sinergi/i.test(body));
      if (ok) {
        const { accepted, rejected } = parseDirectives(body, new Set(cur.ids));
        if (accepted.length) writeJson(f('directives.json'), { week: cur.week, createdAt: new Date(nowMs).toISOString(), expiresAt: new Date(nowMs + DIRECTIVE.ttlDays * 86400e3).toISOString(), items: accepted });
        fs.mkdirSync(path.join(ROOT, 'reports/insight'), { recursive: true });
        fs.writeFileSync(path.join(ROOT, 'reports/insight', `rapat-${cur.week}.md`), `# Rapat insight ${cur.week}\n\n${body}\n\n## Diperiksa kode\nDisebarkan: ${accepted.length}. Ditolak: ${rejected.length}${rejected.map((r) => `\n- ${r.division}: ${r.why}: ${r.text}`).join('')}\n`);
        s.meetingWeek = cur.week; s.meetingNote = body.slice(0, 3000); note = `${accepted.length} arahan disebarkan, ${rejected.length} ditolak`;
      }
    } else {
      const file = f('produk', `pengajuan-${cur.week}.md`);
      const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      let r = text ? checkProposal(text, new Set(cur.ids)) : { ok: false, reason: 'berkas pengajuan tidak ada' };
      if (r.ok) r = await checkSources(text);
      ok = r.ok;
      if (ok) {
        fs.mkdirSync(path.join(ROOT, 'reports/produk'), { recursive: true });
        fs.copyFileSync(file, path.join(ROOT, 'reports/produk', `PENGAJUAN-${cur.week}.md`));
        writeJson(f('products.json'), [...products, { week: cur.week, status: 'diajukan', file: `reports/produk/PENGAJUAN-${cur.week}.md`, at: new Date(nowMs).toISOString() }]);
        ownerQueue(ROOT, `PRODUK ${cur.week} menunggu keputusan: reports/produk/PENGAJUAN-${cur.week}.md. Setujui: \`node scripts/insight/insight-lane.mjs setujui ${cur.week} "catatan"\`; tolak: ganti \`setujui\` dengan \`tolak\`.`);
        s.productWeek = cur.week; note = 'pengajuan masuk antrean owner';
      } else { note = r.reason; if (text) fs.renameSync(file, file.replace(/\.md$/, '.ditolak.md')); }
    }
    const failKey = `fail_${cur.kind}`;
    if (ok) s[failKey] = 0;
    else { s[failKey] = (s[failKey] ?? 0) + 1; if (s[failKey] >= MAX_FAILS) { s[cur.kind === 'meeting' ? 'meetingWeek' : 'productWeek'] = cur.week; s[failKey] = 0; } }
    if (open) await api(`/issues/${cur.issueId}`, 'PATCH', { status: ok ? 'done' : 'cancelled' }).catch(() => {});
    save(s); log(`insight ${cur.kind} ${cur.week}: ${ok ? 'selesai' : 'gagal'} (${note})`);
    return note;
  }

  const { c, agent } = await company();
  if (!agent) return `agen ${AGENT} tidak ada`;
  if (['paused', 'error'].includes(agent.status)) await api(`/agents/${agent.id}/resume`, 'POST', {});
  const task = step.action === 'meeting' ? meetingTask(step.week, digest) : productTask(step.week, digest, state.meetingNote);
  const issue = await api(`/companies/${c.id}/issues`, 'POST', { ...task, assigneeAgentId: agent.id, status: 'todo', priority: 'low' });
  save({ ...state, current: { kind: step.action, week: step.week, issueId: issue.id, ids: [...digest.ids], at: new Date(nowMs).toISOString() } });
  log(`insight: tugas ${step.action} ${step.week} dibuat`);
  return `tugas ${step.action} dibuat`;
}

/** Owner decision on a proposal. */
export function decide(week, verdict, note = '', root = ROOT) {
  const p = path.join(root, 'workspace/insight/products.json');
  const products = readJson(p, []);
  const item = products.find((x) => x.week === week && x.status === 'diajukan');
  if (!item) throw new Error(`tidak ada pengajuan ${week} yang menunggu`);
  item.status = verdict === 'setujui' ? 'disetujui' : 'ditolak'; item.note = note; item.decidedAt = new Date().toISOString();
  writeJson(p, products);
  return item;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd = 'status', week, note] = process.argv.slice(2);
  if (cmd === 'once') console.log(await tickInsight());
  else if (cmd === 'setujui' || cmd === 'tolak') console.log(JSON.stringify(decide(week, cmd, note)));
  else {
    const { history } = loadInputs();
    console.log(JSON.stringify({ kesiapan: readiness(history, Date.now()), state: readJson(f('state.json'), {}).current ?? null, produk: readJson(f('products.json'), []) }, null, 1));
  }
}
