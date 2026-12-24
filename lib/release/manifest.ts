export interface ReleaseInfo {
  appVersion: string;
  installerFilename: string;
  portableFilename: string;
  architecture: string;
  minimumWindows: string;
  installerUrl: string | null;
  portableUrl: string | null;
  portableSha256: string | null;
  portableSizeBytes: number | null;
  checksumUrl: string | null;
  expectedSha256: string | null;
  sizeBytes: number | null;
  sizeLabel: string | null;
  signed: boolean;
  published: boolean;
  source: 'env' | 'metadata_api' | 'github_api' | 'none';
  unavailableReason: string | null;
  releaseNotes: string[];
  workflowPath: string;
}

export const CURRENT_APP_VERSION = '0.5.0';

export const PHASE5_RELEASE_NOTES: string[] = [
  'Implemented Option A desktop architecture: Tauri 2 shell launching a bundled Windows x64 Node.js sidecar running the packaged Next.js standalone backend on an ephemeral 127.0.0.1 port.',
  'Added GET /api/health verifying SQLite readiness, PID, Node version, and loopback binding before the desktop splash screen opens the main UI.',
  'Added real CORTEX_DATA_DIR override so installed builds persist data in %APPDATA%\\ProjectCortex\\.cortex-data and portable ZIP builds stay isolated in ./data/.cortex-data.',
  'Implemented real tauriDesktopBridge in lib/platform/bridge.ts resolving the dynamic sidecar URL via Rust IPC without hardcoded production ports.',
  'Connected native start_cortex / pause_cortex / resume_cortex / stop_cortex / emergency_stop directly to the live local Next.js training orchestrator.',
  'Bundled real loopback-only Minecraft (Mineflayer) and Python (Gymnasium/PyTorch probe) worker sources under workers/.',
  'Updated .github/workflows/build-windows.yml to use bun.lock, stage standalone assets + node.exe, and publish NSIS installer, Portable ZIP, SHA-256 checksums, and release-metadata.json.',
];

export function formatFileSizeBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateInstallerReleaseUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('OWNER/REPOSITORY') || trimmed.includes('example.com')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.pathname.toLowerCase().endsWith('.exe')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validatePortableZipUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('OWNER/REPOSITORY') || trimmed.includes('example.com')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.pathname.toLowerCase().endsWith('.zip')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateChecksumUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('OWNER/REPOSITORY') || trimmed.includes('example.com')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function verifySha256Match(expected: string, actual: string): boolean {
  const normA = expected.trim().toLowerCase();
  const normB = actual.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normA) || !/^[a-f0-9]{64}$/.test(normB)) {
    return false;
  }
  return normA === normB;
}

export function getClientReleaseInfo(): ReleaseInfo {
  const installerUrl = validateInstallerReleaseUrl(
    process.env.NEXT_PUBLIC_CORTEX_RELEASE_URL,
  );
  const portableUrl = validatePortableZipUrl(
    process.env.NEXT_PUBLIC_CORTEX_PORTABLE_URL,
  );
  const checksumUrl = validateChecksumUrl(
    process.env.NEXT_PUBLIC_CORTEX_SHA256_URL,
  );
  const expectedSha256 =
    process.env.NEXT_PUBLIC_CORTEX_SHA256?.trim().toLowerCase() || null;
  const sizeLabel =
    process.env.NEXT_PUBLIC_CORTEX_INSTALLER_SIZE?.trim() || null;
  const signed = process.env.NEXT_PUBLIC_CORTEX_INSTALLER_SIGNED === 'true';

  const published = installerUrl !== null;

  return {
    appVersion: CURRENT_APP_VERSION,
    installerFilename: 'Project-Cortex-Setup-x64.exe',
    portableFilename: 'Project-Cortex-Portable-x64.zip',
    architecture: 'Windows x64 (NSIS + Portable ZIP)',
    minimumWindows: 'Windows 11 64-bit (WebView2 preinstalled, Node.js bundled)',
    installerUrl,
    portableUrl,
    portableSha256: null,
    portableSizeBytes: null,
    checksumUrl,
    expectedSha256:
      expectedSha256 && /^[a-f0-9]{64}$/.test(expectedSha256) ? expectedSha256 : null,
    sizeBytes: null,
    sizeLabel,
    signed,
    published,
    source: published ? 'env' : 'none',
    unavailableReason: published
      ? null
      : 'No compiled Windows installer release is published or configured yet. Push a version tag (v0.5.0) to trigger .github/workflows/build-windows.yml, then configure CORTEX_GITHUB_REPO, CORTEX_RELEASE_METADATA_URL, or NEXT_PUBLIC_CORTEX_RELEASE_URL.',
    releaseNotes: PHASE5_RELEASE_NOTES,
    workflowPath: '.github/workflows/build-windows.yml',
  };
}

export interface RemoteReleaseMetadata {
  version: string;
  installerUrl: string;
  sha256: string;
  sizeBytes: number;
  portableUrl?: string;
  portableSha256?: string;
  portableSizeBytes?: number;
  architecture?: string;
  signed?: boolean;
  releaseNotes?: string[];
}

export function validateRemoteReleaseMetadata(raw: unknown): RemoteReleaseMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  const installerUrl = validateInstallerReleaseUrl(
    typeof obj.installerUrl === 'string' ? obj.installerUrl : null,
  );
  const sha256 =
    typeof obj.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(obj.sha256.trim())
      ? obj.sha256.trim().toLowerCase()
      : null;
  const sizeBytes =
    typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes > 0
      ? Math.round(obj.sizeBytes)
      : null;

  if (!version || !installerUrl || !sha256 || !sizeBytes) {
    return null;
  }

  return {
    version,
    installerUrl,
    sha256,
    sizeBytes,
    portableUrl:
      typeof obj.portableUrl === 'string'
        ? validatePortableZipUrl(obj.portableUrl) ?? undefined
        : undefined,
    portableSha256:
      typeof obj.portableSha256 === 'string' && /^[a-f0-9]{64}$/i.test(obj.portableSha256.trim())
        ? obj.portableSha256.trim().toLowerCase()
        : undefined,
    portableSizeBytes:
      typeof obj.portableSizeBytes === 'number' &&
      Number.isFinite(obj.portableSizeBytes) &&
      obj.portableSizeBytes > 0
        ? Math.round(obj.portableSizeBytes)
        : undefined,
    architecture: typeof obj.architecture === 'string' ? obj.architecture : undefined,
    signed: obj.signed === true,
    releaseNotes: Array.isArray(obj.releaseNotes)
      ? obj.releaseNotes.filter((n): n is string => typeof n === 'string')
      : undefined,
  };
}
