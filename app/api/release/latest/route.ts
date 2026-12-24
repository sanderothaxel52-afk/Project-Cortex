import { NextResponse } from 'next/server';
import {
  formatFileSizeBytes,
  getClientReleaseInfo,
  validateChecksumUrl,
  validateInstallerReleaseUrl,
  validatePortableZipUrl,
  validateRemoteReleaseMetadata,
  type ReleaseInfo,
} from '@/lib/release/manifest';

export const dynamic = 'force-dynamic';

const CACHE_TTL_MS = 60_000;
let cachedRelease: { expiresAt: number; payload: ReleaseInfo } | null = null;

async function fetchWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, cache: 'no-store', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLatestRelease(): Promise<ReleaseInfo> {
  const base = getClientReleaseInfo();

  // 1. Optional direct release-metadata.json URL
  const metadataUrl = process.env.CORTEX_RELEASE_METADATA_URL?.trim();
  if (metadataUrl && metadataUrl.startsWith('https://')) {
    try {
      const res = await fetchWithTimeout(metadataUrl, { Accept: 'application/json' });
      if (res.ok) {
        const parsed = validateRemoteReleaseMetadata(await res.json());
        if (parsed) {
          return {
            ...base,
            appVersion: parsed.version,
            installerUrl: parsed.installerUrl,
            portableUrl: parsed.portableUrl ?? base.portableUrl,
            portableSha256: parsed.portableSha256 ?? null,
            portableSizeBytes: parsed.portableSizeBytes ?? null,
            expectedSha256: parsed.sha256,
            sizeBytes: parsed.sizeBytes,
            sizeLabel: formatFileSizeBytes(parsed.sizeBytes),
            architecture: parsed.architecture || base.architecture,
            signed: Boolean(parsed.signed),
            published: true,
            source: 'metadata_api',
            unavailableReason: null,
            releaseNotes: parsed.releaseNotes?.length ? parsed.releaseNotes : base.releaseNotes,
          };
        }
      }
    } catch {
      // Fall through cleanly to GitHub API or env fallback
    }
  }

  // 2. Optional GitHub Releases API (server-side token stays strictly private)
  const repo = process.env.CORTEX_GITHUB_REPO?.trim();
  if (repo && /^[\w.-]+\/[\w.-]+$/.test(repo) && !repo.includes('OWNER/REPOSITORY')) {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'project-cortex-release-check',
    };
    const token = process.env.CORTEX_GITHUB_TOKEN?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const res = await fetchWithTimeout(`https://api.github.com/repos/${repo}/releases/latest`, headers);
      if (res.ok) {
        const json = (await res.json()) as {
          tag_name?: string;
          body?: string;
          assets?: Array<{
            name?: string;
            size?: number;
            browser_download_url?: string;
          }>;
        };
        const assets = Array.isArray(json.assets) ? json.assets : [];
        const installerAsset = assets.find((a) => a.name === 'Project-Cortex-Setup-x64.exe');
        const portableAsset = assets.find((a) => a.name === 'Project-Cortex-Portable-x64.zip');
        const checksumAsset = assets.find(
          (a) => a.name === 'Project-Cortex-Setup-x64.exe.sha256' || a.name === 'SHA256SUMS.txt',
        );
        const metadataAsset = assets.find((a) => a.name === 'release-metadata.json');

        let sha256: string | null = null;
        let portableSha256: string | null = null;
        let signed = false;

        if (metadataAsset?.browser_download_url) {
          try {
            const metaRes = await fetchWithTimeout(metadataAsset.browser_download_url, headers);
            if (metaRes.ok) {
              const valid = validateRemoteReleaseMetadata(await metaRes.json());
              if (valid) {
                sha256 = valid.sha256;
                portableSha256 = valid.portableSha256 ?? null;
                signed = Boolean(valid.signed);
              }
            }
          } catch {
            // Keep asset metadata only
          }
        }

        const installerUrl = validateInstallerReleaseUrl(installerAsset?.browser_download_url);
        const portableUrl = validatePortableZipUrl(portableAsset?.browser_download_url);
        if (installerUrl) {
          const sizeBytes =
            typeof installerAsset?.size === 'number' && installerAsset.size > 0
              ? installerAsset.size
              : null;
          return {
            ...base,
            appVersion: json.tag_name ? json.tag_name.replace(/^v/, '') : base.appVersion,
            installerUrl,
            portableUrl,
            portableSha256,
            portableSizeBytes:
              typeof portableAsset?.size === 'number' && portableAsset.size > 0
                ? portableAsset.size
                : null,
            checksumUrl: validateChecksumUrl(checksumAsset?.browser_download_url),
            expectedSha256: sha256,
            sizeBytes,
            sizeLabel: formatFileSizeBytes(sizeBytes),
            signed,
            published: true,
            source: 'github_api',
            unavailableReason: null,
          };
        }
      }
    } catch {
      // Honest fallback below
    }
  }

  return base;
}

export async function GET() {
  const now = Date.now();
  if (cachedRelease && cachedRelease.expiresAt > now) {
    return NextResponse.json(cachedRelease.payload);
  }
  const payload = await resolveLatestRelease();
  cachedRelease = { expiresAt: now + CACHE_TTL_MS, payload };
  return NextResponse.json(payload);
}
