// Supervisor: restarts the Mega orchestrator whenever it exits (e.g. killed under memory pressure).
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const log = (m) => { try { appendFileSync('workspace/mega-orch.log', `${new Date().toISOString()} keepalive: ${m}\n`); } catch {} };
function start() {
  const p = spawn(process.execPath, ['scripts/megaclass/orchestrator.mjs', '--watch'], { stdio: 'ignore', env: { ...process.env, MEGA_MAX_ACTIVE: process.env.MEGA_MAX_ACTIVE ?? '1' } });
  log(`orkestrator mulai pid ${p.pid}`);
  p.on('exit', (code, sig) => { log(`orkestrator berhenti (code ${code}, ${sig ?? '-'}); mulai ulang 15 dtk lagi`); setTimeout(start, 15000); });
}
start();
