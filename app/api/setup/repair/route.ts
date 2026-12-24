import { NextResponse } from 'next/server';
import { listSetupLogs } from '@/lib/db/sqlite';
import { runSafeAutoRepair } from '@/lib/setup/orchestrator';

export const dynamic = 'force-dynamic';

export async function POST() {
  const result = await runSafeAutoRepair();
  return NextResponse.json({
    ...result,
    logs: listSetupLogs(200),
  });
}
