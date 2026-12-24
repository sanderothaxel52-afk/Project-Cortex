import { NextResponse } from 'next/server';
import { clearSetupLogs, saveSetupState } from '@/lib/db/sqlite';
import { createInitialSetupState } from '@/lib/setup/state-machine';

export const dynamic = 'force-dynamic';

export async function POST() {
  // Never deletes user memories, goals, settings, or conversations.
  clearSetupLogs();
  const reset = saveSetupState(createInitialSetupState());
  return NextResponse.json({ state: reset });
}
