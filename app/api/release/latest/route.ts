import { NextResponse } from 'next/server';
import {
  formatFileSizeBytes,
  getClientReleaseInfo,
  parseSha256Text,
  validateChecksumUrl,
  validateExternalHttpsMetadataUrl,
  validateInstallerReleaseUrl,
  validatePortableZipUrl,
  validateRemoteReleaseMetadata,
  type ReleaseInfo,
} from '@/lib/release/manifest';

export const dynamic = 'force-dynamic';

const CACHE_TTL_MS = 60_000;
let cachedRelease: { expiresAt: number; payload: ReleaseInfo } | null = null;

interface GitHubReleaseAsset {
  id?: number;
  name?: string;
  size?: number;
  url?: string;
  browser_download_url?: string;
}

async function fetchWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, cache: 'no-store', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGitHubAssetText(
  asset: GitHubReleaseAsset,
  baseHeaders: Record<string, string>,
  hasToken: boolean,
): Promise<string | null> {
  const targetUrl =
    hasToken && asset.url && asset.url.startsWith('https://api.github.com/')
      ? asset.url
      : asset.browser_download_url;
  if (!targetUrl || !targetUrl.startsWith('https://')) return null;

  const headers: Record<string, string> = hasToken && asset.url
    ? { ...baseHeaders, Accept: 'application/octet-stream' }
    : { ...baseHeaders, Accept: 'application/json, text/plain, */*' };

  try {
    const res = await fetchWithTimeout(targetUrl, headers);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function resolveLatestRelease(): Promise<ReleaseInfo> {
  const base = getClientReleaseInfo();

  // 1. Optional direct release-metadata.json URL (strictly public HTTPS, non-private host)
  const metadataUrl = validateExternalHttpsMetadataUrl(process.env.CORTEX_RELEASE_METADATA_URL);
  if (metadataUrl) {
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
            portableSha256: parsed.portableSha256 ?? base.portableSha256,
            portableSizeBytes: parsed.portableSizeBytes ?? null,
            expectedSha256: parsed.sha256,
            sizeBytes: parsed.sizeBytes,
            sizeLabel: formatFileSizeBytes(parsed.sizeBytes),
            architecture: parsed.architecture || base.architecture,
            signed: Boolean(parsed.signed),
            published: true,
            privateRepo: false,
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
    const token = process.env.CORTEX_GITHUB_TOKEN?.trim() || '';
    const hasToken = token.length > 0;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'project-cortex-release-check',
    };
    if (hasToken) {
      headers.Authorization = `Bearer ${token}`;
    }

    let isPrivate = false;
    if (hasToken) {
      try {
        const repoRes = await fetchWithTimeout(`https://api.github.com/repos/${repo}`, headers);
        if (repoRes.ok) {
          const repoJson = (await repoRes.json()) as { private?: boolean };
          isPrivate = repoJson.private === true;
        } else if (repoRes.status === 401 || repoRes.status === 403) {
          return {
            ...base,
            unavailableReason:
              `GitHub API rejected the configured server token (HTTP ${repoRes.status}). Check CORTEX_GITHUB_TOKEN permissions for ${repo}.`,
          };
        } else if (repoRes.status === 404) {
          return {
            ...base,
            unavailableReason:
              `GitHub repository ${repo} was not found or is inaccessible with the configured token (HTTP 404).`,
          };
        }
      } catch {
        // Proceed to releases check
      }
    }

    try {
      const res = await fetchWithTimeout(`https://api.github.com/repos/${repo}/releases/latest`, headers);
      if (res.status === 404) {
        return {
          ...base,
          privateRepo: isPrivate,
          unavailableReason:
            `No published GitHub Release was found for ${repo} yet. Push tag v${base.appVersion} to run .github/workflows/build-windows.yml and generate the installer.`,
        };
      }
      if (!res.ok) {
        return {
          ...base,
          privateRepo: isPrivate,
          unavailableReason: `GitHub Releases API returned HTTP ${res.status} for ${repo}.`,
        };
      }

      const json = (await res.json()) as {
        tag_name?: string;
        assets?: GitHubReleaseAsset[];
      };
      const assets = Array.isArray(json.assets) ? json.assets : [];
      const installerAsset = assets.find((a) => a.name === 'Project-Cortex-Setup-x64.exe');
      const portableAsset = assets.find((a) => a.name === 'Project-Cortex-Portable-x64.zip');
      const checksumAsset = assets.find(
        (a) => a.name === 'Project-Cortex-Setup-x64.exe.sha256' || a.name === 'SHA256SUMS.txt',
      );
      const portableChecksumAsset = assets.find(
        (a) => a.name === 'Project-Cortex-Portable-x64.zip.sha256',
      );
      const metadataAsset = assets.find((a) => a.name === 'release-metadata.json');

      let sha256: string | null = null;
      let portableSha256: string | null = null;
      let signed = false;
      let releaseNotes = base.releaseNotes;
      let architecture = base.architecture;

      if (metadataAsset) {
        const metaText = await fetchGitHubAssetText(metadataAsset, headers, hasToken);
        if (metaText) {
          try {
            const valid = validateRemoteReleaseMetadata(JSON.parse(metaText));
            if (valid) {
              sha256 = valid.sha256;
              portableSha256 = valid.portableSha256 ?? null;
              signed = Boolean(valid.signed);
              if (valid.releaseNotes?.length) releaseNotes = valid.releaseNotes;
              if (valid.architecture) architecture = valid.architecture;
            }
          } catch {
            // Keep asset-level metadata below
          }
        }
      }

      if (!sha256 && checksumAsset) {
        sha256 = parseSha256Text(await fetchGitHubAssetText(checksumAsset, headers, hasToken));
      }
      if (!portableSha256 && portableChecksumAsset) {
        portableSha256 = parseSha256Text(
          await fetchGitHubAssetText(portableChecksumAsset, headers, hasToken),
        );
      }

      // For private repositories (or when token is required), route downloads through the
      // server-side proxy so browser clients never receive CORTEX_GITHUB_TOKEN or hit 404.
      const useProxy = isPrivate;
      const installerUrl = installerAsset
        ? useProxy && installerAsset.id
          ? '/api/release/download/installer'
          : validateInstallerReleaseUrl(installerAsset.browser_download_url)
        : null;
      const portableUrl = portableAsset
        ? useProxy && portableAsset.id
          ? '/api/release/download/portable'
          : validatePortableZipUrl(portableAsset.browser_download_url)
        : null;
      const checksumUrl = checksumAsset
        ? useProxy && checksumAsset.id
          ? '/api/release/download/checksum'
          : validateChecksumUrl(checksumAsset.browser_download_url)
        : null;

      if (installerUrl) {
        const sizeBytes =
          typeof installerAsset?.size === 'number' && installerAsset.size > 0
            ? installerAsset.size
            : null;
        return {
          ...base,
          appVersion: json.tag_name ? json.tag_name.replace(/^v/, '') : base.appVersion,
          architecture,
          installerUrl,
          portableUrl,
          portableSha256,
          portableSizeBytes:
            typeof portableAsset?.size === 'number' && portableAsset.size > 0
              ? portableAsset.size
              : null,
          checksumUrl,
          expectedSha256: sha256,
          sizeBytes,
          sizeLabel: formatFileSizeBytes(sizeBytes),
          signed,
          published: true,
          privateRepo: isPrivate,
          source: 'github_api',
          unavailableReason: null,
          releaseNotes,
        };
      }

      return {
        ...base,
        privateRepo: isPrivate,
        unavailableReason:
          `Latest GitHub release for ${repo} does not contain Project-Cortex-Setup-x64.exe yet.`,
      };
    } catch {
      return {
        ...base,
        unavailableReason: `Unable to reach GitHub Releases API for ${repo}.`,
      };
    }
  }

  return base;
}

export async function GET() {
  const now = Date.now();
  if (cachedRelease && cachedRelease.expiresAt > now) {
    return NextResponse.json(cachedRelease.payload, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  const payload = await resolveLatestRelease();
  cachedRelease = { expiresAt: now + CACHE_TTL_MS, payload };
  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
