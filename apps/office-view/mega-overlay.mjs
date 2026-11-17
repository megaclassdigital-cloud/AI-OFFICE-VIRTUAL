// mega-overlay.mjs — pekerjaan Mega yang dikerjakan/ditunggu KODE (orkestrator) harus terlihat di meja agennya, walau agen idle di Paperclip.
// Dua kasus: (1) tahap berjalan (issue dibuat, run Paperclip belum mulai atau sudah selesai tetapi tahap belum ditutup kode), (2) render oleh kode.
import { STAGES, STAGE_AGENT, LIMITS } from '../../scripts/megaclass/pipeline-core.mjs';

export function megaOverlayFor(agentName, jobs, plan = [], nowMs = Date.now(), flow = {}) {
  // Riset (Researcher) dan perencanaan (Manager) juga dijalankan orkestrator sebelum konten masuk jalur produksi.
  const live = (x, ms) => x?.phase === 'running' && nowMs - (x.startedMs ?? 0) >= 0 && nowMs - (x.startedMs ?? 0) < ms;
  if (agentName === 'Researcher' && live(flow.research, 30 * 60_000)) return { id: 'research', identifier: 'RISET', title: 'Mencari berita segar (≤48 jam)' };
  if (agentName === 'Manager' && live(flow.planning, 40 * 60_000)) return { id: 'planning', identifier: 'RENCANA', title: 'Menyusun rencana konten' };
  for (const j of jobs ?? []) {
    if (j.phase === 'rendering') {
      const video = plan.find((p) => p.id === j.id)?.format === 'video-faceless';
      if (agentName === (video ? 'Video Editor' : 'Designer')) return { id: `render:${j.id}`, identifier: j.id, title: video ? 'Merender video (kode)' : 'Merender slide (kode)' };
    }
    if (j.phase === 'running' && j.stageIndex >= 0 && STAGE_AGENT[STAGES[j.stageIndex]] === agentName) {
      const age = nowMs - (j.stageStartedMs ?? 0);
      if (age >= 0 && age < (LIMITS.stageTimeoutMs ?? 45 * 60_000)) return { id: `stage:${j.id}:${STAGES[j.stageIndex]}`, identifier: j.id, title: `Mengerjakan tahap ${STAGES[j.stageIndex]}` };
    }
  }
  return null;
}
