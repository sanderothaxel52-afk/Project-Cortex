import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createDefaultSettings } from '@/lib/config/defaults';
import { resolveConfinedPath } from '@/lib/config/paths';
import {
  computeGoalPriorityScore,
  computeLocalLexicalVector,
  createInitialControllerState,
} from '@/lib/cognitive/controller';
import type {
  CognitiveEvent,
  ControllerState,
  ConversationMessage,
  CortexSettings,
  DecisionRecord,
  EpisodicMemoryRecord,
  GoalRecord,
  GoalStatus,
  GoalTier,
  LearningSummary,
  ProceduralSkillRecord,
  SemanticMemoryRecord,
} from '@/lib/types/cortex';
import { createInitialSetupState } from '@/lib/setup/state-machine';
import type {
  DiagnosticCheckResult,
  SetupLogEntry,
  SetupPersistedState,
  SetupReadinessVerdict,
} from '@/lib/setup/types';
import {
  createDefaultTrainingConfig,
  createDefaultWindowsStartupSettings,
  createInitialTrainingRunState,
} from '@/lib/training/service-graph';
import type {
  EmergencyStopEvent,
  ServiceLogEntry,
  TrainingConfig,
  TrainingMetricsSummary,
  TrainingRunState,
  WindowsStartupSettings,
} from '@/lib/training/types';

function resolveInitialDataDir(): string {
  const override = process.env.CORTEX_DATA_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.resolve(process.cwd(), '.cortex-data');
}

const DATA_DIR = resolveInitialDataDir();
const DB_PATH = resolveConfinedPath(DATA_DIR, 'cortex.db');

let dbInstance: DatabaseSync | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDataDirectory(): string {
  ensureDir();
  return DATA_DIR;
}

export function getSqliteFileSizeBytes(): number {
  try {
    return fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  } catch {
    return 0;
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDir();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS controller_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS episodic_memories (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      situation TEXT NOT NULL,
      context TEXT NOT NULL,
      actions_json TEXT NOT NULL,
      outcome TEXT NOT NULL,
      success INTEGER NOT NULL,
      lessons TEXT NOT NULL,
      location TEXT NOT NULL,
      confidence REAL NOT NULL,
      importance REAL NOT NULL,
      tags_json TEXT NOT NULL,
      embedding_source TEXT NOT NULL,
      vector_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS semantic_memories (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      concept TEXT NOT NULL,
      fact TEXT NOT NULL,
      relationship TEXT NOT NULL,
      epistemic_status TEXT NOT NULL,
      source TEXT NOT NULL,
      confidence REAL NOT NULL,
      importance REAL NOT NULL,
      tags_json TEXT NOT NULL,
      embedding_source TEXT NOT NULL,
      vector_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS procedural_skills (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      preconditions_json TEXT NOT NULL,
      required_resources_json TEXT NOT NULL,
      procedure_steps_json TEXT NOT NULL,
      expected_outcome TEXT NOT NULL,
      failure_conditions_json TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      successes INTEGER NOT NULL,
      version INTEGER NOT NULL,
      confidence REAL NOT NULL,
      importance REAL NOT NULL,
      tags_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS goals (
      id TEXT PRIMARY KEY,
      parent_id TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      tier TEXT NOT NULL,
      origin TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL NOT NULL,
      importance REAL NOT NULL,
      urgency REAL NOT NULL,
      feasibility REAL NOT NULL,
      risk REAL NOT NULL,
      resource_readiness REAL NOT NULL,
      priority_score REAL NOT NULL,
      dependencies_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      situation_summary TEXT NOT NULL,
      retrieved_memory_ids_json TEXT NOT NULL,
      objective TEXT NOT NULL,
      candidate_actions_json TEXT NOT NULL,
      selected_action TEXT NOT NULL,
      justification TEXT NOT NULL,
      confidence REAL NOT NULL,
      execution_result TEXT NOT NULL,
      model_used TEXT NOT NULL,
      latency_ms REAL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model_used TEXT,
      latency_ms REAL,
      context_snapshot TEXT
    );

    CREATE TABLE IF NOT EXISTS cognitive_events (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      phase TEXT NOT NULL,
      module TEXT NOT NULL,
      summary TEXT NOT NULL,
      detail TEXT NOT NULL,
      severity TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rl_episodes (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      environment TEXT NOT NULL,
      reward REAL NOT NULL,
      steps INTEGER NOT NULL,
      checkpoint_path TEXT
    );

    CREATE TABLE IF NOT EXISTS setup_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS setup_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      stage TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      detail TEXT
    );

    CREATE TABLE IF NOT EXISTS diagnostic_runs (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      verdict TEXT NOT NULL,
      results_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS training_run_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS service_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      service TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_events (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      reason TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      cancelled_queued_tasks INTEGER NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadSettings(): CortexSettings {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('app_settings');
  const defaults = createDefaultSettings();
  if (!row) {
    saveSettings(defaults);
    return defaults;
  }
  const parsed = safeJsonParse<Partial<CortexSettings>>(row.value_json, {});
  return { ...defaults, ...parsed };
}

export function saveSettings(next: CortexSettings): CortexSettings {
  const db = getDb();
  const stamped: CortexSettings = { ...next, updatedAt: new Date().toISOString() };
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run('app_settings', JSON.stringify(stamped), stamped.updatedAt);
  return stamped;
}

export function loadControllerState(): ControllerState {
  const db = getDb();
  const row = db.prepare('SELECT state_json FROM controller_state WHERE id = 1').get();
  if (!row) {
    const settings = loadSettings();
    const initial = createInitialControllerState(settings.operatingMode);
    saveControllerState(initial);
    return initial;
  }
  return safeJsonParse<ControllerState>(row.state_json, createInitialControllerState());
}

export function saveControllerState(state: ControllerState): ControllerState {
  const db = getDb();
  db.prepare(
    `INSERT INTO controller_state (id, state_json, updated_at)
     VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
  ).run(JSON.stringify(state), new Date().toISOString());
  return state;
}

export function appendCognitiveEvent(
  event: Omit<CognitiveEvent, 'id' | 'createdAt'>,
): CognitiveEvent {
  const db = getDb();
  const record: CognitiveEvent = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...event,
  };
  db.prepare(
    `INSERT INTO cognitive_events (id, created_at, phase, module, summary, detail, severity)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.createdAt,
    record.phase,
    record.module,
    record.summary,
    record.detail,
    record.severity,
  );
  return record;
}

export function listCognitiveEvents(limit = 60): CognitiveEvent[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM cognitive_events ORDER BY created_at DESC LIMIT ?')
    .all(limit);
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    phase: r.phase as CognitiveEvent['phase'],
    module: String(r.module),
    summary: String(r.summary),
    detail: String(r.detail),
    severity: r.severity as CognitiveEvent['severity'],
  }));
}

export function listEpisodicMemories(): EpisodicMemoryRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM episodic_memories ORDER BY created_at DESC').all();
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    situation: String(r.situation),
    context: String(r.context),
    actions: safeJsonParse<string[]>(r.actions_json, []),
    outcome: String(r.outcome),
    success: Boolean(r.success),
    lessons: String(r.lessons),
    location: String(r.location),
    confidence: Number(r.confidence),
    importance: Number(r.importance),
    tags: safeJsonParse<string[]>(r.tags_json, []),
    embeddingSource: (r.embedding_source === 'ollama' ? 'ollama' : 'local_lexical'),
    vector: safeJsonParse<number[]>(r.vector_json, []),
  }));
}

export function insertEpisodicMemory(
  input: Omit<EpisodicMemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'vector' | 'embeddingSource'>,
  vectorOverride?: { vector: number[]; source: 'ollama' | 'local_lexical' },
): EpisodicMemoryRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const textForVec = `${input.situation} ${input.context} ${input.outcome} ${input.lessons} ${input.tags.join(' ')}`;
  const vector = vectorOverride?.vector ?? computeLocalLexicalVector(textForVec);
  const embeddingSource = vectorOverride?.source ?? 'local_lexical';

  const record: EpisodicMemoryRecord = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    ...input,
    embeddingSource,
    vector,
  };

  db.prepare(
    `INSERT INTO episodic_memories (
      id, created_at, updated_at, situation, context, actions_json, outcome,
      success, lessons, location, confidence, importance, tags_json, embedding_source, vector_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.createdAt,
    record.updatedAt,
    record.situation,
    record.context,
    JSON.stringify(record.actions),
    record.outcome,
    record.success ? 1 : 0,
    record.lessons,
    record.location,
    record.confidence,
    record.importance,
    JSON.stringify(record.tags),
    record.embeddingSource,
    JSON.stringify(record.vector),
  );

  return record;
}

export function updateEpisodicMemory(
  id: string,
  patch: Partial<Omit<EpisodicMemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'vector' | 'embeddingSource'>>,
): EpisodicMemoryRecord | null {
  const existing = listEpisodicMemories().find((m) => m.id === id);
  if (!existing) return null;
  const merged = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  const textForVec = `${merged.situation} ${merged.context} ${merged.outcome} ${merged.lessons} ${merged.tags.join(' ')}`;
  const vector = computeLocalLexicalVector(textForVec);

  const db = getDb();
  db.prepare(
    `UPDATE episodic_memories
     SET updated_at = ?, situation = ?, context = ?, actions_json = ?, outcome = ?,
         success = ?, lessons = ?, location = ?, confidence = ?, importance = ?, tags_json = ?,
         embedding_source = ?, vector_json = ?
     WHERE id = ?`,
  ).run(
    merged.updatedAt,
    merged.situation,
    merged.context,
    JSON.stringify(merged.actions),
    merged.outcome,
    merged.success ? 1 : 0,
    merged.lessons,
    merged.location,
    merged.confidence,
    merged.importance,
    JSON.stringify(merged.tags),
    'local_lexical',
    JSON.stringify(vector),
    id,
  );
  return { ...merged, embeddingSource: 'local_lexical', vector };
}

export function listSemanticMemories(): SemanticMemoryRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM semantic_memories ORDER BY created_at DESC').all();
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    concept: String(r.concept),
    fact: String(r.fact),
    relationship: String(r.relationship),
    epistemicStatus: r.epistemic_status as SemanticMemoryRecord['epistemicStatus'],
    source: String(r.source),
    confidence: Number(r.confidence),
    importance: Number(r.importance),
    tags: safeJsonParse<string[]>(r.tags_json, []),
    embeddingSource: (r.embedding_source === 'ollama' ? 'ollama' : 'local_lexical'),
    vector: safeJsonParse<number[]>(r.vector_json, []),
  }));
}

export function insertSemanticMemory(
  input: Omit<SemanticMemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'vector' | 'embeddingSource'>,
  vectorOverride?: { vector: number[]; source: 'ollama' | 'local_lexical' },
): SemanticMemoryRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const textForVec = `${input.concept} ${input.fact} ${input.relationship} ${input.tags.join(' ')}`;
  const vector = vectorOverride?.vector ?? computeLocalLexicalVector(textForVec);
  const embeddingSource = vectorOverride?.source ?? 'local_lexical';

  const record: SemanticMemoryRecord = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    ...input,
    embeddingSource,
    vector,
  };

  db.prepare(
    `INSERT INTO semantic_memories (
      id, created_at, updated_at, concept, fact, relationship, epistemic_status,
      source, confidence, importance, tags_json, embedding_source, vector_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.createdAt,
    record.updatedAt,
    record.concept,
    record.fact,
    record.relationship,
    record.epistemicStatus,
    record.source,
    record.confidence,
    record.importance,
    JSON.stringify(record.tags),
    record.embeddingSource,
    JSON.stringify(record.vector),
  );

  return record;
}

export function updateSemanticMemory(
  id: string,
  patch: Partial<Omit<SemanticMemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'vector' | 'embeddingSource'>>,
): SemanticMemoryRecord | null {
  const existing = listSemanticMemories().find((m) => m.id === id);
  if (!existing) return null;
  const merged = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  const textForVec = `${merged.concept} ${merged.fact} ${merged.relationship} ${merged.tags.join(' ')}`;
  const vector = computeLocalLexicalVector(textForVec);

  const db = getDb();
  db.prepare(
    `UPDATE semantic_memories
     SET updated_at = ?, concept = ?, fact = ?, relationship = ?, epistemic_status = ?,
         source = ?, confidence = ?, importance = ?, tags_json = ?, embedding_source = ?, vector_json = ?
     WHERE id = ?`,
  ).run(
    merged.updatedAt,
    merged.concept,
    merged.fact,
    merged.relationship,
    merged.epistemicStatus,
    merged.source,
    merged.confidence,
    merged.importance,
    JSON.stringify(merged.tags),
    'local_lexical',
    JSON.stringify(vector),
    id,
  );
  return { ...merged, embeddingSource: 'local_lexical', vector };
}

export function listProceduralSkills(): ProceduralSkillRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM procedural_skills ORDER BY updated_at DESC').all();
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    name: String(r.name),
    description: String(r.description),
    preconditions: safeJsonParse<string[]>(r.preconditions_json, []),
    requiredResources: safeJsonParse<string[]>(r.required_resources_json, []),
    procedureSteps: safeJsonParse<string[]>(r.procedure_steps_json, []),
    expectedOutcome: String(r.expected_outcome),
    failureConditions: safeJsonParse<string[]>(r.failure_conditions_json, []),
    attempts: Number(r.attempts),
    successes: Number(r.successes),
    version: Number(r.version),
    confidence: Number(r.confidence),
    importance: Number(r.importance),
    tags: safeJsonParse<string[]>(r.tags_json, []),
  }));
}

export function insertProceduralSkill(
  input: Omit<ProceduralSkillRecord, 'id' | 'createdAt' | 'updatedAt'>,
): ProceduralSkillRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const record: ProceduralSkillRecord = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    ...input,
  };

  db.prepare(
    `INSERT INTO procedural_skills (
      id, created_at, updated_at, name, description, preconditions_json,
      required_resources_json, procedure_steps_json, expected_outcome,
      failure_conditions_json, attempts, successes, version, confidence, importance, tags_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.createdAt,
    record.updatedAt,
    record.name,
    record.description,
    JSON.stringify(record.preconditions),
    JSON.stringify(record.requiredResources),
    JSON.stringify(record.procedureSteps),
    record.expectedOutcome,
    JSON.stringify(record.failureConditions),
    record.attempts,
    record.successes,
    record.version,
    record.confidence,
    record.importance,
    JSON.stringify(record.tags),
  );

  return record;
}

export function deleteMemoryByKind(kind: 'episodic' | 'semantic' | 'procedural', id: string): boolean {
  const db = getDb();
  const sql =
    kind === 'episodic'
      ? 'DELETE FROM episodic_memories WHERE id = ?'
      : kind === 'semantic'
        ? 'DELETE FROM semantic_memories WHERE id = ?'
        : 'DELETE FROM procedural_skills WHERE id = ?';
  const result = db.prepare(sql).run(id);
  return result.changes > 0;
}

export function listGoals(): GoalRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM goals ORDER BY priority_score DESC, created_at DESC').all();
  return rows.map((r) => ({
    id: String(r.id),
    parentId: r.parent_id ? String(r.parent_id) : null,
    title: String(r.title),
    description: String(r.description),
    tier: r.tier as GoalTier,
    origin: r.origin as GoalRecord['origin'],
    status: r.status as GoalStatus,
    progress: Number(r.progress),
    importance: Number(r.importance),
    urgency: Number(r.urgency),
    feasibility: Number(r.feasibility),
    risk: Number(r.risk),
    resourceReadiness: Number(r.resource_readiness),
    priorityScore: Number(r.priority_score),
    dependencies: safeJsonParse<string[]>(r.dependencies_json, []),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function insertGoal(
  input: Omit<GoalRecord, 'id' | 'createdAt' | 'updatedAt' | 'priorityScore'>,
): GoalRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const priorityScore = computeGoalPriorityScore(input);
  const record: GoalRecord = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    ...input,
    priorityScore,
  };

  db.prepare(
    `INSERT INTO goals (
      id, parent_id, title, description, tier, origin, status, progress,
      importance, urgency, feasibility, risk, resource_readiness, priority_score,
      dependencies_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.parentId,
    record.title,
    record.description,
    record.tier,
    record.origin,
    record.status,
    record.progress,
    record.importance,
    record.urgency,
    record.feasibility,
    record.risk,
    record.resourceReadiness,
    record.priorityScore,
    JSON.stringify(record.dependencies),
    record.createdAt,
    record.updatedAt,
  );
  return record;
}

export function updateGoal(
  id: string,
  patch: Partial<Omit<GoalRecord, 'id' | 'createdAt' | 'updatedAt'>>,
): GoalRecord | null {
  const existing = listGoals().find((g) => g.id === id);
  if (!existing) return null;
  const merged = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  merged.priorityScore = computeGoalPriorityScore(merged);
  const db = getDb();
  db.prepare(
    `UPDATE goals
     SET parent_id = ?, title = ?, description = ?, tier = ?, origin = ?, status = ?, progress = ?,
         importance = ?, urgency = ?, feasibility = ?, risk = ?, resource_readiness = ?,
         priority_score = ?, dependencies_json = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    merged.parentId,
    merged.title,
    merged.description,
    merged.tier,
    merged.origin,
    merged.status,
    merged.progress,
    merged.importance,
    merged.urgency,
    merged.feasibility,
    merged.risk,
    merged.resourceReadiness,
    merged.priorityScore,
    JSON.stringify(merged.dependencies),
    merged.updatedAt,
    id,
  );
  return merged;
}

export function deleteGoal(id: string): boolean {
  const db = getDb();
  const result = db.prepare('DELETE FROM goals WHERE id = ?').run(id);
  return result.changes > 0;
}

export function listDecisions(limit = 50): DecisionRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM decisions ORDER BY created_at DESC LIMIT ?').all(limit);
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    situationSummary: String(r.situation_summary),
    retrievedMemoryIds: safeJsonParse<string[]>(r.retrieved_memory_ids_json, []),
    objective: String(r.objective),
    candidateActions: safeJsonParse<string[]>(r.candidate_actions_json, []),
    selectedAction: String(r.selected_action),
    justification: String(r.justification),
    confidence: Number(r.confidence),
    executionResult: String(r.execution_result),
    modelUsed: String(r.model_used),
    latencyMs: r.latency_ms === null || r.latency_ms === undefined ? null : Number(r.latency_ms),
    status: r.status as DecisionRecord['status'],
  }));
}

export function insertDecision(
  input: Omit<DecisionRecord, 'id' | 'createdAt'>,
): DecisionRecord {
  const db = getDb();
  const record: DecisionRecord = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...input,
  };
  db.prepare(
    `INSERT INTO decisions (
      id, created_at, situation_summary, retrieved_memory_ids_json, objective,
      candidate_actions_json, selected_action, justification, confidence,
      execution_result, model_used, latency_ms, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.createdAt,
    record.situationSummary,
    JSON.stringify(record.retrievedMemoryIds),
    record.objective,
    JSON.stringify(record.candidateActions),
    record.selectedAction,
    record.justification,
    record.confidence,
    record.executionResult,
    record.modelUsed,
    record.latencyMs,
    record.status,
  );
  return record;
}

export function listConversations(limit = 100): ConversationMessage[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM conversations ORDER BY created_at ASC LIMIT ?')
    .all(limit);
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    role: r.role as ConversationMessage['role'],
    content: String(r.content),
    modelUsed: r.model_used ? String(r.model_used) : null,
    latencyMs: r.latency_ms === null || r.latency_ms === undefined ? null : Number(r.latency_ms),
    contextSnapshot: r.context_snapshot ? String(r.context_snapshot) : null,
  }));
}

export function insertConversationMessage(
  input: Omit<ConversationMessage, 'id' | 'createdAt'>,
): ConversationMessage {
  const db = getDb();
  const record: ConversationMessage = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...input,
  };
  db.prepare(
    `INSERT INTO conversations (id, created_at, role, content, model_used, latency_ms, context_snapshot)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.createdAt,
    record.role,
    record.content,
    record.modelUsed,
    record.latencyMs,
    record.contextSnapshot,
  );
  return record;
}

export function clearConversations(): void {
  getDb().prepare('DELETE FROM conversations').run();
}

export function buildLearningSummary(pythonWorkerEndpoint: string): LearningSummary {
  const episodic = listEpisodicMemories();
  const semantic = listSemanticMemories();
  const skills = listProceduralSkills();
  const goals = listGoals();
  const decisions = listDecisions(100);
  const db = getDb();
  const rlRow = db.prepare('SELECT COUNT(*) as cnt FROM rl_episodes').get();
  const trainingEpisodes = rlRow ? Number(rlRow.cnt) : 0;

  const successfulTasks = episodic.filter((m) => m.success).length;
  const failedTasks = episodic.filter((m) => !m.success).length;

  const byDate = new Map<string, { episodic: number; semantic: number; procedural: number }>();
  const bump = (iso: string, key: 'episodic' | 'semantic' | 'procedural') => {
    const day = iso.slice(0, 10);
    const entry = byDate.get(day) ?? { episodic: 0, semantic: 0, procedural: 0 };
    entry[key] += 1;
    byDate.set(day, entry);
  };
  episodic.forEach((m) => bump(m.createdAt, 'episodic'));
  semantic.forEach((m) => bump(m.createdAt, 'semantic'));
  skills.forEach((m) => bump(m.createdAt, 'procedural'));

  let cumE = 0;
  let cumS = 0;
  let cumP = 0;
  const memoryGrowthSeries = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => {
      cumE += counts.episodic;
      cumS += counts.semantic;
      cumP += counts.procedural;
      return {
        date,
        episodic: cumE,
        semantic: cumS,
        procedural: cumP,
        total: cumE + cumS + cumP,
      };
    });

  const latencySeries = decisions
    .filter((d) => d.latencyMs !== null && Number.isFinite(d.latencyMs))
    .slice(0, 20)
    .reverse()
    .map((d) => ({
      timestamp: d.createdAt.slice(11, 19),
      latencyMs: Math.round(d.latencyMs ?? 0),
      model: d.modelUsed,
    }));

  return {
    workerConnected: false,
    workerEndpoint: pythonWorkerEndpoint,
    statusMessage: 'Optional Python PyTorch/Gymnasium learning worker is not running on localhost.',
    totalTasks: episodic.length,
    successfulTasks,
    failedTasks,
    deaths: 0,
    explorationDistance: 0,
    resourcesCollected: 0,
    trainingEpisodes,
    goalsCompleted: goals.filter((g) => g.status === 'completed').length,
    goalsActive: goals.filter((g) => g.status === 'active').length,
    memoryCounts: {
      episodic: episodic.length,
      semantic: semantic.length,
      procedural: skills.length,
      total: episodic.length + semantic.length + skills.length,
    },
    decisionsCount: decisions.length,
    skillStats: skills.map((s) => ({
      id: s.id,
      name: s.name,
      attempts: s.attempts,
      successes: s.successes,
      successRate: s.attempts > 0 ? Math.round((s.successes / s.attempts) * 1000) / 10 : 0,
      version: s.version,
    })),
    memoryGrowthSeries,
    latencySeries,
  };
}

export const CORTEX_SUBDIRECTORIES = [
  'database/backups',
  'models',
  'workers/minecraft',
  'workers/learning',
  'logs',
  'configuration',
  'cache',
  'downloads',
] as const;

export function ensureCortexDirectoryLayout(): Array<{ path: string; exists: boolean }> {
  ensureDir();
  return CORTEX_SUBDIRECTORIES.map((sub) => {
    const full = resolveConfinedPath(DATA_DIR, sub);
    if (!fs.existsSync(full)) {
      fs.mkdirSync(full, { recursive: true });
    }
    return { path: full, exists: fs.existsSync(full) };
  });
}

export function getCortexDirectoryLayoutStatus(): Array<{ path: string; exists: boolean }> {
  return CORTEX_SUBDIRECTORIES.map((sub) => {
    const full = resolveConfinedPath(DATA_DIR, sub);
    return { path: full, exists: fs.existsSync(full) };
  });
}

export function verifySqliteIntegrity(): { ok: boolean; detail: string } {
  try {
    const db = getDb();
    const row = db.prepare('PRAGMA integrity_check;').get();
    const result = row ? String(Object.values(row)[0]) : 'unknown';
    return {
      ok: result.toLowerCase() === 'ok',
      detail: result.toLowerCase() === 'ok' ? 'PRAGMA integrity_check returned ok.' : `Integrity check returned: ${result}`,
    };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'SQLite integrity check failed.',
    };
  }
}

export function runSqliteReadWriteProbe(): { ok: boolean; detail: string; latencyMs: number } {
  const start = Date.now();
  try {
    const db = getDb();
    const probeKey = `_probe_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      probeKey,
      JSON.stringify({ ok: true }),
      now,
    );
    const readBack = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(probeKey);
    db.prepare('DELETE FROM settings WHERE key = ?').run(probeKey);
    const valid = Boolean(readBack && String(readBack.value_json).includes('"ok":true'));
    return {
      ok: valid,
      detail: valid ? 'Write, read-back, and cleanup succeeded.' : 'Read-back value mismatch.',
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'SQLite read/write probe failed.',
      latencyMs: Date.now() - start,
    };
  }
}

export function createSqliteBackup(): { ok: boolean; backupPath: string | null; detail: string } {
  try {
    ensureCortexDirectoryLayout();
    getDb().exec('PRAGMA wal_checkpoint(TRUNCATE);');
    if (!fs.existsSync(DB_PATH)) {
      return { ok: false, backupPath: null, detail: 'Database file does not exist yet.' };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `database/backups/cortex-backup-${stamp}.db`;
    const target = resolveConfinedPath(DATA_DIR, filename);
    fs.copyFileSync(DB_PATH, target);
    return { ok: true, backupPath: target, detail: `Created local backup at ${target}.` };
  } catch (err) {
    return {
      ok: false,
      backupPath: null,
      detail: err instanceof Error ? err.message : 'Failed to create SQLite backup.',
    };
  }
}

export function loadSetupState(): SetupPersistedState {
  const db = getDb();
  const row = db.prepare('SELECT state_json FROM setup_state WHERE id = 1').get();
  const initial = createInitialSetupState();
  if (!row) {
    saveSetupState(initial);
    return initial;
  }
  const parsed = safeJsonParse<Partial<SetupPersistedState>>(row.state_json, {});
  return { ...initial, ...parsed };
}

export function saveSetupState(state: SetupPersistedState): SetupPersistedState {
  const db = getDb();
  const stamped: SetupPersistedState = { ...state, updatedAt: new Date().toISOString() };
  db.prepare(
    `INSERT INTO setup_state (id, state_json, updated_at)
     VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
  ).run(JSON.stringify(stamped), stamped.updatedAt);
  return stamped;
}

export function appendSetupLog(
  entry: Omit<SetupLogEntry, 'id' | 'timestamp'>,
): SetupLogEntry {
  const db = getDb();
  const record: SetupLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  db.prepare(
    `INSERT INTO setup_logs (id, timestamp, stage, level, message, detail)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.timestamp,
    record.stage,
    record.level,
    record.message,
    record.detail ?? null,
  );
  return record;
}

export function listSetupLogs(limit = 200): SetupLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM setup_logs ORDER BY timestamp DESC LIMIT ?')
    .all(limit);
  return rows.map((r) => ({
    id: String(r.id),
    timestamp: String(r.timestamp),
    stage: String(r.stage) as SetupLogEntry['stage'],
    level: r.level as SetupLogEntry['level'],
    message: String(r.message),
    detail: r.detail ? String(r.detail) : undefined,
  }));
}

export function clearSetupLogs(): void {
  getDb().prepare('DELETE FROM setup_logs').run();
}

export function recordDiagnosticRun(
  verdict: SetupReadinessVerdict,
  results: DiagnosticCheckResult[],
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO diagnostic_runs (id, created_at, verdict, results_json)
     VALUES (?, ?, ?, ?)`,
  ).run(crypto.randomUUID(), new Date().toISOString(), verdict, JSON.stringify(results));
}

export function loadTrainingConfig(): TrainingConfig {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('training_config');
  const defaults = createDefaultTrainingConfig();
  if (!row) {
    saveTrainingConfig(defaults);
    return defaults;
  }
  const parsed = safeJsonParse<Partial<TrainingConfig>>(row.value_json, {});
  return { ...defaults, ...parsed, llmFineTuningAuthorized: false };
}

export function saveTrainingConfig(config: TrainingConfig): TrainingConfig {
  const db = getDb();
  const stamped: TrainingConfig = {
    ...config,
    llmFineTuningAuthorized: false,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run('training_config', JSON.stringify(stamped), stamped.updatedAt);
  return stamped;
}

export function loadWindowsStartupSettings(): WindowsStartupSettings {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('windows_startup');
  const defaults = createDefaultWindowsStartupSettings();
  if (!row) {
    saveWindowsStartupSettings(defaults);
    return defaults;
  }
  const parsed = safeJsonParse<Partial<WindowsStartupSettings>>(row.value_json, {});
  return { ...defaults, ...parsed };
}

export function saveWindowsStartupSettings(
  next: WindowsStartupSettings,
): WindowsStartupSettings {
  const db = getDb();
  const stamped: WindowsStartupSettings = { ...next, updatedAt: new Date().toISOString() };
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run('windows_startup', JSON.stringify(stamped), stamped.updatedAt);
  return stamped;
}

export function loadTrainingRunState(): TrainingRunState {
  const db = getDb();
  const row = db.prepare('SELECT state_json FROM training_run_state WHERE id = 1').get();
  const initial = createInitialTrainingRunState(loadTrainingConfig());
  if (!row) {
    saveTrainingRunState(initial);
    return initial;
  }
  const parsed = safeJsonParse<Partial<TrainingRunState>>(row.state_json, {});
  return { ...initial, ...parsed, llmWeightsTraining: false };
}

export function saveTrainingRunState(state: TrainingRunState): TrainingRunState {
  const db = getDb();
  const stamped: TrainingRunState = {
    ...state,
    llmWeightsTraining: false,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO training_run_state (id, state_json, updated_at)
     VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
  ).run(JSON.stringify(stamped), stamped.updatedAt);
  return stamped;
}

export function appendServiceLog(
  entry: Omit<ServiceLogEntry, 'id' | 'timestamp'>,
): ServiceLogEntry {
  const db = getDb();
  const record: ServiceLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  db.prepare(
    `INSERT INTO service_logs (id, timestamp, service, level, message)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(record.id, record.timestamp, record.service, record.level, record.message);
  return record;
}

export function listServiceLogs(limit = 100): ServiceLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM service_logs ORDER BY timestamp DESC LIMIT ?')
    .all(limit);
  return rows.map((r) => ({
    id: String(r.id),
    timestamp: String(r.timestamp),
    service: String(r.service) as ServiceLogEntry['service'],
    level: r.level as ServiceLogEntry['level'],
    message: String(r.message),
  }));
}

export function recordEmergencyEvent(
  input: Omit<EmergencyStopEvent, 'id' | 'timestamp'>,
): EmergencyStopEvent {
  const db = getDb();
  const event: EmergencyStopEvent = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...input,
  };
  db.prepare(
    `INSERT INTO emergency_events (id, timestamp, reason, previous_status, cancelled_queued_tasks)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    event.id,
    event.timestamp,
    event.reason,
    event.previousStatus,
    event.cancelledQueuedTasks,
  );
  return event;
}

export function listEmergencyEvents(limit = 30): EmergencyStopEvent[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM emergency_events ORDER BY timestamp DESC LIMIT ?')
    .all(limit);
  return rows.map((r) => ({
    id: String(r.id),
    timestamp: String(r.timestamp),
    reason: String(r.reason),
    previousStatus: String(r.previous_status) as EmergencyStopEvent['previousStatus'],
    cancelledQueuedTasks: Number(r.cancelled_queued_tasks),
  }));
}

export function buildTrainingMetricsSummary(): TrainingMetricsSummary {
  const db = getDb();
  const episodic = Number(db.prepare('SELECT COUNT(*) AS c FROM episodic_memories').get()?.c ?? 0);
  const semantic = Number(db.prepare('SELECT COUNT(*) AS c FROM semantic_memories').get()?.c ?? 0);
  const skills = Number(db.prepare('SELECT COUNT(*) AS c FROM procedural_skills').get()?.c ?? 0);
  const skillsImproved = Number(
    db.prepare('SELECT COUNT(*) AS c FROM procedural_skills WHERE version > 1').get()?.c ?? 0,
  );
  const okDecisions = Number(
    db.prepare("SELECT COUNT(*) AS c FROM decisions WHERE status = 'executed'").get()?.c ?? 0,
  );
  const failedDecisions = Number(
    db.prepare("SELECT COUNT(*) AS c FROM decisions WHERE status = 'failed'").get()?.c ?? 0,
  );
  const episodes = Number(db.prepare('SELECT COUNT(*) AS c FROM rl_episodes').get()?.c ?? 0);
  const avgRewardRow = db.prepare('SELECT AVG(reward) AS avg_r FROM rl_episodes').get();
  const avgReward =
    episodes > 0 && avgRewardRow?.avg_r !== null && avgRewardRow?.avg_r !== undefined
      ? Math.round(Number(avgRewardRow.avg_r) * 100) / 100
      : null;
  const lastLatRow = db
    .prepare('SELECT latency_ms FROM decisions WHERE latency_ms IS NOT NULL ORDER BY created_at DESC LIMIT 1')
    .get();
  const lastLatency =
    lastLatRow?.latency_ms !== null && lastLatRow?.latency_ms !== undefined
      ? Number(lastLatRow.latency_ms)
      : null;

  return {
    totalExperiences: episodic,
    learningEpisodes: episodes,
    successfulTasks: okDecisions,
    failedTasks: failedDecisions,
    averageReward: avgReward,
    skillsCreated: skills,
    skillsImproved,
    memoriesConsolidated: semantic,
    tokensGenerated: null,
    lastInferenceLatencyMs: lastLatency,
  };
}
