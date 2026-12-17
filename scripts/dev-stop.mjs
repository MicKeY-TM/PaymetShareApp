import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PID_FILE = resolve(ROOT, '.pymet-pids.json');

if (!existsSync(PID_FILE)) {
  console.log('[INFO] No running PymetSharing PID file found.');
  process.exit(0);
}

let pids = {};
try {
  pids = JSON.parse(readFileSync(PID_FILE, 'utf8'));
} catch {
  console.log('[WARN] Could not parse .pymet-pids.json');
}

for (const [label, pid] of Object.entries(pids)) {
  if (typeof pid === 'number' && pid > 0) {
    try {
      process.kill(pid, 'SIGTERM');
      console.log(`[INFO] Stopped ${label} (PID ${pid})`);
    } catch {
      // Already exited
    }
  }
}

try {
  unlinkSync(PID_FILE);
} catch {
  // Ignore
}

console.log('[DONE] PymetSharing stopped safely.');
