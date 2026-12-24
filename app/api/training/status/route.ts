import { NextResponse } from 'next/server';
import { getTrainingStatusPayload } from '@/lib/training/orchestrator';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const payload = await getTrainingStatusPayload();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to read training status.' },
      { status: 500 },
    );
  }
}
