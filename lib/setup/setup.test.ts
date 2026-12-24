import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { selectOptimalModelProfile } from './model-selector.ts';
import {
  buildDefaultCustomComponents,
  computeOverallProgress,
  computeReadinessVerdict,
  computeResourceLimits,
  createInitialStages,
  getStagesToExecute,
} from './state-machine.ts';
import type { DiagnosticCheckResult } from './types.ts';
import type { OllamaModelInfo } from '../types/cortex.ts';

const GB = 1024 * 1024 * 1024;

describe('selectOptimalModelProfile', () => {
  it('selects lightweight profile for low-RAM CPU-only systems', () => {
    const rec = selectOptimalModelProfile(
      {
        totalRamBytes: 8 * GB,
        availableRamBytes: 4 * GB,
        cpuCores: 4,
        gpu: {
          vendor: 'unknown',
          model: 'Integrated / Unknown',
          vramBytes: null,
          driverVersion: null,
          detectionSource: 'fallback',
        },
      },
      [],
      'auto',
    );

    assert.equal(rec.tier, 'lightweight');
    assert.equal(rec.reasoningModel, 'llama3.2:3b');
    assert.equal(rec.embeddingModel, 'nomic-embed-text');
    assert.equal(rec.computeMode, 'cpu');
    assert.equal(rec.reusingInstalledModel, false);
  });

  it('selects balanced profile for 16 GB mid-range PCs', () => {
    const rec = selectOptimalModelProfile(
      {
        totalRamBytes: 16 * GB,
        availableRamBytes: 10 * GB,
        cpuCores: 8,
        gpu: {
          vendor: 'nvidia',
          model: 'RTX 3060',
          vramBytes: 8 * GB,
          driverVersion: '555.0',
          detectionSource: 'nvidia-smi',
        },
      },
      [],
      'auto',
    );

    assert.equal(rec.tier, 'balanced');
    assert.equal(rec.reasoningModel, 'qwen2.5:7b');
    assert.equal(rec.computeMode, 'gpu');
    assert.equal(rec.reusingInstalledModel, false);
  });

  it('selects advanced profile for 32 GB+ RAM and 12 GB+ VRAM workstations', () => {
    const rec = selectOptimalModelProfile(
      {
        totalRamBytes: 64 * GB,
        availableRamBytes: 48 * GB,
        cpuCores: 16,
        gpu: {
          vendor: 'nvidia',
          model: 'RTX 4080',
          vramBytes: 16 * GB,
          driverVersion: '560.0',
          detectionSource: 'nvidia-smi',
        },
      },
      [],
      'auto',
    );

    assert.equal(rec.tier, 'advanced');
    assert.equal(rec.reasoningModel, 'qwen2.5:14b');
    assert.equal(rec.computeMode, 'gpu');
    assert.equal(rec.reusingInstalledModel, false);
  });

  it('reuses already-installed compatible local Ollama reasoning and embedding models', () => {
    const installed: OllamaModelInfo[] = [
      {
        name: 'mistral:7b-instruct-q4_K_M',
        sizeBytes: Math.round(4.4 * GB),
        modifiedAt: '2026-01-01T00:00:00Z',
        digest: 'abc',
        family: 'llama',
        parameterSize: '7.2B',
        quantizationLevel: 'Q4_K_M',
      },
      {
        name: 'nomic-embed-text:latest',
        sizeBytes: 274_000_000,
        modifiedAt: '2026-01-01T00:00:00Z',
        digest: 'def',
        family: 'nomic-bert',
        parameterSize: '137M',
        quantizationLevel: 'F16',
      },
    ];

    const rec = selectOptimalModelProfile(
      {
        totalRamBytes: 16 * GB,
        availableRamBytes: 12 * GB,
        cpuCores: 8,
        gpu: {
          vendor: 'unknown',
          model: 'CPU only',
          vramBytes: null,
          driverVersion: null,
          detectionSource: 'fallback',
        },
      },
      installed,
      'auto',
    );

    assert.equal(rec.reusingInstalledModel, true);
    assert.equal(rec.reasoningModel, 'mistral:7b-instruct-q4_K_M');
    assert.equal(rec.embeddingModel, 'nomic-embed-text:latest');
    assert.equal(rec.quantization, 'Q4_K_M');
  });

  it('honors explicit user profile override over auto-detected tier', () => {
    const rec = selectOptimalModelProfile(
      {
        totalRamBytes: 64 * GB,
        availableRamBytes: 50 * GB,
        cpuCores: 16,
        gpu: {
          vendor: 'nvidia',
          model: 'RTX 4090',
          vramBytes: 24 * GB,
          driverVersion: '560.0',
          detectionSource: 'nvidia-smi',
        },
      },
      [],
      'lightweight',
    );

    assert.equal(rec.tier, 'lightweight');
    assert.equal(rec.reasoningModel, 'llama3.2:3b');
  });
});

describe('setup state machine', () => {
  it('skips complete and skipped stages when resuming from checkpoint', () => {
    const stages = createInitialStages();
    stages[0].status = 'complete';
    stages[1].status = 'complete';
    stages[2].status = 'skipped';
    stages[3].status = 'failed';
    stages[4].status = 'cancelled';
    stages[5].status = 'waiting';

    const toRun = getStagesToExecute(stages, true);
    assert.ok(!toRun.includes('system_inspection'));
    assert.ok(!toRun.includes('runtime_detection'));
    assert.ok(!toRun.includes('database_init'));
    assert.ok(toRun.includes('ollama_setup'));
    assert.ok(toRun.includes('model_selection'));
    assert.ok(toRun.includes('minecraft_worker'));
    assert.equal(toRun.length, 6);

    const freshRun = getStagesToExecute(stages, false);
    assert.equal(freshRun.length, stages.length);
  });

  it('computes overall progress accurately across stage statuses', () => {
    const stages = createInitialStages();
    assert.equal(computeOverallProgress(stages), 0);

    stages[0].status = 'complete';
    stages[1].status = 'skipped';
    stages[2].status = 'warning';
    stages[3].status = 'in_progress';
    stages[3].progressPercent = 50;

    // (100 + 100 + 100 + 50) / 9 = 38.88 -> 39
    assert.equal(computeOverallProgress(stages), 39);
  });

  it('computes readiness verdicts honestly for core vs optional checks', () => {
    const base = (overrides: Partial<DiagnosticCheckResult>): DiagnosticCheckResult => ({
      id: 'chk',
      category: 'core',
      component: 'Test',
      testName: 'Check',
      status: 'passed',
      detail: 'ok',
      latencyMs: 1,
      checkedAt: new Date().toISOString(),
      autoRepairable: false,
      ...overrides,
    });

    assert.equal(computeReadinessVerdict([]), 'SETUP_INCOMPLETE');
    assert.equal(
      computeReadinessVerdict([
        base({ id: '1', category: 'core', status: 'passed' }),
        base({ id: '2', category: 'security', status: 'passed' }),
        base({ id: '3', category: 'integration', status: 'passed' }),
      ]),
      'FULLY_READY',
    );
    assert.equal(
      computeReadinessVerdict([
        base({ id: '1', category: 'core', status: 'passed' }),
        base({ id: '2', category: 'security', status: 'passed' }),
        base({ id: '3', category: 'integration', status: 'not_configured' }),
      ]),
      'READY_WITH_OPTIONAL_MISSING',
    );
    assert.equal(
      computeReadinessVerdict([
        base({ id: '1', category: 'core', status: 'failed' }),
        base({ id: '2', category: 'security', status: 'passed' }),
        base({ id: '3', category: 'integration', status: 'passed' }),
      ]),
      'SETUP_INCOMPLETE',
    );
    assert.equal(
      computeReadinessVerdict([
        base({ id: '1', category: 'core', status: 'warning' }),
        base({ id: '2', category: 'security', status: 'passed' }),
      ]),
      'SETUP_INCOMPLETE',
    );
  });

  it('computes conservative resource limits by total RAM', () => {
    const low = computeResourceLimits(4 * GB);
    assert.equal(low.recommendedWorkingMemoryCapacity, 8);
    assert.equal(low.maxContextLength, 2048);

    const mid = computeResourceLimits(12 * GB);
    assert.equal(mid.recommendedWorkingMemoryCapacity, 12);
    assert.equal(mid.maxContextLength, 4096);

    const high = computeResourceLimits(32 * GB);
    assert.equal(high.recommendedWorkingMemoryCapacity, 16);
    assert.equal(high.maxContextLength, 8192);
  });

  it('sets minimal vs full default component selections', () => {
    const minimal = buildDefaultCustomComponents('minimal');
    assert.equal(minimal.database, true);
    assert.equal(minimal.ollama, true);
    assert.equal(minimal.minecraftWorker, false);
    assert.equal(minimal.learningWorker, false);

    const full = buildDefaultCustomComponents('full');
    assert.equal(full.embeddings, true);
    assert.equal(full.minecraftWorker, true);
    assert.equal(full.learningWorker, true);
  });
});
