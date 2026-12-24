import { NextResponse } from 'next/server';
import { getDataDirectory, getSqliteFileSizeBytes, verifySqliteIntegrity } from '@/lib/db/sqlite';
import { CURRENT_APP_VERSION } from '@/lib/release/manifest';

export const dynamic = 'force-dynamic';

/**
 * Lightweight readiness endpoint polled by the Tauri 2 Rust sidecar manager
 * and startup splash screen before loading the main application UI.
 */
export async function GET() {
  const started = Date.now();
  try {
    const dbCheck = verifySqliteIntegrity();
    const payload = {
      ok: dbCheck.ok,
      service: 'project-cortex-backend',
      version: CURRENT_APP_VERSION,
      pid: process.pid,
      nodeVersion: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      hostBinding: process.env.HOSTNAME || '127.0.0.1',
      dataDirectory: getDataDirectory(),
      sqlite: {
        ok: dbCheck.ok,
        sizeBytes: getSqliteFileSizeBytes(),
        detail: dbCheck.detail,
      },
      runtimeMode: process.env.CORTEX_RUNTIME_MODE === 'tauri_sidecar' ? 'tauri_sidecar' : 'web_local',
      latencyMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    };
    return NextResponse.json(payload, { status: dbCheck.ok ? 200 : 503 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        service: 'project-cortex-backend',
        version: CURRENT_APP_VERSION,
        error: err instanceof Error ? err.message : 'Backend health check failed.',
        timestamp: new Date().toISOString(),
      },
      { status: 500 },
    );
  }
}
