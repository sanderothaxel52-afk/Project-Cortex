import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  validateLocalMinecraftHost,
  validateLoopbackHttpUrl,
} from '../config/defaults';
import { resolveConfinedPath } from '../config/paths';
import {
  analyzeMemoryConsolidation,
  computeGoalPriorityScore,
  computeLocalLexicalVector,
  cosineSimilarity,
  nextCognitivePhase,
  searchMemoriesHybrid,
  transitionControllerStatus,
  upsertWorkingMemory,
} from './controller';
import type { EpisodicMemoryRecord, SemanticMemoryRecord, WorkingMemoryItem } from '../types/cortex';

test('validateLoopbackHttpUrl allows local loopback HTTP only', () => {
  assert.equal(validateLoopbackHttpUrl('http://127.0.0.1:11434').valid, true);
  assert.equal(validateLoopbackHttpUrl('http://localhost:11434/api/tags').normalizedUrl, 'http://localhost:11434');
  assert.equal(validateLoopbackHttpUrl('https://api.openai.com/v1').valid, false);
  assert.equal(validateLoopbackHttpUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateLoopbackHttpUrl('http://192.168.1.50:11434').valid, false);
  assert.equal(validateLoopbackHttpUrl('http://user:pass@127.0.0.1:11434').valid, false);
});

test('validateLocalMinecraftHost permits loopback and private LAN only', () => {
  assert.equal(validateLocalMinecraftHost('127.0.0.1').valid, true);
  assert.equal(validateLocalMinecraftHost('localhost').valid, true);
  assert.equal(validateLocalMinecraftHost('192.168.1.20').valid, true);
  assert.equal(validateLocalMinecraftHost('10.0.0.5').valid, true);
  assert.equal(validateLocalMinecraftHost('play.example.com').valid, false);
  assert.equal(validateLocalMinecraftHost('8.8.8.8').valid, false);
});

test('resolveConfinedPath blocks directory traversal', () => {
  const base = path.resolve('/tmp/cortex-test-data');
  assert.equal(resolveConfinedPath(base, 'cortex.db'), path.join(base, 'cortex.db'));
  assert.throws(() => resolveConfinedPath(base, '../etc/passwd'));
});

test('cognitive phase wraps cleanly through all 8 stages', () => {
  assert.equal(nextCognitivePhase('OBSERVE'), 'INTERPRET');
  assert.equal(nextCognitivePhase('EVALUATE'), 'LEARN');
  assert.equal(nextCognitivePhase('LEARN'), 'OBSERVE');
});

test('emergency_stop locks controller until explicit reset', () => {
  assert.equal(transitionControllerStatus('running', 'emergency_stop'), 'emergency_stopped');
  assert.equal(transitionControllerStatus('emergency_stopped', 'start'), 'emergency_stopped');
  assert.equal(transitionControllerStatus('emergency_stopped', 'reset'), 'idle');
  assert.equal(transitionControllerStatus('running', 'pause'), 'paused');
  assert.equal(transitionControllerStatus('paused', 'resume'), 'running');
});

test('upsertWorkingMemory evicts lowest-relevance item past capacity', () => {
  const base: WorkingMemoryItem[] = [
    { id: 'a', label: 'A', content: 'low', category: 'observation', relevance: 0.2, addedAt: '2026-01-01T00:00:00Z' },
    { id: 'b', label: 'B', content: 'high', category: 'goal', relevance: 0.9, addedAt: '2026-01-01T00:01:00Z' },
  ];
  const incoming: WorkingMemoryItem = {
    id: 'c',
    label: 'C',
    content: 'mid',
    category: 'constraint',
    relevance: 0.6,
    addedAt: '2026-01-01T00:02:00Z',
  };
  const result = upsertWorkingMemory(base, incoming, 2);
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.items.map((i) => i.id), ['b', 'c']);
  assert.deepEqual(result.evicted.map((i) => i.id), ['a']);
});

test('computeGoalPriorityScore weights importance, urgency, and risk deterministically', () => {
  const urgent = computeGoalPriorityScore({
    importance: 1,
    urgency: 1,
    feasibility: 1,
    risk: 0,
    resourceReadiness: 1,
  });
  const riskyLow = computeGoalPriorityScore({
    importance: 0.2,
    urgency: 0.1,
    feasibility: 0.3,
    risk: 0.9,
    resourceReadiness: 0.2,
  });
  assert.equal(urgent, 100);
  assert.ok(riskyLow < 25);
});

test('local lexical vector similarity and hybrid search rank related memories highest', () => {
  const v1 = computeLocalLexicalVector('cross river build stone bridge cobblestone');
  const v2 = computeLocalLexicalVector('river crossing needs cobblestone bridge blocks');
  const v3 = computeLocalLexicalVector('smelting wheat bread oven furnace food');

  assert.ok(cosineSimilarity(v1, v2) > cosineSimilarity(v1, v3));

  const memories: SemanticMemoryRecord[] = [
    {
      id: '1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      concept: 'River crossing',
      fact: 'Bring cobblestone blocks before crossing a deep river',
      relationship: 'river requires bridge',
      epistemicStatus: 'verified',
      source: 'test',
      confidence: 0.9,
      importance: 0.8,
      tags: ['navigation'],
      embeddingSource: 'local_lexical',
      vector: v1,
    },
    {
      id: '2',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      concept: 'Bread recipe',
      fact: 'Three wheat make bread in a crafting table',
      relationship: 'wheat crafts bread',
      epistemicStatus: 'verified',
      source: 'test',
      confidence: 0.9,
      importance: 0.5,
      tags: ['food'],
      embeddingSource: 'local_lexical',
      vector: v3,
    },
  ];

  const hits = searchMemoriesHybrid(memories, 'cobblestone bridge river', (m) => `${m.concept} ${m.fact}`);
  assert.equal(hits[0]?.item.id, '1');
});

test('analyzeMemoryConsolidation detects duplicate vectors and low-confidence records', () => {
  const v = computeLocalLexicalVector('cave iron ore stone pickaxe');
  const ep: EpisodicMemoryRecord[] = [
    {
      id: 'e1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      situation: 'Cave iron ore',
      context: '',
      actions: [],
      outcome: 'Mined iron',
      success: true,
      lessons: '',
      location: '',
      confidence: 0.9,
      importance: 0.8,
      tags: [],
      embeddingSource: 'local_lexical',
      vector: v,
    },
    {
      id: 'e2',
      createdAt: '2026-01-01T00:05:00Z',
      updatedAt: '2026-01-01T00:05:00Z',
      situation: 'Cave iron ore duplicate',
      context: '',
      actions: [],
      outcome: 'Mined iron',
      success: true,
      lessons: '',
      location: '',
      confidence: 0.3,
      importance: 0.4,
      tags: [],
      embeddingSource: 'local_lexical',
      vector: v,
    },
  ];
  const report = analyzeMemoryConsolidation(ep, []);
  assert.equal(report.duplicatePairsDetected, 1);
  assert.equal(report.highImportanceRetained, 1);
  assert.equal(report.lowConfidenceFlagged, 1);
});
