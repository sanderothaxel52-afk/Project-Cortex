import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFileSizeBytes,
  getClientReleaseInfo,
  parseSha256Text,
  validateExternalHttpsMetadataUrl,
  validateInstallerReleaseUrl,
  validatePortableZipUrl,
  validateProxyAssetPath,
  validateRemoteReleaseMetadata,
  verifySha256Match,
} from '../release/manifest.ts';
import {
  canEnterRunningState,
  computeBackoffMs,
  createDefaultTrainingConfig,
  createDefaultWindowsStartupSettings,
  decideServiceStartAction,
  resolveStartupOrder,
} from './service-graph.ts';
import type { ManagedServiceState } from './types.ts';

function svc(
  id: ManagedServiceState['id'],
  healthy: boolean,
  requiredForCore: boolean,
): ManagedServiceState {
  return {
    id,
    name: id,
    endpoint: 'http://127.0.0.1:0',
    requiredForCore,
    ownership: 'cortex_managed',
    status: healthy ? 'ready' : 'offline',
    healthy,
    reusedExisting: false,
    pid: null,
    latencyMs: null,
    retryCount: 0,
    maxRetries: 2,
    startupTimeoutMs: 5000,
    shutdownTimeoutMs: 5000,
    detail: '',
    lastCheckedAt: new Date().toISOString(),
  };
}

describe('release manifest verification', () => {
  it('rejects empty, placeholder, HTTP, and non-exe download URLs', () => {
    assert.equal(validateInstallerReleaseUrl(''), null);
    assert.equal(
      validateInstallerReleaseUrl(
        'https://github.com/OWNER/REPOSITORY/releases/latest/download/Project-Cortex-Setup-x64.exe',
      ),
      null,
    );
    assert.equal(
      validateInstallerReleaseUrl('http://example.com/Project-Cortex-Setup-x64.exe'),
      null,
    );
    assert.equal(
      validateInstallerReleaseUrl('https://github.com/acme/cortex/releases/download/v0.5.0/app.zip'),
      null,
    );
    assert.equal(
      validateInstallerReleaseUrl(
        'https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Setup-x64.exe',
      ),
      'https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Setup-x64.exe',
    );
  });

  it('validates Portable ZIP release URLs and remote release-metadata.json schema', () => {
    assert.equal(validatePortableZipUrl('https://example.com/p.zip'), null);
    assert.equal(
      validatePortableZipUrl('https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Setup-x64.exe'),
      null,
    );
    assert.equal(
      validatePortableZipUrl('https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Portable-x64.zip'),
      'https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Portable-x64.zip',
    );
    assert.equal(validateRemoteReleaseMetadata({ version: '0.5.0' }), null);
    const parsed = validateRemoteReleaseMetadata({
      version: '0.5.0',
      installerUrl: 'https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Setup-x64.exe',
      sha256: 'a'.repeat(64),
      sizeBytes: 52_428_800,
      portableUrl: 'https://github.com/acme/cortex/releases/download/v0.5.0/Project-Cortex-Portable-x64.zip',
      signed: false,
    });
    assert.ok(parsed);
    assert.equal(parsed?.version, '0.5.0');
    assert.equal(parsed?.signed, false);
    assert.equal(formatFileSizeBytes(parsed?.sizeBytes ?? null), '50.0 MB');
  });

  it('reports unpublished honestly when no release URL is configured', () => {
    const info = getClientReleaseInfo();
    assert.equal(info.appVersion, '0.5.0');
    assert.equal(info.installerFilename, 'Project-Cortex-Setup-x64.exe');
    assert.equal(info.portableFilename, 'Project-Cortex-Portable-x64.zip');
    if (!process.env.NEXT_PUBLIC_CORTEX_RELEASE_URL) {
      assert.equal(info.published, false);
      assert.equal(info.installerUrl, null);
      assert.equal(info.portableUrl, null);
      assert.ok(info.unavailableReason && info.unavailableReason.length > 0);
    }
  });

  it('verifies SHA-256 checksums strictly', () => {
    const a = 'a'.repeat(64);
    const b = 'A'.repeat(64);
    const c = 'b'.repeat(64);
    assert.equal(verifySha256Match(a, b), true);
    assert.equal(verifySha256Match(a, c), false);
    assert.equal(verifySha256Match('not-a-hash', a), false);
    assert.equal(parseSha256Text(`${b}  Project-Cortex-Setup-x64.exe`), a);
    assert.equal(parseSha256Text('no hash present'), null);
  });

  it('allowlists private release proxy paths and blocks internal metadata SSRF hosts', () => {
    assert.equal(validateProxyAssetPath('/api/release/download/installer'), '/api/release/download/installer');
    assert.equal(validateProxyAssetPath('/api/release/download/portable'), '/api/release/download/portable');
    assert.equal(validateProxyAssetPath('/api/release/download/../../etc/passwd'), null);
    assert.equal(validateProxyAssetPath('https://evil.example/a.exe'), null);
    assert.equal(validateExternalHttpsMetadataUrl('https://127.0.0.1/meta.json'), null);
    assert.equal(validateExternalHttpsMetadataUrl('https://169.254.169.254/latest/meta-data'), null);
    assert.equal(validateExternalHttpsMetadataUrl('http://github.com/org/repo/releases/latest/download/release-metadata.json'), null);
    assert.equal(
      validateExternalHttpsMetadataUrl('https://github.com/sanderothaxel52-afk/Project-Cortex/releases/latest/download/release-metadata.json'),
      'https://github.com/sanderothaxel52-afk/Project-Cortex/releases/latest/download/release-metadata.json',
    );
  });
});

describe('service dependency graph & recovery', () => {
  it('resolves startup order respecting dependencies', () => {
    const order = resolveStartupOrder();
    assert.ok(order.indexOf('sqlite') < order.indexOf('ollama'));
    assert.ok(order.indexOf('ollama') < order.indexOf('cognitive_engine'));
    assert.ok(order.indexOf('cognitive_engine') < order.indexOf('minecraft_worker'));
    assert.ok(order.indexOf('cognitive_engine') < order.indexOf('learning_worker'));
  });

  it('prevents duplicate processes by reusing healthy existing services', () => {
    assert.equal(decideServiceStartAction(true, false), 'reuse_existing');
    assert.equal(decideServiceStartAction(true, true), 'reuse_existing');
    assert.equal(decideServiceStartAction(false, true), 'restart_existing');
    assert.equal(decideServiceStartAction(false, false), 'spawn_new');
  });

  it('caps crash-recovery retries with exponential backoff', () => {
    assert.equal(computeBackoffMs(0, 3), 1000);
    assert.equal(computeBackoffMs(1, 3), 2000);
    assert.equal(computeBackoffMs(2, 3), 4000);
    assert.equal(computeBackoffMs(3, 3), null);
    assert.equal(computeBackoffMs(-1, 3), null);
  });

  it('blocks RUNNING state when any core service is unhealthy, allows missing optional workers', () => {
    const readyCore = [
      svc('sqlite', true, true),
      svc('ollama', true, true),
      svc('cognitive_engine', true, true),
      svc('minecraft_worker', false, false),
      svc('learning_worker', false, false),
    ];
    assert.deepEqual(canEnterRunningState(readyCore), {
      allowed: true,
      blockingServices: [],
    });

    const missingOllama = [
      svc('sqlite', true, true),
      svc('ollama', false, true),
      svc('cognitive_engine', false, true),
      svc('minecraft_worker', false, false),
      svc('learning_worker', false, false),
    ];
    const gate = canEnterRunningState(missingOllama);
    assert.equal(gate.allowed, false);
    assert.ok(gate.blockingServices.includes('ollama'));
    assert.ok(gate.blockingServices.includes('cognitive_engine'));
    assert.ok(!gate.blockingServices.includes('minecraft_worker'));
  });

  it('keeps fine-tuning and Windows auto-start disabled by default', () => {
    const cfg = createDefaultTrainingConfig();
    assert.equal(cfg.llmFineTuningAuthorized, false);
    assert.equal(cfg.minecraftAuthorizedToConnect, false);
    assert.equal(cfg.allowExternalOllamaStopOnExit, false);

    const win = createDefaultWindowsStartupSettings();
    assert.equal(win.startAppOnLogin, false);
    assert.equal(win.startServicesOnLogin, false);
    assert.equal(win.resumePreviousSession, false);
    assert.equal(win.autoCheckUpdates, false);
  });
});
