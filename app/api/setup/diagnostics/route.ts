import { NextResponse } from 'next/server';
import { loadSetupState, saveSetupState, appendSetupLog } from '@/lib/db/sqlite';
import { runSystemDiagnostics } from '@/lib/setup/orchestrator';

export const dynamic = 'force-dynamic';

export async function POST() {
  const { verdict, results } = await runSystemDiagnostics();
  const current = loadSetupState();
  const updated = saveSetupState({
    ...current,
    diagnostics: results,
    readinessVerdict: verdict,
  });

  appendSetupLog({
    stage: 'system_verification',
    level: verdict === 'SETUP_INCOMPLETE' ? 'warn' : 'info',
    message: `Ran system diagnostics: ${results.filter((r) => r.status === 'passed').length}/${results.length} passed (${verdict.replaceAll('_', ' ')}).`,
  });

  return NextResponse.json({ state: updated, verdict, results });
}
