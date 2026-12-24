import type {
  CognitivePhase,
  ControllerState,
  ControllerStatus,
  EpisodicMemoryRecord,
  GoalRecord,
  MemorySearchMatch,
  OperatingMode,
  SemanticMemoryRecord,
  WorkingMemoryItem,
} from '@/lib/types/cortex';

export const COGNITIVE_PHASES: readonly CognitivePhase[] = [
  'OBSERVE',
  'INTERPRET',
  'REMEMBER',
  'REASON',
  'PLAN',
  'ACT',
  'EVALUATE',
  'LEARN',
] as const;

export const LOCAL_VECTOR_DIMENSIONS = 64;

export function nextCognitivePhase(current: CognitivePhase): CognitivePhase {
  const idx = COGNITIVE_PHASES.indexOf(current);
  if (idx === -1) return 'OBSERVE';
  return COGNITIVE_PHASES[(idx + 1) % COGNITIVE_PHASES.length];
}

export function transitionControllerStatus(
  current: ControllerStatus,
  command: 'start' | 'pause' | 'resume' | 'stop' | 'emergency_stop' | 'reset',
): ControllerStatus {
  switch (command) {
    case 'emergency_stop':
      return 'emergency_stopped';
    case 'stop':
      return 'stopped';
    case 'pause':
      return current === 'running' ? 'paused' : current;
    case 'resume':
      return current === 'paused' ? 'running' : current;
    case 'start':
      return current === 'emergency_stopped' ? 'emergency_stopped' : 'running';
    case 'reset':
      return 'idle';
  }
}

export function createInitialControllerState(mode: OperatingMode = 'manual'): ControllerState {
  return {
    status: 'idle',
    mode,
    phase: 'OBSERVE',
    cycleCount: 0,
    lastTickAt: null,
    lastError: null,
    activeObjective: null,
    workingMemory: [],
  };
}

/**
 * Bounded working memory insertion with relevance-based eviction.
 */
export function upsertWorkingMemory(
  items: WorkingMemoryItem[],
  incoming: WorkingMemoryItem,
  capacity: number,
): { items: WorkingMemoryItem[]; evicted: WorkingMemoryItem[] } {
  const safeCap = Math.max(1, Math.min(64, Math.floor(capacity)));
  const clampedIncoming: WorkingMemoryItem = {
    ...incoming,
    relevance: Math.max(0, Math.min(1, incoming.relevance)),
  };

  const withoutDup = items.filter((item) => item.id !== clampedIncoming.id);
  const combined = [...withoutDup, clampedIncoming];

  combined.sort((a, b) => {
    if (b.relevance !== a.relevance) return b.relevance - a.relevance;
    return b.addedAt.localeCompare(a.addedAt);
  });

  if (combined.length <= safeCap) {
    return { items: combined, evicted: [] };
  }

  return {
    items: combined.slice(0, safeCap),
    evicted: combined.slice(safeCap),
  };
}

/**
 * Deterministic goal prioritization formula in [0, 100].
 */
export function computeGoalPriorityScore(input: {
  importance: number;
  urgency: number;
  feasibility: number;
  risk: number;
  resourceReadiness: number;
}): number {
  const clamp = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  const importance = clamp(input.importance);
  const urgency = clamp(input.urgency);
  const feasibility = clamp(input.feasibility);
  const risk = clamp(input.risk);
  const readiness = clamp(input.resourceReadiness);

  const weighted =
    importance * 0.34 +
    urgency * 0.24 +
    feasibility * 0.18 +
    readiness * 0.16 +
    (1 - risk) * 0.08;

  return Math.round(weighted * 1000) / 10;
}

export function sortGoalsByPriority(goals: GoalRecord[]): GoalRecord[] {
  return [...goals].sort((a, b) => {
    if (a.status === 'active' && b.status !== 'active') return -1;
    if (b.status === 'active' && a.status !== 'active') return 1;
    return b.priorityScore - a.priorityScore;
  });
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_\s]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

function fnv1aHash(token: string): number {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

/**
 * Computes a real deterministic L2-normalized local lexical hash vector (64 dims)
 * for offline semantic similarity ranking when no Ollama embedding model is running.
 * Explicitly distinguished from neural embeddings via embeddingSource: 'local_lexical'.
 */
export function computeLocalLexicalVector(text: string, dims = LOCAL_VECTOR_DIMENSIONS): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = tokenize(text);
  if (tokens.length === 0) return vec;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const h = fnv1aHash(token);
    vec[h % dims] += 1;
    if (i < tokens.length - 1) {
      const bigram = `${token}_${tokens[i + 1]}`;
      const bh = fnv1aHash(bigram);
      vec[bh % dims] += 0.65;
    }
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => Math.round((v / norm) * 10000) / 10000);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(-1, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

export function searchMemoriesHybrid<
  T extends { id: string; vector: number[]; tags: string[] }
>(
  items: T[],
  query: string,
  textExtractor: (item: T) => string,
  queryVectorOverride?: number[],
): MemorySearchMatch<T>[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return items.map((item) => ({ item, score: 1, matchReason: 'keyword' }));
  }

  const queryVec =
    queryVectorOverride && queryVectorOverride.length > 0
      ? queryVectorOverride
      : computeLocalLexicalVector(trimmed);

  const queryTokens = tokenize(trimmed);
  const results: MemorySearchMatch<T>[] = [];

  for (const item of items) {
    const corpus = `${textExtractor(item)} ${item.tags.join(' ')}`.toLowerCase();
    const substringMatch = corpus.includes(trimmed);
    const tokenHits =
      queryTokens.length > 0
        ? queryTokens.filter((t) => corpus.includes(t)).length / queryTokens.length
        : 0;
    const keywordScore = substringMatch ? Math.max(0.75, tokenHits) : tokenHits * 0.7;

    const vecScore =
      item.vector.length === queryVec.length ? Math.max(0, cosineSimilarity(queryVec, item.vector)) : 0;

    const combined = Math.round((keywordScore * 0.55 + vecScore * 0.45) * 1000) / 1000;
    if (combined >= 0.14 || substringMatch) {
      const matchReason =
        keywordScore > 0.1 && vecScore > 0.18
          ? 'hybrid'
          : vecScore >= keywordScore
            ? 'vector'
            : 'keyword';
      results.push({ item, score: combined, matchReason });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results;
}

export interface ConsolidationResult {
  episodicReviewed: number;
  semanticReviewed: number;
  duplicatePairsDetected: number;
  highImportanceRetained: number;
  lowConfidenceFlagged: number;
  summary: string;
}

/**
 * Deterministic local memory consolidation analysis.
 * Flags near-duplicate records via cosine similarity, low-confidence assumptions,
 * and computes retention statistics without deleting operator memories automatically.
 */
export function analyzeMemoryConsolidation(
  episodic: EpisodicMemoryRecord[],
  semantic: SemanticMemoryRecord[],
): ConsolidationResult {
  let duplicatePairs = 0;

  for (let i = 0; i < episodic.length; i += 1) {
    for (let j = i + 1; j < episodic.length; j += 1) {
      if (
        episodic[i].vector.length === episodic[j].vector.length &&
        cosineSimilarity(episodic[i].vector, episodic[j].vector) >= 0.92
      ) {
        duplicatePairs += 1;
      }
    }
  }

  for (let i = 0; i < semantic.length; i += 1) {
    for (let j = i + 1; j < semantic.length; j += 1) {
      if (
        semantic[i].vector.length === semantic[j].vector.length &&
        cosineSimilarity(semantic[i].vector, semantic[j].vector) >= 0.92
      ) {
        duplicatePairs += 1;
      }
    }
  }

  const highImportanceRetained =
    episodic.filter((m) => m.importance >= 0.7).length +
    semantic.filter((m) => m.importance >= 0.7).length;

  const lowConfidenceFlagged =
    episodic.filter((m) => m.confidence < 0.45).length +
    semantic.filter((m) => m.confidence < 0.45 || m.epistemicStatus === 'uncertain').length;

  const total = episodic.length + semantic.length;
  const summary =
    total === 0
      ? 'No episodic or semantic records present to consolidate.'
      : `Reviewed ${episodic.length} episodic and ${semantic.length} semantic records: ${highImportanceRetained} high-importance retained, ${duplicatePairs} near-duplicate pairs detected, ${lowConfidenceFlagged} low-confidence entries flagged.`;

  return {
    episodicReviewed: episodic.length,
    semanticReviewed: semantic.length,
    duplicatePairsDetected: duplicatePairs,
    highImportanceRetained,
    lowConfidenceFlagged,
    summary,
  };
}
