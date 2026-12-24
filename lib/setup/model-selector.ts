import type {
  GpuInfo,
  HardwareReport,
  ModelProfileTier,
  ModelRecommendation,
  OfficialDownloadSource,
} from '@/lib/setup/types';
import type { OllamaModelInfo } from '@/lib/types/cortex';

export const OFFICIAL_DOWNLOAD_SOURCES: OfficialDownloadSource[] = [
  {
    id: 'ollama',
    name: 'Ollama for Windows',
    versionSpec: 'Latest stable (127.0.0.1:11434)',
    url: 'https://ollama.com/download/windows',
    license: 'MIT',
    purpose: 'Local LLM and embedding inference runtime.',
    required: true,
  },
  {
    id: 'node',
    name: 'Node.js LTS',
    versionSpec: '>= 20.x LTS (22.x recommended)',
    url: 'https://nodejs.org/en/download',
    license: 'MIT',
    purpose: 'Runs local Mineflayer Minecraft worker and backend tooling.',
    required: true,
  },
  {
    id: 'python',
    name: 'Python 3',
    versionSpec: '3.11 or 3.12 (64-bit)',
    url: 'https://www.python.org/downloads/windows/',
    license: 'PSF',
    purpose: 'Isolated virtual environment for optional PyTorch/Gymnasium RL worker.',
    required: false,
  },
  {
    id: 'mineflayer',
    name: 'Mineflayer + Pathfinder',
    versionSpec: 'mineflayer@4.23.0, mineflayer-pathfinder@2.4.5',
    url: 'https://github.com/PrismarineJS/mineflayer',
    license: 'MIT',
    purpose: 'Local Minecraft Java Edition bot perception and navigation.',
    required: false,
  },
  {
    id: 'pytorch',
    name: 'PyTorch + Gymnasium + NumPy',
    versionSpec: 'torch>=2.3, gymnasium>=0.29, numpy>=1.26',
    url: 'https://pytorch.org/get-started/locally/',
    license: 'BSD-3-Clause',
    purpose: 'Optional local reinforcement learning worker.',
    required: false,
  },
  {
    id: 'llama32',
    name: 'Ollama Model: llama3.2:3b',
    versionSpec: '3B quantized (~2.0 GB)',
    url: 'https://ollama.com/library/llama3.2',
    license: 'Llama 3.2 Community',
    purpose: 'Lightweight reasoning model for lower-RAM or CPU-only systems.',
    required: false,
  },
  {
    id: 'qwen25_7b',
    name: 'Ollama Model: qwen2.5:7b',
    versionSpec: '7B Q4_K_M (~4.7 GB)',
    url: 'https://ollama.com/library/qwen2.5',
    license: 'Apache 2.0',
    purpose: 'Balanced default reasoning model for modern PCs.',
    required: false,
  },
  {
    id: 'qwen25_14b',
    name: 'Ollama Model: qwen2.5:14b',
    versionSpec: '14B Q4_K_M (~9.0 GB)',
    url: 'https://ollama.com/library/qwen2.5',
    license: 'Apache 2.0',
    purpose: 'Advanced reasoning model for high-RAM / high-VRAM workstations.',
    required: false,
  },
  {
    id: 'nomic_embed',
    name: 'Ollama Embedding: nomic-embed-text',
    versionSpec: '137M (~274 MB)',
    url: 'https://ollama.com/library/nomic-embed-text',
    license: 'Apache 2.0',
    purpose: 'Local neural embeddings for semantic memory search.',
    required: false,
  },
];

const GB = 1024 * 1024 * 1024;

interface ProfileSpec {
  tier: Exclude<ModelProfileTier, 'auto'>;
  reasoningModel: string;
  embeddingModel: string;
  parameterSize: string;
  quantization: string;
  estimatedRamBytes: number;
  recommendedContextLength: number;
  officialOllamaLibraryUrl: string;
}

const PROFILE_SPECS: Record<Exclude<ModelProfileTier, 'auto'>, ProfileSpec> = {
  lightweight: {
    tier: 'lightweight',
    reasoningModel: 'llama3.2:3b',
    embeddingModel: 'nomic-embed-text',
    parameterSize: '3B',
    quantization: 'Q4_K_M',
    estimatedRamBytes: Math.round(2.8 * GB),
    recommendedContextLength: 4096,
    officialOllamaLibraryUrl: 'https://ollama.com/library/llama3.2',
  },
  balanced: {
    tier: 'balanced',
    reasoningModel: 'qwen2.5:7b',
    embeddingModel: 'nomic-embed-text',
    parameterSize: '7B',
    quantization: 'Q4_K_M',
    estimatedRamBytes: Math.round(5.6 * GB),
    recommendedContextLength: 8192,
    officialOllamaLibraryUrl: 'https://ollama.com/library/qwen2.5',
  },
  advanced: {
    tier: 'advanced',
    reasoningModel: 'qwen2.5:14b',
    embeddingModel: 'nomic-embed-text',
    parameterSize: '14B',
    quantization: 'Q4_K_M',
    estimatedRamBytes: Math.round(10.5 * GB),
    recommendedContextLength: 16384,
    officialOllamaLibraryUrl: 'https://ollama.com/library/qwen2.5',
  },
};

function isEmbeddingModelName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('embed') || lower.includes('bge') || lower.includes('minilm');
}

function chooseTierForHardware(totalRamBytes: number, gpu: GpuInfo): Exclude<ModelProfileTier, 'auto'> {
  const vramGb = gpu.vramBytes ? gpu.vramBytes / GB : 0;
  const ramGb = totalRamBytes / GB;

  if (vramGb >= 12 || (ramGb >= 32 && gpu.vendor !== 'unknown')) {
    return 'advanced';
  }
  if (vramGb >= 6 || ramGb >= 16) {
    return 'balanced';
  }
  return 'lightweight';
}

export function selectOptimalModelProfile(
  hardware: Pick<HardwareReport, 'totalRamBytes' | 'availableRamBytes' | 'cpuCores' | 'gpu'>,
  installedModels: OllamaModelInfo[],
  preference: ModelProfileTier = 'auto',
): ModelRecommendation {
  const chosenTier =
    preference === 'auto'
      ? chooseTierForHardware(hardware.totalRamBytes, hardware.gpu)
      : preference;

  const spec = PROFILE_SPECS[chosenTier];
  const hasDedicatedGpu =
    hardware.gpu.vendor === 'nvidia' || hardware.gpu.vendor === 'amd';
  const vramGb = hardware.gpu.vramBytes ? hardware.gpu.vramBytes / GB : 0;
  const computeMode: 'gpu' | 'cpu' =
    hasDedicatedGpu && (vramGb === 0 || vramGb >= 3) ? 'gpu' : 'cpu';

  const installedReasoning = installedModels.filter((m) => !isEmbeddingModelName(m.name));
  const installedEmbeddings = installedModels.filter((m) => isEmbeddingModelName(m.name));

  // Prefer reusing exact target model or any already-installed compatible local reasoning model
  const exactMatch = installedReasoning.find(
    (m) => m.name.toLowerCase() === spec.reasoningModel.toLowerCase() ||
      m.name.toLowerCase().startsWith(spec.reasoningModel.split(':')[0].toLowerCase()),
  );
  const reusableReasoning = exactMatch ?? installedReasoning[0] ?? null;
  const reusableEmbed =
    installedEmbeddings.find((m) => m.name.toLowerCase().includes('nomic')) ??
    installedEmbeddings[0] ??
    null;

  const ramGb = (hardware.totalRamBytes / GB).toFixed(1);
  const gpuSummary =
    hardware.gpu.vramBytes && hardware.gpu.vramBytes > 0
      ? `${hardware.gpu.model} (${vramGb.toFixed(1)} GB VRAM)`
      : hardware.gpu.model;

  if (reusableReasoning) {
    return {
      tier: chosenTier,
      reasoningModel: reusableReasoning.name,
      embeddingModel: reusableEmbed ? reusableEmbed.name : spec.embeddingModel,
      parameterSize: reusableReasoning.parameterSize || spec.parameterSize,
      quantization: reusableReasoning.quantizationLevel || spec.quantization,
      estimatedRamBytes: Math.max(reusableReasoning.sizeBytes, Math.round(1.5 * GB)),
      recommendedContextLength: spec.recommendedContextLength,
      computeMode,
      reusingInstalledModel: true,
      rationale: `Detected compatible installed model "${reusableReasoning.name}" on localhost. Reusing it avoids duplicate downloads (${ramGb} GB RAM, ${gpuSummary}).`,
      officialOllamaLibraryUrl: spec.officialOllamaLibraryUrl,
    };
  }

  return {
    ...spec,
    computeMode,
    reusingInstalledModel: false,
    rationale: `Selected ${chosenTier} profile (${spec.reasoningModel}) for ${ramGb} GB total RAM, ${hardware.cpuCores} CPU cores, and ${gpuSummary} using ${computeMode.toUpperCase()} execution.`,
  };
}
