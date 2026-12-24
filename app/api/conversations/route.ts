import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { searchMemoriesHybrid } from '@/lib/cognitive/controller';
import {
  appendCognitiveEvent,
  clearConversations,
  insertConversationMessage,
  insertDecision,
  listConversations,
  listEpisodicMemories,
  listGoals,
  listSemanticMemories,
  loadSettings,
} from '@/lib/db/sqlite';
import { generateWithOllama, probeOllama } from '@/lib/ollama/client';

export const dynamic = 'force-dynamic';

const PostMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  includeContext: z.boolean().default(true),
});

export async function GET() {
  return NextResponse.json({ messages: listConversations(120) });
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = PostMessageSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Message content is required.' }, { status: 400 });
  }

  const settings = loadSettings();
  const content = parsed.data.content;

  // Retrieve real SQLite memories & active goals for context
  const episodic = listEpisodicMemories();
  const semantic = listSemanticMemories();
  const goals = listGoals().filter((g) => g.status === 'active');

  const topEpisodic = searchMemoriesHybrid(
    episodic,
    content,
    (m) => `${m.situation} ${m.outcome} ${m.lessons}`,
  ).slice(0, 3);

  const topSemantic = searchMemoriesHybrid(
    semantic,
    content,
    (m) => `${m.concept} ${m.fact}`,
  ).slice(0, 3);

  const contextLines = parsed.data.includeContext
    ? [
        `Active mode: ${settings.operatingMode}`,
        `Minecraft worker: disconnected (no live world observations available)`,
        `Active goals (${goals.length}): ${goals.slice(0, 5).map((g) => `${g.title} [${Math.round(g.progress)}%]`).join('; ') || 'none'}`,
        `Relevant episodic memories (${topEpisodic.length}): ${topEpisodic.map((m) => m.item.situation).join('; ') || 'none'}`,
        `Relevant semantic facts (${topSemantic.length}): ${topSemantic.map((m) => `${m.item.concept}: ${m.item.fact}`).join('; ') || 'none'}`,
      ]
    : ['Context injection disabled by operator.'];

  const contextSnapshot = contextLines.join('\n');

  const operatorMsg = insertConversationMessage({
    role: 'operator',
    content,
    modelUsed: null,
    latencyMs: null,
    contextSnapshot,
  });

  const ollamaStatus = await probeOllama(settings.ollamaBaseUrl, 1200);
  if (!ollamaStatus.reachable || !settings.activeReasoningModel) {
    const reason = !ollamaStatus.reachable
      ? `No local Ollama runtime detected at ${settings.ollamaBaseUrl}. Your message has been saved locally to SQLite. Start Ollama and select an installed model in Models to receive local AI responses. No cloud API fallback was used.`
      : `Ollama is reachable at ${settings.ollamaBaseUrl}, but no active reasoning model is selected. Open Models to choose one of the ${ollamaStatus.models.length} installed local models. Your message has been saved locally.`;

    const systemMsg = insertConversationMessage({
      role: 'system',
      content: reason,
      modelUsed: null,
      latencyMs: null,
      contextSnapshot: null,
    });

    appendCognitiveEvent({
      phase: 'REASON',
      module: 'Reasoning Engine',
      summary: 'Inference deferred — local model unavailable',
      detail: reason,
      severity: 'warn',
    });

    return NextResponse.json({
      operatorMessage: operatorMsg,
      replyMessage: systemMsg,
      decision: null,
    });
  }

  const history = listConversations(16)
    .filter((m) => m.role === 'operator' || m.role === 'cortex')
    .slice(-10)
    .map((m) => ({
      role: m.role === 'operator' ? ('user' as const) : ('assistant' as const),
      content: m.content,
    }));

  const gen = await generateWithOllama(settings, [
    {
      role: 'system',
      content: [
        `You are ${settings.agentName}. ${settings.agentPersona}`,
        'Strict honesty rule: never invent memories, Minecraft coordinates, inventory items, or executed actions.',
        'Current verified local state:',
        contextSnapshot,
      ].join('\n'),
    },
    ...history,
  ]);

  if (!gen.ok || !gen.reply) {
    const errMsg = insertConversationMessage({
      role: 'system',
      content: `Local inference failed: ${gen.error || 'Unknown error'}. No cloud fallback was attempted.`,
      modelUsed: gen.model || null,
      latencyMs: gen.latencyMs,
      contextSnapshot: null,
    });
    return NextResponse.json({
      operatorMessage: operatorMsg,
      replyMessage: errMsg,
      decision: null,
    });
  }

  const cortexMsg = insertConversationMessage({
    role: 'cortex',
    content: gen.reply,
    modelUsed: gen.model,
    latencyMs: gen.latencyMs,
    contextSnapshot,
  });

  const decision = insertDecision({
    situationSummary: content.slice(0, 220),
    retrievedMemoryIds: [
      ...topEpisodic.map((m) => m.item.id),
      ...topSemantic.map((m) => m.item.id),
    ],
    objective: goals[0]?.title || 'Respond to operator inquiry using verified local state',
    candidateActions: ['reply_with_local_state'],
    selectedAction: 'reply_with_local_state',
    justification: 'Generated locally via Ollama using persisted SQLite context.',
    confidence: 0.7,
    executionResult: 'delivered_to_operator_console',
    modelUsed: gen.model,
    latencyMs: gen.latencyMs,
    status: 'executed',
  });

  appendCognitiveEvent({
    phase: 'REASON',
    module: 'Reasoning Engine',
    summary: `Local response via ${gen.model}`,
    detail: `Completed in ${gen.latencyMs ?? 0}ms using ${topEpisodic.length + topSemantic.length} retrieved memories.`,
    severity: 'info',
  });

  return NextResponse.json({
    operatorMessage: operatorMsg,
    replyMessage: cortexMsg,
    decision,
  });
}

export async function DELETE() {
  clearConversations();
  return NextResponse.json({ ok: true });
}
