import { NextResponse } from 'next/server';
import { analyzeMemoryConsolidation } from '@/lib/cognitive/controller';
import {
  appendCognitiveEvent,
  listEpisodicMemories,
  listSemanticMemories,
} from '@/lib/db/sqlite';

export const dynamic = 'force-dynamic';

export async function POST() {
  const episodic = listEpisodicMemories();
  const semantic = listSemanticMemories();
  const result = analyzeMemoryConsolidation(episodic, semantic);

  appendCognitiveEvent({
    phase: 'LEARN',
    module: 'Memory Consolidation',
    summary: 'Completed local memory consolidation pass',
    detail: result.summary,
    severity: result.duplicatePairsDetected > 0 ? 'warn' : 'info',
  });

  return NextResponse.json(result);
}
