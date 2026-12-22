import { spawn, execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const BACKEND_DIR = resolve(ROOT, 'backend');
const FRONTEND_DIR = resolve(ROOT, 'frontend');
const PID_FILE = resolve(ROOT, '.pymet-pids.json');

const PG_PORT = 5432;
const BACKEND_PORT = 3000;
const FRONTEND_PORT = 5173;

function isPortOpen(port) {
  return new Promise((resolveOpen) => {
    const socket = new net.Socket();
    socket.setTimeout(800);
    socket.once('connect', () => {
      socket.destroy();
      resolveOpen(true);
    });
    socket.once('error', () => resolveOpen(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolveOpen(false);
    });
    socket.connect(port, '127.0.0.1');
  });
}

async function waitForPort(port, label, timeoutSec = 30) {
  for (let i = 0; i < timeoutSec; i++) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${label} did not start on port ${port} within ${timeoutSec}s`);
}

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const entries of Object.values(nets)) {
    for (const info of entries ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

function spawnDetached(command, args, cwd, extraEnv = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
  child.unref();
  return child.pid;
}

async function main() {
  if (!existsSync(resolve(BACKEND_DIR, '.env'))) {
    console.error('[ERROR] backend/.env not found.');
    process.exit(1);
  }

  if (existsSync(PID_FILE)) {
    try {
      const existing = JSON.parse(readFileSync(PID_FILE, 'utf8'));
      if (existing.backendPid) {
        try {
          process.kill(existing.backendPid, 0);
          console.log('[INFO] PymetSharing is already running. Run stop.bat first to restart.');
          process.exit(0);
        } catch {
          // Stale PID file, continue
        }
      }
    } catch {
      // Ignore malformed file
    }
  }

  const pids = {};

  if (!(await isPortOpen(PG_PORT))) {
    console.log('[INFO] Starting local PostgreSQL on port 5432...');
    pids.pgPid = spawnDetached('node', ['scripts/local-pg.mjs'], BACKEND_DIR);
    await waitForPort(PG_PORT, 'PostgreSQL', 30);
    await new Promise((r) => setTimeout(r, 2000));
  } else {
    console.log('[INFO] PostgreSQL already running on port 5432.');
  }

  console.log('[INFO] Applying database migrations...');
  execSync('npx prisma migrate deploy', { cwd: BACKEND_DIR, stdio: 'inherit' });

  if (!existsSync(resolve(BACKEND_DIR, 'dist/main.js'))) {
    console.log('[INFO] Building backend...');
    execSync('npm run build', { cwd: BACKEND_DIR, stdio: 'inherit' });
  }

  console.log('[INFO] Starting Backend on port 3000...');
  pids.backendPid = spawnDetached('node', ['dist/main'], BACKEND_DIR, {
    PORT: String(BACKEND_PORT),
  });
  await waitForPort(BACKEND_PORT, 'Backend', 25);

  if (!existsSync(resolve(FRONTEND_DIR, 'dist/index.html'))) {
    console.log('[INFO] Building frontend...');
    execSync('npm run build', { cwd: FRONTEND_DIR, stdio: 'inherit' });
  }

  console.log('[INFO] Starting Frontend on port 5173...');
  const viteBin = resolve(FRONTEND_DIR, 'node_modules/vite/bin/vite.js');
  pids.frontendPid = spawnDetached(
    'node',
    [viteBin, 'preview', '--host', '0.0.0.0', '--port', String(FRONTEND_PORT)],
    FRONTEND_DIR,
  );
  await waitForPort(FRONTEND_PORT, 'Frontend', 25);

  writeFileSync(PID_FILE, JSON.stringify(pids, null, 2));

  console.log('\n==================================================');
  console.log('  PymetSharing is LIVE!');
  console.log('==================================================');
  console.log(`  Local Frontend : http://localhost:${FRONTEND_PORT}`);
  console.log(`  Local Backend  : http://localhost:${BACKEND_PORT}/api/v1/health`);
  for (const ip of getLanIps()) {
    console.log(`  LAN / Mobile   : http://${ip}:${FRONTEND_PORT}`);
  }
  console.log('\n  Run stop.bat to stop cleanly.');
  console.log('==================================================\n');
}

main().catch((err) => {
  console.error('[ERROR]', err.message);
  process.exit(1);
});
