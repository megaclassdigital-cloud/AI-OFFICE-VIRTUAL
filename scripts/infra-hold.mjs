// infra-hold.mjs — pure decision: should the orchestrator hold NEW agent runs because the approval-gate plugin is down?
// Every agent finishes its stage through plugin tools (complete_stage, qa_submit_result, ...). A run started while the plugin is not ready burns tokens
// and then fails ("finalisasi gagal", "Adapter failed"), which is the single largest avoidable token waste measured on this device (RAM-starved boots).
// Source of truth is the launcher status file; a stale file (launcher dead) never holds anything (fail-open).

export const STATUS_MAX_AGE_MS = 3 * 60_000;

/** @returns {{hold:boolean, why:string}} */
export function pluginHold(status, nowMs = Date.now()) {
  if (!status || typeof status.at !== 'number' || nowMs - status.at > STATUS_MAX_AGE_MS) return { hold: false, why: '' };
  const comps = Array.isArray(status.components) ? status.components : [];
  const paperclip = comps.find((c) => c.key === 'paperclip');
  const plugin = comps.find((c) => c.key === 'plugin');
  // Paperclip itself down is handled by connection-error backoff; only a reachable Paperclip with a broken plugin is held here.
  if (!paperclip || paperclip.state !== 'ok' || !plugin) return { hold: false, why: '' };
  if (plugin.state === 'ok' || plugin.state === 'mulai') return { hold: false, why: '' };
  return { hold: true, why: `plugin approval-gate belum siap (${plugin.detail ?? plugin.state}); tahap baru ditahan agar token tidak terbakar` };
}
