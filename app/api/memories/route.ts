import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { searchMemoriesHybrid } from '@/lib/cognitive/controller';
import {
  appendCognitiveEvent,
  deleteMemoryByKind,
  insertEpisodicMemory,
  insertProceduralSkill,
  insertSemanticMemory,
  listEpisodicMemories,
  listProceduralSkills,
  listSemanticMemories,
  loadSettings,
  updateEpisodicMemory,
  updateSemanticMemory,
} from '@/lib/db/sqlite';
import { generateEmbeddingWithOllama } from '@/lib/ollama/client';

export const dynamic = 'force-dynamic';

const EpisodicPayloadSchema = z.object({
  situation: z.string().trim().min(1).max(600),
  context: z.string().trim().max(1000).default(''),
  actions: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  outcome: z.string().trim().min(1).max(800),
  success: z.boolean(),
  lessons: z.string().trim().max(1000).default(''),
  location: z.string().trim().max(120).default(''),
  confidence: z.number().min(0).max(1),
  importance: z.number().min(0).max(1),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

const SemanticPayloadSchema = z.object({
  concept: z.string().trim().min(1).max(160),
  fact: z.string().trim().min(1).max(1200),
  relationship: z.string().trim().max(300).default(''),
  epistemicStatus: z.enum(['verified', 'inferred', 'uncertain']),
  source: z.string().trim().max(160).default('operator'),
  confidence: z.number().min(0).max(1),
  importance: z.number().min(0).max(1),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

const ProceduralPayloadSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(800).default(''),
  preconditions: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  requiredResources: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  procedureSteps: z.array(z.string().trim().min(1).max(240)).max(30).default([]),
  expectedOutcome: z.string().trim().max(400).default(''),
  failureConditions: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  attempts: z.number().int().min(0).max(100000).default(0),
  successes: z.number().int().min(0).max(100000).default(0),
  version: z.number().int().min(1).max(1000).default(1),
  confidence: z.number().min(0).max(1).default(0.5),
  importance: z.number().min(0).max(1).default(0.5),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get('q') ?? '';
  const episodic = listEpisodicMemories();
  const semantic = listSemanticMemories();
  const procedural = listProceduralSkills();

  if (!query.trim()) {
    return NextResponse.json({
      episodic,
      semantic,
      procedural,
      searchMode: 'none',
    });
  }

  const episodicMatches = searchMemoriesHybrid(
    episodic,
    query,
    (m) => `${m.situation} ${m.context} ${m.outcome} ${m.lessons} ${m.location}`,
  );
  const semanticMatches = searchMemoriesHybrid(
    semantic,
    query,
    (m) => `${m.concept} ${m.fact} ${m.relationship} ${m.source}`,
  );

  const qLower = query.toLowerCase();
  const proceduralMatches = procedural
    .filter((s) =>
      `${s.name} ${s.description} ${s.procedureSteps.join(' ')} ${s.tags.join(' ')}`
        .toLowerCase()
        .includes(qLower),
    )
    .map((item) => ({ item, score: 1, matchReason: 'keyword' as const }));

  return NextResponse.json({
    episodic: episodicMatches.map((m) => m.item),
    semantic: semanticMatches.map((m) => m.item),
    procedural: proceduralMatches.map((m) => m.item),
    scores: {
      episodic: Object.fromEntries(episodicMatches.map((m) => [m.item.id, { score: m.score, reason: m.matchReason }])),
      semantic: Object.fromEntries(semanticMatches.map((m) => [m.item.id, { score: m.score, reason: m.matchReason }])),
    },
    searchMode: 'hybrid_lexical_vector',
  });
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const envelope = z
    .object({
      kind: z.enum(['episodic', 'semantic', 'procedural']),
      payload: z.unknown(),
    })
    .safeParse(raw);

  if (!envelope.success) {
    return NextResponse.json({ error: 'Invalid memory envelope.' }, { status: 400 });
  }

  const settings = loadSettings();

  if (envelope.data.kind === 'episodic') {
    const parsed = EpisodicPayloadSchema.safeParse(envelope.data.payload);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid episodic memory.' }, { status: 400 });
    }
    const embed = settings.activeEmbeddingModel
      ? await generateEmbeddingWithOllama(
          settings,
          `${parsed.data.situation} ${parsed.data.outcome} ${parsed.data.lessons}`,
        )
      : null;

    const item = insertEpisodicMemory(
      parsed.data,
      embed?.ok && embed.vector ? { vector: embed.vector, source: 'ollama' } : undefined,
    );
    appendCognitiveEvent({
      phase: 'LEARN',
      module: 'Episodic Memory',
      summary: 'Recorded episodic experience',
      detail: `${item.situation.slice(0, 80)} (${item.success ? 'success' : 'failure'}).`,
      severity: 'info',
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  if (envelope.data.kind === 'semantic') {
    const parsed = SemanticPayloadSchema.safeParse(envelope.data.payload);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid semantic memory.' }, { status: 400 });
    }
    const embed = settings.activeEmbeddingModel
      ? await generateEmbeddingWithOllama(settings, `${parsed.data.concept}: ${parsed.data.fact}`)
      : null;

    const item = insertSemanticMemory(
      parsed.data,
      embed?.ok && embed.vector ? { vector: embed.vector, source: 'ollama' } : undefined,
    );
    appendCognitiveEvent({
      phase: 'REMEMBER',
      module: 'Semantic Memory',
      summary: `Stored knowledge: ${item.concept}`,
      detail: `Epistemic status: ${item.epistemicStatus}.`,
      severity: 'info',
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  const parsed = ProceduralPayloadSchema.safeParse(envelope.data.payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid skill.' }, { status: 400 });
  }
  const safeSuccesses = Math.min(parsed.data.successes, parsed.data.attempts);
  const item = insertProceduralSkill({ ...parsed.data, successes: safeSuccesses });
  appendCognitiveEvent({
    phase: 'LEARN',
    module: 'Procedural Memory',
    summary: `Saved skill: ${item.name}`,
    detail: `Version ${item.version} with ${item.procedureSteps.length} steps.`,
    severity: 'info',
  });
  return NextResponse.json({ item }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const env = z
    .object({
      kind: z.enum(['episodic', 'semantic']),
      id: z.string().trim().min(1),
      patch: z.unknown(),
    })
    .safeParse(raw);

  if (!env.success) {
    return NextResponse.json({ error: 'Invalid memory update payload.' }, { status: 400 });
  }

  if (env.data.kind === 'episodic') {
    const parsed = EpisodicPayloadSchema.partial().safeParse(env.data.patch);
    if (!parsed.success) return NextResponse.json({ error: 'Invalid patch fields.' }, { status: 400 });
    const updated = updateEpisodicMemory(env.data.id, parsed.data);
    if (!updated) return NextResponse.json({ error: 'Memory record not found.' }, { status: 404 });
    return NextResponse.json({ item: updated });
  }

  const parsed = SemanticPayloadSchema.partial().safeParse(env.data.patch);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid patch fields.' }, { status: 400 });
  const updated = updateSemanticMemory(env.data.id, parsed.data);
  if (!updated) return NextResponse.json({ error: 'Memory record not found.' }, { status: 404 });
  return NextResponse.json({ item: updated });
}

export async function DELETE(req: NextRequest) {
  const kind = req.nextUrl.searchParams.get('kind');
  const id = req.nextUrl.searchParams.get('id');
  if ((kind !== 'episodic' && kind !== 'semantic' && kind !== 'procedural') || !id) {
    return NextResponse.json({ error: 'Specify valid kind and id query parameters.' }, { status: 400 });
  }
  const removed = deleteMemoryByKind(kind, id);
  if (!removed) return NextResponse.json({ error: 'Memory record not found.' }, { status: 404 });
  appendCognitiveEvent({
    phase: 'REMEMBER',
    module: 'Memory Service',
    summary: `Deleted ${kind} record`,
    detail: `Removed record ${id.slice(0, 8)} from local SQLite.`,
    severity: 'warn',
  });
  return NextResponse.json({ ok: true });
}
