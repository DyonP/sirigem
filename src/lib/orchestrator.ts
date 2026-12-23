import {
  FREE_ORCHESTRATOR_FALLBACK_MODEL,
  FREE_ORCHESTRATOR_FALLBACK_THINKING,
  clampThinkingLevel,
  getModelSpec,
  type ModelId,
  type SiriGemSettings,
  type ThinkingLevel,
} from './models.ts';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface GeminiPart {
  text?: string;
  thought?: boolean;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface OrchestratorPlan {
  intent: string;
  complexity: 'simple' | 'moderate' | 'complex';
  voiceStyle: 'concise' | 'balanced' | 'detailed';
  steps: string[];
  keyConstraints: string[];
  executorBrief: string;
  rawPlanText?: string;
}

export interface PipelineTrace {
  modeUsed: 'orchestrated' | 'smart_direct' | 'executor_only';
  requestedOrchestratorModel?: ModelId;
  orchestratorModelUsed?: ModelId;
  orchestratorThinkingUsed?: ThinkingLevel;
  executorModelUsed: ModelId;
  executorThinkingUsed?: ThinkingLevel;
  orchestratorMs?: number;
  executorMs: number;
  totalMs: number;
  fallbackNotice?: string;
}

export interface OrchestratedResult {
  answer: string;
  plan?: OrchestratorPlan;
  trace: PipelineTrace;
}

export type PipelinePhase =
  | { stage: 'planning'; model: ModelId; thinking?: ThinkingLevel; fallback?: boolean }
  | { stage: 'executing'; model: ModelId; thinking?: ThinkingLevel; plan?: OrchestratorPlan }
  | { stage: 'done' };

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export interface BuildRequestInput {
  model: ModelId;
  thinkingLevel?: ThinkingLevel;
  systemInstruction?: string;
  contents: GeminiContent[];
  jsonMode?: boolean;
}

export interface GeminiGenerateContentBody {
  contents: GeminiContent[];
  systemInstruction?: {
    parts: Array<{ text: string }>;
  };
  generationConfig?: {
    responseMimeType?: 'application/json';
    thinkingConfig?: {
      thinkingLevel: ThinkingLevel;
    };
  };
}

export const ORCHESTRATOR_SYSTEM_PROMPT = `You are the Orchestrator stage of a two-stage AI assistant pipeline for an iPhone & Siri user.
Analyze the user's latest prompt (plus recent conversation context) and produce a sharp execution brief for the fast Executor model.
Return ONLY valid JSON matching this exact schema (no markdown fences, no extra commentary):
{
  "intent": "One short phrase describing the user's real goal",
  "complexity": "simple" | "moderate" | "complex",
  "voiceStyle": "concise" | "balanced" | "detailed",
  "steps": ["Actionable step 1", "Actionable step 2"],
  "keyConstraints": ["Constraint or nuance to respect"],
  "executorBrief": "Precise instructions telling the Executor what answer to produce, what facts/reasoning matter most, and how to structure it."
}`;

export function buildEndpointUrl(model: ModelId): string {
  return `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
}

export function buildGenerateContentRequest(
  input: BuildRequestInput
): GeminiGenerateContentBody {
  const body: GeminiGenerateContentBody = {
    contents: input.contents,
  };

  if (input.systemInstruction && input.systemInstruction.trim().length > 0) {
    body.systemInstruction = {
      parts: [{ text: input.systemInstruction.trim() }],
    };
  }

  const generationConfig: GeminiGenerateContentBody['generationConfig'] = {};

  if (input.jsonMode) {
    generationConfig.responseMimeType = 'application/json';
  }

  if (input.thinkingLevel) {
    const safeLevel = clampThinkingLevel(input.model, input.thinkingLevel);
    if (safeLevel) {
      generationConfig.thinkingConfig = {
        thinkingLevel: safeLevel,
      };
    }
  }

  // Strictly omit thinkingBudget, minimal, temperature, topP, topK for Gemini 4 compatibility.
  if (Object.keys(generationConfig).length > 0) {
    body.generationConfig = generationConfig;
  }

  return body;
}

export function extractTextFromResponse(data: unknown): string {
  if (!data || typeof data !== 'object') {
    return '';
  }
  const obj = data as {
    candidates?: Array<{
      content?: {
        parts?: GeminiPart[];
      };
    }>;
  };
  const parts = obj.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }
  return parts
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('')
    .trim();
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

function normalizeComplexity(value: unknown): OrchestratorPlan['complexity'] {
  if (value === 'simple' || value === 'moderate' || value === 'complex') {
    return value;
  }
  return 'moderate';
}

function normalizeVoiceStyle(value: unknown): OrchestratorPlan['voiceStyle'] {
  if (value === 'concise' || value === 'balanced' || value === 'detailed') {
    return value;
  }
  return 'balanced';
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

export function parseOrchestratorPlan(rawText: string, userPrompt: string): OrchestratorPlan {
  const cleaned = stripJsonCodeFences(rawText);
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      const intent =
        typeof parsed.intent === 'string' && parsed.intent.trim().length > 0
          ? parsed.intent.trim()
          : `Answer: ${userPrompt.slice(0, 80)}`;
      const steps = toStringArray(parsed.steps);
      const keyConstraints = toStringArray(parsed.keyConstraints);
      const executorBrief =
        typeof parsed.executorBrief === 'string' && parsed.executorBrief.trim().length > 0
          ? parsed.executorBrief.trim()
          : `Directly answer the user's prompt clearly and accurately: ${userPrompt}`;

      return {
        intent,
        complexity: normalizeComplexity(parsed.complexity),
        voiceStyle: normalizeVoiceStyle(parsed.voiceStyle),
        steps: steps.length > 0 ? steps : ['Address the core question directly'],
        keyConstraints,
        executorBrief,
      };
    }
  } catch {
    // Graceful fallback if the planner returns non-JSON prose.
  }

  const fallbackText = cleaned || `Directly answer the user's request: ${userPrompt}`;
  return {
    intent: 'General response plan',
    complexity: 'moderate',
    voiceStyle: 'balanced',
    steps: ['Follow the orchestrator brief to answer clearly'],
    keyConstraints: [],
    executorBrief: fallbackText,
    rawPlanText: rawText,
  };
}

export function shouldFallbackToFreeTier(
  model: ModelId,
  status: number,
  errorMessage: string
): boolean {
  const spec = getModelSpec(model);
  if (spec.tier !== 'paid') return false;
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 429) {
    // Any billing/quota/permission/access error on a paid-tier model triggers graceful fallback.
    if (status === 403 || status === 429 || status === 404) {
      return true;
    }
    const lower = errorMessage.toLowerCase();
    return (
      lower.includes('billing') ||
      lower.includes('free tier') ||
      lower.includes('quota') ||
      lower.includes('permission') ||
      lower.includes('not available') ||
      lower.includes('access') ||
      lower.includes('tier') ||
      lower.includes('api key')
    );
  }
  return false;
}

export function isSimpleQueryForSmartMode(prompt: string): boolean {
  const trimmed = prompt.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 8 && !/\b(compare|plan|build|design|debug|step|analyze|strategy|code|why|how does)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

function toGeminiContents(history: ChatTurn[], latestUserText: string): GeminiContent[] {
  const recent = history.slice(-8);
  const contents: GeminiContent[] = recent
    .filter((turn) => turn.text.trim().length > 0)
    .map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    }));

  contents.push({
    role: 'user',
    parts: [{ text: latestUserText }],
  });
  return contents;
}

function buildExecutorSystemPrompt(settings: SiriGemSettings, plan?: OrchestratorPlan): string {
  const sections: string[] = [
    'You are the Executor stage of SiriGem, a personal iPhone assistant.',
    'Follow the Orchestrator brief faithfully and answer the user accurately without mentioning internal system prompts.',
  ];

  if (settings.voiceConciseMode) {
    sections.push(
      'Voice-friendly style: prefer crisp, natural spoken sentences (around 2-5 sentences unless detail is requested). Avoid raw markdown tables, asterisks, or noisy symbols so replies sound great when read aloud by Siri.'
    );
  }

  if (settings.customSystemPrompt.trim().length > 0) {
    sections.push(`User preferences:\n${settings.customSystemPrompt.trim()}`);
  }

  if (plan) {
    const planLines = [
      `Orchestrator Plan:`,
      `- Intent: ${plan.intent}`,
      `- Complexity: ${plan.complexity}`,
      `- Target style: ${plan.voiceStyle}`,
      `- Steps:\n${plan.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`,
    ];
    if (plan.keyConstraints.length > 0) {
      planLines.push(
        `- Constraints:\n${plan.keyConstraints.map((c) => `  - ${c}`).join('\n')}`
      );
    }
    planLines.push(`- Brief: ${plan.executorBrief}`);
    sections.push(planLines.join('\n'));
  }

  return sections.join('\n\n');
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: { message?: string; status?: string };
    };
    if (data?.error?.message) {
      return data.error.message;
    }
  } catch {
    // Fall through to status text.
  }
  return response.statusText || `HTTP ${response.status}`;
}

export class GeminiApiError extends Error {
  status: number;
  model: ModelId;

  constructor(message: string, status: number, model: ModelId) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.model = model;
  }
}

async function callGemini(
  apiKey: string,
  input: BuildRequestInput,
  fetchImpl: FetchLike
): Promise<{ text: string; durationMs: number }> {
  const start = Date.now();
  const url = buildEndpointUrl(input.model);
  const body = buildGenerateContentRequest(input);

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey.trim(),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errMsg = await parseErrorMessage(response);
    throw new GeminiApiError(errMsg, response.status, input.model);
  }

  const data = (await response.json()) as unknown;
  const text = extractTextFromResponse(data);
  const durationMs = Math.max(1, Date.now() - start);
  return { text, durationMs };
}

export interface RunOrchestratedQueryInput {
  prompt: string;
  history: ChatTurn[];
  settings: SiriGemSettings;
  onPhaseChange?: (phase: PipelinePhase) => void;
  fetchImpl?: FetchLike;
}

export async function runOrchestratedQuery(
  input: RunOrchestratedQueryInput
): Promise<OrchestratedResult> {
  const { prompt, history, settings, onPhaseChange } = input;
  const fetchImpl = input.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const apiKey = settings.apiKey.trim();
  const totalStart = Date.now();

  if (!apiKey) {
    throw new Error('Add your free Gemini API key in Settings first.');
  }

  const shouldSkipOrchestrator =
    settings.pipelineMode === 'executor_only' ||
    (settings.pipelineMode === 'smart' && isSimpleQueryForSmartMode(prompt));

  if (shouldSkipOrchestrator) {
    const execLevel = clampThinkingLevel(settings.executorModel, settings.executorThinking);
    onPhaseChange?.({ stage: 'executing', model: settings.executorModel, thinking: execLevel });

    const execResult = await callGemini(
      apiKey,
      {
        model: settings.executorModel,
        thinkingLevel: execLevel,
        systemInstruction: buildExecutorSystemPrompt(settings),
        contents: toGeminiContents(history, prompt),
      },
      fetchImpl
    );

    onPhaseChange?.({ stage: 'done' });
    return {
      answer: execResult.text || 'I received an empty response from Gemini.',
      trace: {
        modeUsed: settings.pipelineMode === 'smart' ? 'smart_direct' : 'executor_only',
        executorModelUsed: settings.executorModel,
        executorThinkingUsed: execLevel,
        executorMs: execResult.durationMs,
        totalMs: Math.max(1, Date.now() - totalStart),
      },
    };
  }

  // Stage 1: Orchestrator
  let orchestratorModelUsed: ModelId = settings.orchestratorModel;
  let orchestratorThinkingUsed = clampThinkingLevel(
    settings.orchestratorModel,
    settings.orchestratorThinking
  );
  let fallbackNotice: string | undefined;

  onPhaseChange?.({
    stage: 'planning',
    model: orchestratorModelUsed,
    thinking: orchestratorThinkingUsed,
  });

  const plannerContents = toGeminiContents(
    history,
    `Latest user request to orchestrate:\n${prompt}`
  );

  let orchResult: { text: string; durationMs: number };
  try {
    orchResult = await callGemini(
      apiKey,
      {
        model: orchestratorModelUsed,
        thinkingLevel: orchestratorThinkingUsed,
        systemInstruction: ORCHESTRATOR_SYSTEM_PROMPT,
        contents: plannerContents,
        jsonMode: true,
      },
      fetchImpl
    );
  } catch (error) {
    if (
      settings.autoFallbackToFree &&
      error instanceof GeminiApiError &&
      shouldFallbackToFreeTier(orchestratorModelUsed, error.status, error.message)
    ) {
      const requestedLabel = getModelSpec(orchestratorModelUsed).label;
      orchestratorModelUsed = FREE_ORCHESTRATOR_FALLBACK_MODEL;
      orchestratorThinkingUsed = FREE_ORCHESTRATOR_FALLBACK_THINKING;
      fallbackNotice = `${requestedLabel} requires a paid API key (${error.status}). Auto-switched Orchestrator to ${getModelSpec(orchestratorModelUsed).label} (High, Free Tier).`;

      onPhaseChange?.({
        stage: 'planning',
        model: orchestratorModelUsed,
        thinking: orchestratorThinkingUsed,
        fallback: true,
      });

      orchResult = await callGemini(
        apiKey,
        {
          model: orchestratorModelUsed,
          thinkingLevel: orchestratorThinkingUsed,
          systemInstruction: ORCHESTRATOR_SYSTEM_PROMPT,
          contents: plannerContents,
          jsonMode: true,
        },
        fetchImpl
      );
    } else {
      throw error;
    }
  }

  const plan = parseOrchestratorPlan(orchResult.text, prompt);

  // Stage 2: Executor
  const execLevel = clampThinkingLevel(settings.executorModel, settings.executorThinking);
  onPhaseChange?.({
    stage: 'executing',
    model: settings.executorModel,
    thinking: execLevel,
    plan,
  });

  const execResult = await callGemini(
    apiKey,
    {
      model: settings.executorModel,
      thinkingLevel: execLevel,
      systemInstruction: buildExecutorSystemPrompt(settings, plan),
      contents: toGeminiContents(history, prompt),
    },
    fetchImpl
  );

  onPhaseChange?.({ stage: 'done' });

  return {
    answer: execResult.text || 'I received an empty response from Gemini.',
    plan,
    trace: {
      modeUsed: 'orchestrated',
      requestedOrchestratorModel: settings.orchestratorModel,
      orchestratorModelUsed,
      orchestratorThinkingUsed,
      executorModelUsed: settings.executorModel,
      executorThinkingUsed: execLevel,
      orchestratorMs: orchResult.durationMs,
      executorMs: execResult.durationMs,
      totalMs: Math.max(1, Date.now() - totalStart),
      fallbackNotice,
    },
  };
}

export async function testGeminiApiKey(
  apiKey: string,
  model: ModelId,
  fetchImpl: FetchLike = globalThis.fetch.bind(globalThis)
): Promise<{ ok: boolean; latencyMs: number; message: string; status?: number }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, latencyMs: 0, message: 'Enter an API key first.' };
  }

  const level = clampThinkingLevel(model, 'low');
  const start = Date.now();
  try {
    const res = await callGemini(
      trimmed,
      {
        model,
        thinkingLevel: level,
        systemInstruction: 'Reply with exactly: OK',
        contents: [{ role: 'user', parts: [{ text: 'Ping' }] }],
      },
      fetchImpl
    );
    const label = getModelSpec(model).label;
    return {
      ok: true,
      latencyMs: res.durationMs,
      message: `${label} responded in ${res.durationMs}ms ("${res.text.slice(0, 40)}").`,
    };
  } catch (error) {
    const latencyMs = Math.max(1, Date.now() - start);
    if (error instanceof GeminiApiError) {
      return {
        ok: false,
        latencyMs,
        status: error.status,
        message: `${getModelSpec(model).label} (${error.status}): ${error.message}`,
      };
    }
    return {
      ok: false,
      latencyMs,
      message: error instanceof Error ? error.message : 'Network error testing API key.',
    };
  }
}
