export type ModelTier = 'free' | 'paid';

export type ThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';

export type ModelId =
  | 'gemini-helium'
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'gemini-4-carbon'
  | 'gemini-3.8-flash'
  | 'gemini-3.5-flash-lite';

export interface ModelSpec {
  id: ModelId;
  label: string;
  shortLabel: string;
  tier: ModelTier;
  roleHint: 'orchestrator' | 'executor' | 'both';
  thinkingLevels: readonly ThinkingLevel[];
  defaultThinkingLevel?: ThinkingLevel;
  description: string;
}

export const MODEL_CATALOG: Record<ModelId, ModelSpec> = {
  'gemini-helium': {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    shortLabel: 'Helium',
    tier: 'free',
    roleHint: 'both',
    thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
    defaultThinkingLevel: 'high',
    description: 'Free-tier high-intelligence planner and fast executor (Dec 2026).',
  },
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: 'Hydrogen',
    tier: 'free',
    roleHint: 'executor',
    thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
    defaultThinkingLevel: 'low',
    description: 'Free-tier fast everyday executor with 1M context window.',
  },
  'gemini-4-neon': {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    shortLabel: 'Neon',
    tier: 'paid',
    roleHint: 'orchestrator',
    thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
    defaultThinkingLevel: 'high',
    description: 'Paid-tier frontier Pro orchestrator; auto-falls back to Helium on free keys.',
  },
  'gemini-4-carbon': {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    shortLabel: 'Carbon',
    tier: 'paid',
    roleHint: 'orchestrator',
    thinkingLevels: ['low', 'medium', 'high'],
    defaultThinkingLevel: 'high',
    description: 'Paid-tier deep reasoning orchestrator for hardest prompts.',
  },
  'gemini-3.8-flash': {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    shortLabel: '3.8 Flash',
    tier: 'free',
    roleHint: 'executor',
    thinkingLevels: ['low', 'medium', 'high'],
    defaultThinkingLevel: 'low',
    description: 'Free-tier fast Flash model with balanced reasoning.',
  },
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    shortLabel: 'Flash-Lite',
    tier: 'free',
    roleHint: 'executor',
    thinkingLevels: [],
    description: 'Free-tier ultra-low-latency model for instant voice replies.',
  },
};

export const MODEL_LIST: readonly ModelSpec[] = Object.values(MODEL_CATALOG);

export interface PipelinePreset {
  id: 'free-orchestrator' | 'neon-orchestrator' | 'instant-voice';
  name: string;
  badge: string;
  description: string;
  orchestratorModel: ModelId;
  orchestratorThinking: ThinkingLevel;
  executorModel: ModelId;
  executorThinking: ThinkingLevel;
  tierNote: string;
}

export const PIPELINE_PRESETS: readonly PipelinePreset[] = [
  {
    id: 'free-orchestrator',
    name: 'Free Orchestrator ($0)',
    badge: 'Recommended',
    description: 'Helium plans at High thinking, then Hydrogen executes fast at Low thinking.',
    orchestratorModel: 'gemini-helium',
    orchestratorThinking: 'high',
    executorModel: 'gemini-4-hydrogen',
    executorThinking: 'low',
    tierNote: '100% Free Tier — no credit card required.',
  },
  {
    id: 'neon-orchestrator',
    name: 'Pro Neon Orchestrator',
    badge: 'Paid Key',
    description: 'Neon orchestrates complex prompts, then Hydrogen executes swiftly. Auto-falls back to Helium on free keys.',
    orchestratorModel: 'gemini-4-neon',
    orchestratorThinking: 'high',
    executorModel: 'gemini-4-hydrogen',
    executorThinking: 'low',
    tierNote: 'Requires AI Studio paid billing for Neon; safe fallback included.',
  },
  {
    id: 'instant-voice',
    name: 'Instant Voice ($0)',
    badge: 'Fastest',
    description: 'Helium plans briefly at Medium thinking, then Flash-Lite delivers ultra-fast spoken replies.',
    orchestratorModel: 'gemini-helium',
    orchestratorThinking: 'medium',
    executorModel: 'gemini-3.5-flash-lite',
    executorThinking: 'low',
    tierNote: '100% Free Tier — lowest latency for hands-free Siri.',
  },
];

export const FREE_ORCHESTRATOR_FALLBACK_MODEL: ModelId = 'gemini-helium';
export const FREE_ORCHESTRATOR_FALLBACK_THINKING: ThinkingLevel = 'high';

export function getModelSpec(modelId: ModelId): ModelSpec {
  return MODEL_CATALOG[modelId] ?? MODEL_CATALOG['gemini-helium'];
}

export function clampThinkingLevel(
  modelId: ModelId,
  requested: ThinkingLevel
): ThinkingLevel | undefined {
  const spec = getModelSpec(modelId);
  if (spec.thinkingLevels.length === 0) {
    return undefined;
  }
  if (spec.thinkingLevels.includes(requested)) {
    return requested;
  }
  return spec.defaultThinkingLevel ?? spec.thinkingLevels[0];
}

export function formatThinkingLabel(level?: ThinkingLevel): string {
  if (!level) return 'Default';
  if (level === 'xhigh') return 'X-High';
  return level.charAt(0).toUpperCase() + level.slice(1);
}

export function formatPipelineLabel(
  orchestratorModel: ModelId,
  orchestratorThinking: ThinkingLevel,
  executorModel: ModelId,
  executorThinking: ThinkingLevel,
  pipelineMode: PipelineMode
): string {
  const execSpec = getModelSpec(executorModel);
  const execLevel = clampThinkingLevel(executorModel, executorThinking);
  const execTag = execLevel
    ? `${execSpec.shortLabel} (${formatThinkingLabel(execLevel)})`
    : execSpec.shortLabel;

  if (pipelineMode === 'executor_only') {
    return `${execTag} Direct`;
  }

  const orchSpec = getModelSpec(orchestratorModel);
  const orchLevel = clampThinkingLevel(orchestratorModel, orchestratorThinking);
  const orchTag = orchLevel
    ? `${orchSpec.shortLabel} (${formatThinkingLabel(orchLevel)})`
    : orchSpec.shortLabel;

  return `${orchTag} → ${execTag}`;
}

export type PipelineMode = 'always' | 'smart' | 'executor_only';

export interface SiriGemSettings {
  apiKey: string;
  presetId: PipelinePreset['id'] | 'custom';
  orchestratorModel: ModelId;
  orchestratorThinking: ThinkingLevel;
  executorModel: ModelId;
  executorThinking: ThinkingLevel;
  pipelineMode: PipelineMode;
  autoFallbackToFree: boolean;
  voiceConciseMode: boolean;
  autoSpeakReplies: boolean;
  customSystemPrompt: string;
  pinHash: string | null;
}

export const DEFAULT_SETTINGS: SiriGemSettings = {
  apiKey: '',
  presetId: 'free-orchestrator',
  orchestratorModel: 'gemini-helium',
  orchestratorThinking: 'high',
  executorModel: 'gemini-4-hydrogen',
  executorThinking: 'low',
  pipelineMode: 'always',
  autoFallbackToFree: true,
  voiceConciseMode: true,
  autoSpeakReplies: false,
  customSystemPrompt: '',
  pinHash: null,
};
