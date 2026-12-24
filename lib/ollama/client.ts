import { validateLoopbackHttpUrl } from '@/lib/config/defaults';
import type { CortexSettings, OllamaModelInfo, OllamaStatus } from '@/lib/types/cortex';

interface RawOllamaTagResponse {
  models?: Array<{
    name?: string;
    model?: string;
    size?: number;
    modified_at?: string;
    details?: {
      family?: string;
      parameter_size?: string;
      quantization_level?: string;
    };
  }>;
}

export async function probeOllama(baseUrl: string, timeoutMs = 2500): Promise<OllamaStatus> {
  const checkedAt = new Date().toISOString();
  const validation = validateLoopbackHttpUrl(baseUrl);
  if (!validation.valid) {
    return {
      reachable: false,
      baseUrl,
      installedHint: 'Only http://127.0.0.1:11434 or localhost endpoints are allowed.',
      models: [],
      lastCheckedAt: checkedAt,
      error: validation.error,
      latencyMs: null,
    };
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${validation.normalizedUrl}/api/tags`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      return {
        reachable: false,
        baseUrl: validation.normalizedUrl,
        installedHint: 'Ollama responded with an unexpected HTTP status. Confirm the local server is healthy.',
        models: [],
        lastCheckedAt: checkedAt,
        error: `Ollama HTTP ${res.status} at ${validation.normalizedUrl}/api/tags`,
        latencyMs,
      };
    }

    const data = (await res.json()) as RawOllamaTagResponse;
    const models: OllamaModelInfo[] = (data.models ?? []).map((m) => ({
      name: String(m.name ?? m.model ?? 'unknown'),
      sizeBytes: typeof m.size === 'number' ? m.size : 0,
      modifiedAt: String(m.modified_at ?? ''),
      family: m.details?.family ?? null,
      parameterSize: m.details?.parameter_size ?? null,
      quantizationLevel: m.details?.quantization_level ?? null,
    }));

    return {
      reachable: true,
      baseUrl: validation.normalizedUrl,
      installedHint:
        models.length === 0
          ? 'Ollama is running locally, but no models are installed yet. Run "ollama pull qwen2.5:7b" or another local model.'
          : `${models.length} local model${models.length === 1 ? '' : 's'} discovered on loopback.`,
      models,
      lastCheckedAt: checkedAt,
      error: null,
      latencyMs,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Connection timed out after ${timeoutMs}ms waiting for ${validation.normalizedUrl}.`
          : `Ollama is not reachable at ${validation.normalizedUrl}. Start Ollama locally to enable inference.`
        : 'Ollama connection failed.';

    return {
      reachable: false,
      baseUrl: validation.normalizedUrl,
      installedHint:
        'Install Ollama on Windows 11, run "ollama serve" (binds to 127.0.0.1:11434), and pull a quantized model (for example llama3.2:3b or qwen2.5:7b).',
      models: [],
      lastCheckedAt: checkedAt,
      error: message,
      latencyMs: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface LocalGenerateResult {
  ok: boolean;
  reply: string | null;
  model: string;
  latencyMs: number | null;
  error: string | null;
}

export async function generateWithOllama(
  settings: CortexSettings,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options?: { modelOverride?: string; jsonFormat?: boolean },
): Promise<LocalGenerateResult> {
  const model = (options?.modelOverride || settings.activeReasoningModel || '').trim();
  if (!model) {
    return {
      ok: false,
      reply: null,
      model: '',
      latencyMs: null,
      error: 'No active local model selected. Choose an installed Ollama model in Models.',
    };
  }

  const validation = validateLoopbackHttpUrl(settings.ollamaBaseUrl);
  if (!validation.valid) {
    return {
      ok: false,
      reply: null,
      model,
      latencyMs: null,
      error: validation.error || 'Invalid Ollama endpoint.',
    };
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(3000, settings.requestTimeoutMs));

  try {
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      options: {
        num_ctx: settings.contextLength,
        temperature: settings.temperature,
        num_predict: settings.maxOutputTokens,
        ...(settings.computePreference === 'cpu' ? { num_gpu: 0 } : {}),
      },
    };
    if (options?.jsonFormat) {
      body.format = 'json';
    }
    if (settings.loadBehavior === 'unload_after_idle') {
      body.keep_alive = '5m';
    } else if (settings.loadBehavior === 'keep_loaded') {
      body.keep_alive = -1;
    } else {
      body.keep_alive = '0s';
    }

    const res = await fetch(`${validation.normalizedUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        reply: null,
        model,
        latencyMs,
        error: `Ollama returned HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
      };
    }

    const data = (await res.json()) as { message?: { content?: string }; response?: string };
    const content = data.message?.content ?? data.response ?? '';
    return {
      ok: true,
      reply: content.trim(),
      model,
      latencyMs,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      reply: null,
      model,
      latencyMs: Date.now() - start,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? `Local inference timed out after ${settings.requestTimeoutMs}ms.`
          : `Could not reach Ollama at ${validation.normalizedUrl}. No cloud fallback was attempted.`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateEmbeddingWithOllama(
  settings: CortexSettings,
  input: string,
): Promise<{ ok: boolean; vector: number[] | null; error: string | null }> {
  const model = settings.activeEmbeddingModel.trim();
  if (!model) {
    return { ok: false, vector: null, error: 'No local embedding model configured.' };
  }
  const validation = validateLoopbackHttpUrl(settings.ollamaBaseUrl);
  if (!validation.valid) {
    return { ok: false, vector: null, error: validation.error };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${validation.normalizedUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, input }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, vector: null, error: `Ollama embed HTTP ${res.status}` };
    }
    const data = (await res.json()) as { embeddings?: number[][] };
    const vector = data.embeddings?.[0];
    if (!Array.isArray(vector) || vector.length === 0) {
      return { ok: false, vector: null, error: 'Ollama returned an empty embedding vector.' };
    }
    return { ok: true, vector, error: null };
  } catch {
    return { ok: false, vector: null, error: 'Local embedding request failed.' };
  } finally {
    clearTimeout(timer);
  }
}
