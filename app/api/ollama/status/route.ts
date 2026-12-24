import { NextRequest, NextResponse } from 'next/server';
import { loadSettings } from '@/lib/db/sqlite';
import { probeOllama } from '@/lib/ollama/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const settings = loadSettings();
  const requested = req.nextUrl.searchParams.get('baseUrl');
  const status = await probeOllama(requested || settings.ollamaBaseUrl, 2500);
  return NextResponse.json(status);
}
