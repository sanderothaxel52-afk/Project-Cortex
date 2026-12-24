import { NextResponse } from 'next/server';
import {
  buildLearningSummary,
  listCognitiveEvents,
  listConversations,
  listDecisions,
  listEpisodicMemories,
  listGoals,
  listProceduralSkills,
  listSemanticMemories,
  loadControllerState,
  loadSettings,
} from '@/lib/db/sqlite';
import { probeOllama } from '@/lib/ollama/client';
import {
  buildDisconnectedMinecraftState,
  buildServiceProbes,
  collectSystemMetrics,
} from '@/lib/system/metrics';

export const dynamic = 'force-dynamic';

export async function GET() {
  const settings = loadSettings();
  const ollama = await probeOllama(settings.ollamaBaseUrl, 1200);
  const [metrics, services] = await Promise.all([
    Promise.resolve(collectSystemMetrics(settings)),
    buildServiceProbes(settings, ollama),
  ]);
  const controller = loadControllerState();
  const learning = buildLearningSummary(settings.pythonWorkerUrl);
  const mcService = services.find((s) => s.id === 'minecraft_worker');
  const pyService = services.find((s) => s.id === 'learning_worker');

  if (pyService?.status === 'online') {
    learning.workerConnected = true;
    learning.statusMessage = pyService.detail;
  }

  const minecraft = buildDisconnectedMinecraftState(settings);
  if (mcService?.status === 'online') {
    minecraft.workerConnected = true;
    minecraft.statusMessage = 'Local Mineflayer worker detected. Awaiting server connection.';
  }

  return NextResponse.json({
    settings,
    metrics,
    ollama,
    services,
    controller,
    minecraft,
    learning,
    goals: listGoals(),
    episodicMemories: listEpisodicMemories(),
    semanticMemories: listSemanticMemories(),
    proceduralSkills: listProceduralSkills(),
    decisions: listDecisions(50),
    conversations: listConversations(120),
    events: listCognitiveEvents(60),
  });
}
