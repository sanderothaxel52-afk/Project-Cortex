import { NextResponse } from 'next/server';
import {
  getCortexDirectoryLayoutStatus,
  listSetupLogs,
  loadSetupState,
} from '@/lib/db/sqlite';
import { getOfficialSources } from '@/lib/setup/orchestrator';

export const dynamic = 'force-dynamic';

export async function GET() {
  const state = loadSetupState();
  const logs = listSetupLogs(200);
  const directories = getCortexDirectoryLayoutStatus();
  const setupCompleted =
    state.lifecycleState === 'COMPLETED' ||
    state.lifecycleState === 'COMPLETED_WITH_WARNINGS';

  return NextResponse.json({
    state,
    logs,
    officialSources: getOfficialSources(),
    directories,
    setupCompleted,
  });
}
