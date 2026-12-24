import { NextRequest, NextResponse } from 'next/server';
import { RELEASE_ASSET_MAP, type ReleaseAssetKey } from '@/lib/release/manifest';

export const dynamic = 'force-dynamic';

interface GitHubAssetItem {
  id?: number;
  name?: string;
  size?: number;
  url?: string;
}

function isReleaseAssetKey(value: string): value is ReleaseAssetKey {
  return Object.prototype.hasOwnProperty.call(RELEASE_ASSET_MAP, value);
}

/**
 * Server-side streaming proxy for private GitHub Release assets.
 * Keeps CORTEX_GITHUB_TOKEN strictly on the server while allowing browser downloads
 * of allowlisted Project Cortex release artifacts only.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ asset: string }> },
) {
  const { asset } = await context.params;
  if (!isReleaseAssetKey(asset)) {
    return NextResponse.json({ error: 'Unknown release artifact.' }, { status: 404 });
  }

  const repo = process.env.CORTEX_GITHUB_REPO?.trim() || '';
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.includes('OWNER/REPOSITORY')) {
    return NextResponse.json(
      { error: 'CORTEX_GITHUB_REPO is not configured on this server.' },
      { status: 503 },
    );
  }

  const token = process.env.CORTEX_GITHUB_TOKEN?.trim() || '';
  const apiHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'project-cortex-release-proxy',
  };
  if (token) {
    apiHeaders.Authorization = `Bearer ${token}`;
  }

  const meta = RELEASE_ASSET_MAP[asset];

  try {
    const releaseRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: apiHeaders,
      cache: 'no-store',
    });

    if (!releaseRes.ok) {
      return NextResponse.json(
        { error: `Release unavailable from GitHub (HTTP ${releaseRes.status}).` },
        { status: releaseRes.status === 404 ? 404 : 502 },
      );
    }

    const releaseJson = (await releaseRes.json()) as { assets?: GitHubAssetItem[] };
    const assets = Array.isArray(releaseJson.assets) ? releaseJson.assets : [];
    const target = assets.find(
      (a) =>
        a.name === meta.filename ||
        (asset === 'checksum' && a.name === 'SHA256SUMS.txt'),
    );

    if (!target || !target.url || !target.url.startsWith('https://api.github.com/')) {
      return NextResponse.json(
        { error: `Artifact ${meta.filename} is not published in the latest release.` },
        { status: 404 },
      );
    }

    const downloadHeaders: Record<string, string> = {
      Accept: 'application/octet-stream',
      'User-Agent': 'project-cortex-release-proxy',
    };
    if (token) {
      downloadHeaders.Authorization = `Bearer ${token}`;
    }

    const fileRes = await fetch(target.url, {
      headers: downloadHeaders,
      cache: 'no-store',
      redirect: 'follow',
    });

    if (!fileRes.ok || !fileRes.body) {
      return NextResponse.json(
        { error: `Failed to stream release asset (HTTP ${fileRes.status}).` },
        { status: 502 },
      );
    }

    const responseHeaders = new Headers();
    responseHeaders.set('Content-Type', meta.contentType);
    responseHeaders.set('Content-Disposition', `attachment; filename="${meta.filename}"`);
    responseHeaders.set('Cache-Control', 'no-store');
    responseHeaders.set('X-Content-Type-Options', 'nosniff');
    const contentLength = fileRes.headers.get('content-length');
    if (contentLength) {
      responseHeaders.set('Content-Length', contentLength);
    }

    return new NextResponse(fileRes.body, {
      status: 200,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to retrieve release asset from GitHub.' },
      { status: 502 },
    );
  }
}
