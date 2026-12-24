export interface ReleaseInfo {
  appVersion: string;
  installerFilename: string;
  architecture: string;
  minimumWindows: string;
  installerUrl: string | null;
  checksumUrl: string | null;
  expectedSha256: string | null;
  sizeLabel: string | null;
  signed: boolean;
  published: boolean;
  unavailableReason: string | null;
  releaseNotes: string[];
  workflowPath: string;
}

export const CURRENT_APP_VERSION = '0.4.0';

export const PHASE4_RELEASE_NOTES: string[] = [
  'Added START TRAINING one-click service orchestration with strict dependency order (SQLite → Ollama → Cognitive Engine → optional workers → Autonomous Controller).',
  'Added Pause, Resume, Stop, and immediate Emergency Stop controls on the Overview workspace.',
  'Added local Training Configuration panel with honest separation between Experience-Based Learning, Skill Learning, Reinforcement Learning, and LLM Fine-Tuning.',
  'Added persistent SQLite tables for training runs, training metrics, service logs, and emergency-stop events.',
  'Added GitHub Actions Windows 11 x64 NSIS build pipeline (.github/workflows/build-windows.yml) producing Project-Cortex-Setup-x64.exe and SHA256SUMS.txt.',
  'Expanded Tauri 2 Rust backend (src-tauri/) with allowlisted service management, duplicate-process prevention, bounded retry policy, and version-aware upgrade preservation.',
];

/**
 * Validates that a configured installer download URL is HTTPS and points to a real
 * release asset (never a javascript:, data:, or placeholder URL).
 */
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
    architecture: 'Windows x64 (NSIS)',
    minimumWindows: 'Windows 11 64-bit (WebView2 preinstalled)',
    installerUrl,
    checksumUrl,
    expectedSha256:
      expectedSha256 && /^[a-f0-9]{64}$/.test(expectedSha256) ? expectedSha256 : null,
    sizeLabel,
    signed,
    published,
    unavailableReason: published
      ? null
      : 'No compiled Windows installer release is configured yet. Push a version tag (e.g., v0.4.0) to trigger .github/workflows/build-windows.yml, then set NEXT_PUBLIC_CORTEX_RELEASE_URL to the published GitHub Release asset URL.',
    releaseNotes: PHASE4_RELEASE_NOTES,
    workflowPath: '.github/workflows/build-windows.yml',
  };
}
