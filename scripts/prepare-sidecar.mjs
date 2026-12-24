import fs from 'node:fs';
import path from 'node:path';

/**
 * Deterministic staging script for Option A (Tauri 2 + bundled Node.js sidecar running Next.js standalone).
 * Copies Next.js standalone server, static assets, public assets, bundled worker sources, and default config
 * into src-tauri/resources/ so NSIS and Portable ZIP builds include everything cleanly.
 */

const root = process.cwd();
const standaloneDir = path.join(root, '.next', 'standalone');
const staticDir = path.join(root, '.next', 'static');
const publicDir = path.join(root, 'public');
const workersDir = path.join(root, 'workers');
const resourcesDir = path.join(root, 'src-tauri', 'resources');
const serverTarget = path.join(resourcesDir, 'server');
const workersTarget = path.join(resourcesDir, 'workers');
const runtimeTarget = path.join(resourcesDir, 'runtime');
const configTarget = path.join(resourcesDir, 'configuration');

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyIfExists(src, dst) {
  if (!fs.existsSync(src)) {
    return false;
  }
  fs.cpSync(src, dst, { recursive: true, force: true });
  return true;
}

if (!fs.existsSync(path.join(standaloneDir, 'server.js'))) {
  console.error('[prepare-sidecar] Missing .next/standalone/server.js. Run `bun run build` first.');
  process.exit(1);
}

console.log('[prepare-sidecar] Staging standalone Next.js server and resources...');
fs.mkdirSync(resourcesDir, { recursive: true });
ensureCleanDir(serverTarget);
ensureCleanDir(workersTarget);
fs.mkdirSync(runtimeTarget, { recursive: true });
ensureCleanDir(configTarget);

// Copy Next.js standalone server
copyIfExists(standaloneDir, serverTarget);

// Strip local runtime data and local env files that Next.js standalone tracing may have copied
for (const leakedEntry of ['.cortex-data', '.env', '.env.local', '.env.development.local', '.env.production.local']) {
  const leakedPath = path.join(serverTarget, leakedEntry);
  if (fs.existsSync(leakedPath)) {
    fs.rmSync(leakedPath, { recursive: true, force: true });
    console.log(`[prepare-sidecar] Stripped ${leakedEntry} from staged standalone server.`);
  }
}

// Copy Next.js static assets into server/.next/static (required by standalone mode)
const serverStaticTarget = path.join(serverTarget, '.next', 'static');
if (!copyIfExists(staticDir, serverStaticTarget)) {
  console.warn('[prepare-sidecar] Warning: .next/static not found.');
}

// Copy public assets into server/public
copyIfExists(publicDir, path.join(serverTarget, 'public'));

// Bundle Minecraft & Python worker sources
if (!copyIfExists(workersDir, workersTarget)) {
  console.warn('[prepare-sidecar] Warning: workers/ directory not found.');
}

// Write default configuration template
fs.writeFileSync(
  path.join(configTarget, 'default-runtime.json'),
  JSON.stringify(
    {
      version: '0.5.0',
      offlineLock: true,
      bindHost: '127.0.0.1',
      ollamaEndpoint: 'http://127.0.0.1:11434',
      minecraftWorkerEndpoint: 'http://127.0.0.1:4101',
      learningWorkerEndpoint: 'http://127.0.0.1:4102',
    },
    null,
    2,
  ),
  'utf8',
);

const nodeExePath = path.join(runtimeTarget, 'node.exe');
if (process.platform === 'win32' && !fs.existsSync(nodeExePath)) {
  console.log('[prepare-sidecar] Copying current Windows Node.js binary into resources/runtime/node.exe...');
  fs.copyFileSync(process.execPath, nodeExePath);
} else if (!fs.existsSync(nodeExePath)) {
  console.log(
    '[prepare-sidecar] Note: Running on non-Windows host; node.exe will be staged by GitHub Actions on windows-latest.',
  );
}

console.log('[prepare-sidecar] Done.');
