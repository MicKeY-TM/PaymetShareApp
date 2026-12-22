import { spawn, execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const BACKEND_DIR = resolve(ROOT, 'backend');
const FRONTEND_DIR = resolve(ROOT, 'frontend');
const PID_FILE = resolve(ROOT, '.pymet-pids.json');
const MIGRATION_STAMP = resolve(BACKEND_DIR, '.pgdata', '.last_migration');

const PG_PORT = 5432;
const BACKEND_PORT = 3000;
const FRONTEND_PORT = 5173;

function isPortOpen(port) {
  return new Promise((resolveOpen) => {
    const socket = new net.Socket();
    socket.setTimeout(500);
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

async function waitForPort(port, label, timeoutSec = 25) {
  for (let i = 0; i < timeoutSec * 2; i++) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 500));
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
  });
  child.unref();
  return child.pid;
}

async function main() {
  if (!existsSync(resolve(BACKEND_DIR, '.env'))) {
    console.error('[ERROR] backend/.env not found.');
    process.exit(1);
  }

  const pids = {};

  if (!(await isPortOpen(PG_PORT))) {
    console.log('[INFO] Starting local PostgreSQL...');
    pids.pgPid = spawnDetached('node', ['scripts/local-pg.mjs'], BACKEND_DIR);
    await waitForPort(PG_PORT, 'PostgreSQL', 25);
    await new Promise((r) => setTimeout(r, 1500));
  }

  // Only run prisma migrate deploy when new migrations exist
  const migrationsDir = resolve(BACKEND_DIR, 'prisma', 'migrations');
  const latestMig = existsSync(migrationsDir)
    ? readdirSync(migrationsDir).sort().join(',')
    : '';
  const prevMig = existsSync(MIGRATION_STAMP) ? readFileSync(MIGRATION_STAMP, 'utf8') : '';
  if (latestMig !== prevMig) {
    console.log('[INFO] Applying database migrations...');
    execSync('npx prisma migrate deploy', { cwd: BACKEND_DIR, stdio: 'inherit' });
    writeFileSync(MIGRATION_STAMP, latestMig);
  }

  if (!existsSync(resolve(BACKEND_DIR, 'dist/main.js'))) {
    console.log('[INFO] Building backend...');
    execSync('npm run build', { cwd: BACKEND_DIR, stdio: 'inherit' });
  }

  if (!(await isPortOpen(BACKEND_PORT))) {
    console.log('[INFO] Starting Backend on port 3000...');
    pids.backendPid = spawnDetached('node', ['dist/main'], BACKEND_DIR, {
      PORT: String(BACKEND_PORT),
    });
    await waitForPort(BACKEND_PORT, 'Backend', 20);
  }

  if (!existsSync(resolve(FRONTEND_DIR, 'dist/index.html'))) {
    console.log('[INFO] Building frontend...');
    execSync('npm run build', { cwd: FRONTEND_DIR, stdio: 'inherit' });
  }

  if (!(await isPortOpen(FRONTEND_PORT))) {
    console.log('[INFO] Starting Frontend on port 5173...');
    pids.frontendPid = spawnDetached(
      'node',
      [resolve(ROOT, 'scripts/web-server.mjs')],
      ROOT,
      { FRONTEND_PORT: String(FRONTEND_PORT), BACKEND_PORT: String(BACKEND_PORT) },
    );
    await waitForPort(FRONTEND_PORT, 'Frontend', 10);
  }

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
