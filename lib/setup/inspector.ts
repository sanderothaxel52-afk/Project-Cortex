import os from 'node:os';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getDataDirectory } from '@/lib/db/sqlite';
import { probeOllama } from '@/lib/ollama/client';
import type { DependencyStatus, GpuInfo, HardwareReport } from '@/lib/setup/types';

const execFileAsync = promisify(execFile);

/**
 * Safe fixed-binary probe helper (no shell, strict timeout, zero untrusted args).
 */
async function runFixedProbe(
  binary: string,
  args: string[],
  timeoutMs = 2000,
): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, {
      timeout: timeoutMs,
      shell: false,
      windowsHide: true,
    });
    const combined = `${stdout || ''}${stderr || ''}`.trim();
    return { ok: true, output: combined };
  } catch {
    return { ok: false, output: '' };
  }
}

function parseMajorVersion(raw: string): number | null {
  const match = raw.match(/(\d+)\.(\d+)/);
  if (!match) return null;
  return Number(match[1]);
}

async function detectGpu(): Promise<GpuInfo> {
  // Attempt NVIDIA SMI probe first (read-only)
  const nvidia = await runFixedProbe(
    'nvidia-smi',
    ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'],
    1800,
  );
  if (nvidia.ok && nvidia.output) {
    const firstLine = nvidia.output.split(/\r?\n/)[0] ?? '';
    const [nameRaw, vramMbRaw, driverRaw] = firstLine.split(',').map((s) => s.trim());
    const vramMb = Number(vramMbRaw);
    return {
      vendor: 'nvidia',
      model: nameRaw || 'NVIDIA GPU',
      vramBytes: Number.isFinite(vramMb) && vramMb > 0 ? Math.round(vramMb * 1024 * 1024) : null,
      driverVersion: driverRaw || null,
      detectionSource: 'nvidia-smi',
    };
  }

  // On Windows, attempt PowerShell Get-CimInstance VideoController read-only probe
  if (os.platform() === 'win32') {
    const winGpu = await runFixedProbe(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object -First 1 Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress',
      ],
      3500,
    );
    if (winGpu.ok && winGpu.output) {
      try {
        const parsed = JSON.parse(winGpu.output) as {
          Name?: string;
          AdapterRAM?: number;
          DriverVersion?: string;
        };
        const name = String(parsed.Name || 'Unknown GPU');
        const lower = name.toLowerCase();
        const vendor: GpuInfo['vendor'] = lower.includes('nvidia')
          ? 'nvidia'
          : lower.includes('amd') || lower.includes('radeon')
            ? 'amd'
            : lower.includes('intel')
              ? 'intel'
              : 'unknown';
        return {
          vendor,
          model: name,
          vramBytes: typeof parsed.AdapterRAM === 'number' && parsed.AdapterRAM > 0 ? parsed.AdapterRAM : null,
          driverVersion: parsed.DriverVersion || null,
          detectionSource: 'Win32_VideoController',
        };
      } catch {
        // Fall through to honest CPU-only fallback
      }
    }
  }

  return {
    vendor: 'unknown',
    model: 'CPU-only / GPU unavailable in current host environment',
    vramBytes: null,
    driverVersion: null,
    detectionSource: 'fallback',
  };
}

export async function inspectHardware(): Promise<HardwareReport> {
  const dataDirectory = getDataDirectory();
  const cpus = os.cpus();
  const totalRamBytes = os.totalmem();
  const availableRamBytes = os.freemem();

  let diskTotalBytes: number | null = null;
  let diskFreeBytes: number | null = null;
  try {
    const stat = fs.statfsSync(dataDirectory);
    diskTotalBytes = stat.blocks * stat.bsize;
    diskFreeBytes = stat.bavail * stat.bsize;
  } catch {
    diskTotalBytes = null;
    diskFreeBytes = null;
  }

  const platform = os.platform();
  const arch = os.arch();
  const windowsCompatible = platform === 'win32' && arch === 'x64';
  const compatibilityNote = windowsCompatible
    ? 'Windows 64-bit host detected — primary Project Cortex target.'
    : `Running on ${platform} (${arch}). Primary target for packaged installer is Windows 11 64-bit; web-local core features remain functional here.`;

  const gpu = await detectGpu();

  return {
    osPlatform: platform,
    osRelease: os.release(),
    osArch: arch,
    windowsCompatible,
    compatibilityNote,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cpuCores: cpus.length,
    totalRamBytes,
    availableRamBytes,
    diskTotalBytes,
    diskFreeBytes,
    dataDirectory,
    gpu,
    internetStatus: 'loopback_only',
    capturedAt: new Date().toISOString(),
  };
}

export async function inspectDependencies(ollamaBaseUrl: string): Promise<DependencyStatus[]> {
  const [nodeProbe, npmProbe, py3Probe, pyProbe, gitProbe, javaProbe, ollamaBinProbe, ollamaApi] =
    await Promise.all([
      runFixedProbe('node', ['-v']),
      runFixedProbe('npm', ['-v']),
      runFixedProbe('python3', ['--version']),
      runFixedProbe('python', ['--version']),
      runFixedProbe('git', ['--version']),
      runFixedProbe('java', ['-version']),
      runFixedProbe('ollama', ['--version']),
      probeOllama(ollamaBaseUrl, 1200),
    ]);

  const nodeVer = nodeProbe.ok ? nodeProbe.output.replace(/^v/, '') : null;
  const nodeMajor = nodeVer ? parseMajorVersion(nodeVer) : null;

  const pythonRaw = py3Probe.ok ? py3Probe.output : pyProbe.ok ? pyProbe.output : '';
  const pythonVer = pythonRaw ? pythonRaw.replace(/^Python\s+/i, '').trim() : null;
  const pythonMajor = pythonVer ? parseMajorVersion(pythonVer) : null;

  const gitVer = gitProbe.ok ? gitProbe.output.replace(/^git version\s+/i, '').trim() : null;
  const javaMatch = javaProbe.ok ? javaProbe.output.match(/version\s+"([^"]+)"/i) : null;
  const javaVer = javaMatch ? javaMatch[1] : javaProbe.ok ? javaProbe.output.split(/\r?\n/)[0] : null;
  const ollamaVer = ollamaBinProbe.ok
    ? ollamaBinProbe.output.replace(/^ollama version is\s+/i, '').trim()
    : null;

  return [
    {
      id: 'ollama',
      label: 'Ollama',
      installed: ollamaBinProbe.ok || ollamaApi.reachable,
      version: ollamaVer || (ollamaApi.reachable ? 'service active' : null),
      compatible: ollamaApi.reachable || ollamaBinProbe.ok,
      running: ollamaApi.reachable,
      requiredForCore: true,
      sourceUrl: 'https://ollama.com/download/windows',
      notes: ollamaApi.reachable
        ? `Responding at ${ollamaApi.baseUrl} (${ollamaApi.models.length} local model(s)).`
        : ollamaBinProbe.ok
          ? 'Ollama executable detected, but local API service is not running.'
          : 'Not installed on this host. Required for local AI inference.',
    },
    {
      id: 'node',
      label: 'Node.js',
      installed: nodeProbe.ok,
      version: nodeVer,
      compatible: nodeMajor !== null && nodeMajor >= 20,
      running: true,
      requiredForCore: true,
      sourceUrl: 'https://nodejs.org/en/download',
      notes: nodeMajor !== null && nodeMajor >= 20
        ? 'Compatible Node.js runtime verified.'
        : 'Requires Node.js >= 20 LTS.',
    },
    {
      id: 'npm',
      label: 'npm',
      installed: npmProbe.ok,
      version: npmProbe.ok ? npmProbe.output : null,
      compatible: npmProbe.ok,
      running: null,
      requiredForCore: false,
      sourceUrl: 'https://nodejs.org/en/download',
      notes: npmProbe.ok ? 'Available for Mineflayer worker setup.' : 'Not detected on PATH.',
    },
    {
      id: 'python',
      label: 'Python 3',
      installed: Boolean(pythonVer),
      version: pythonVer,
      compatible: pythonMajor !== null && pythonMajor >= 3,
      running: null,
      requiredForCore: false,
      sourceUrl: 'https://www.python.org/downloads/windows/',
      notes: pythonVer
        ? 'Ready for isolated virtual environment creation.'
        : 'Optional. Install Python 3.11+ only if using the PyTorch RL worker.',
    },
    {
      id: 'git',
      label: 'Git',
      installed: gitProbe.ok,
      version: gitVer,
      compatible: gitProbe.ok,
      running: null,
      requiredForCore: false,
      sourceUrl: 'https://git-scm.com/download/win',
      notes: gitProbe.ok ? 'Available for local source workflows.' : 'Optional dependency.',
    },
    {
      id: 'java',
      label: 'Java (optional)',
      installed: javaProbe.ok,
      version: javaVer,
      compatible: javaProbe.ok,
      running: null,
      requiredForCore: false,
      sourceUrl: 'https://adoptium.net/',
      notes: javaProbe.ok
        ? 'Detected. Only needed if hosting a local Minecraft Java server.'
        : 'Not required for Mineflayer unless you host the Minecraft server on this PC.',
    },
  ];
}
