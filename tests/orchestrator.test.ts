import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGenerateContentRequest,
  extractTextFromResponse,
  parseOrchestratorPlan,
  runOrchestratedQuery,
} from '../src/lib/orchestrator.ts';
import { DEFAULT_SETTINGS, type SiriGemSettings } from '../src/lib/models.ts';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('buildGenerateContentRequest enforces Gemini 4 REST contract', () => {
  const req = buildGenerateContentRequest({
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'low',
    systemInstruction: 'Plan concisely.',
    contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
    jsonMode: true,
  });

  assert.equal(req.generationConfig?.responseMimeType, 'application/json');
  assert.deepEqual(req.generationConfig?.thinkingConfig, { thinkingLevel: 'low' });

  const serialized = JSON.stringify(req);
  assert.equal(serialized.includes('thinkingBudget'), false);
  assert.equal(serialized.includes('temperature'), false);
  assert.equal(serialized.includes('topP'), false);
  assert.equal(serialized.includes('topK'), false);

  // Flash-Lite omits thinkingConfig entirely.
  const liteReq = buildGenerateContentRequest({
    model: 'gemini-3.5-flash-lite',
    thinkingLevel: 'low',
    contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
  });
  assert.equal(liteReq.generationConfig, undefined);

  // Invalid thinking level (e.g. forged 'minimal') clamps cleanly to model default.
  const clampedReq = buildGenerateContentRequest({
    model: 'gemini-4-neon',
    thinkingLevel: 'minimal' as never,
    contents: [{ role: 'user', parts: [{ text: 'Plan' }] }],
  });
  assert.deepEqual(clampedReq.generationConfig?.thinkingConfig, { thinkingLevel: 'high' });
});

test('extractTextFromResponse strips thought parts', () => {
  const text = extractTextFromResponse({
    candidates: [
      {
        content: {
          parts: [
            { text: 'internal reasoning...', thought: true },
            { text: 'Hello ' },
            { text: 'world!' },
          ],
        },
      },
    ],
  });
  assert.equal(text, 'Hello world!');
});

test('parseOrchestratorPlan parses clean JSON, fenced JSON, and malformed prose', () => {
  const clean = parseOrchestratorPlan(
    JSON.stringify({
      intent: 'Workout plan',
      complexity: 'moderate',
      voiceStyle: 'concise',
      steps: ['Warmup', 'Circuit'],
      keyConstraints: ['No equipment'],
      executorBrief: 'Deliver a 30-min bodyweight routine.',
    }),
    'Plan a workout'
  );
  assert.equal(clean.intent, 'Workout plan');
  assert.equal(clean.complexity, 'moderate');
  assert.deepEqual(clean.steps, ['Warmup', 'Circuit']);

  const fenced = parseOrchestratorPlan(
    '```json\n{"intent":"Quick fact","complexity":"simple","voiceStyle":"concise","steps":["State answer"],"keyConstraints":[],"executorBrief":"Give a 2-sentence fact."}\n```',
    'Tell me a fact'
  );
  assert.equal(fenced.intent, 'Quick fact');
  assert.equal(fenced.complexity, 'simple');

  const fallback = parseOrchestratorPlan('Just give a helpful short reply.', 'Hi');
  assert.equal(fallback.executorBrief, 'Just give a helpful short reply.');
  assert.equal(fallback.steps.length, 1);
});

test('runOrchestratedQuery executes Stage 1 -> Stage 2 and passes brief', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; apiKey: string | null }> = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const headers = new Headers(init?.headers);
    calls.push({ url, body, apiKey: headers.get('x-goog-api-key') });

    if (calls.length === 1) {
      return mockJsonResponse({
        candidates: [
          {
            content: {
              parts: [
                { text: 'thinking about plan', thought: true },
                {
                  text: JSON.stringify({
                    intent: 'Explain photosynthesis',
                    complexity: 'simple',
                    voiceStyle: 'concise',
                    steps: ['Use sunlight analogy', 'Keep to 2 sentences'],
                    keyConstraints: ['No jargon'],
                    executorBrief: 'Explain using a kitchen analogy in two sentences.',
                  }),
                },
              ],
            },
          },
        ],
      });
    }

    return mockJsonResponse({
      candidates: [
        {
          content: {
            parts: [{ text: 'Plants act like tiny solar kitchens turning sunlight into sugar.' }],
          },
        },
      ],
    });
  };

  const settings: SiriGemSettings = {
    ...DEFAULT_SETTINGS,
    apiKey: 'test-key-123',
    orchestratorModel: 'gemini-helium',
    orchestratorThinking: 'high',
    executorModel: 'gemini-4-hydrogen',
    executorThinking: 'low',
    pipelineMode: 'always',
  };

  const phases: string[] = [];
  const result = await runOrchestratedQuery({
    prompt: 'Explain photosynthesis simply',
    history: [],
    settings,
    fetchImpl,
    onPhaseChange: (p) => phases.push(p.stage),
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.includes('/gemini-helium:generateContent'));
  assert.ok(calls[1].url.includes('/gemini-4-hydrogen:generateContent'));
  assert.equal(calls[0].apiKey, 'test-key-123');
  assert.equal(calls[1].apiKey, 'test-key-123');

  const stage2Sys = JSON.stringify(calls[1].body.systemInstruction);
  assert.ok(stage2Sys.includes('Explain using a kitchen analogy in two sentences.'));
  assert.equal(result.answer, 'Plants act like tiny solar kitchens turning sunlight into sugar.');
  assert.equal(result.trace.modeUsed, 'orchestrated');
  assert.equal(result.trace.fallbackNotice, undefined);
  assert.deepEqual(phases, ['planning', 'executing', 'done']);
});

test('runOrchestratedQuery auto-falls back from paid Neon to free Helium on 403/429', async () => {
  const calledModels: string[] = [];
  const fetchImpl = async (input: string | URL | Request) => {
    const url = String(input);
    calledModels.push(url);

    if (url.includes('gemini-4-neon')) {
      return mockJsonResponse(
        { error: { message: 'Model not available on the Free tier. Enable billing.' } },
        403
      );
    }
    if (url.includes('gemini-helium')) {
      return mockJsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    intent: 'Quick answer',
                    complexity: 'simple',
                    voiceStyle: 'concise',
                    steps: ['Answer directly'],
                    keyConstraints: [],
                    executorBrief: 'Keep it crisp.',
                  }),
                },
              ],
            },
          },
        ],
      });
    }
    return mockJsonResponse({
      candidates: [{ content: { parts: [{ text: 'Fallback worked seamlessly.' }] } }],
    });
  };

  const settings: SiriGemSettings = {
    ...DEFAULT_SETTINGS,
    apiKey: 'free-key-xyz',
    presetId: 'neon-orchestrator',
    orchestratorModel: 'gemini-4-neon',
    orchestratorThinking: 'high',
    executorModel: 'gemini-4-hydrogen',
    executorThinking: 'low',
    autoFallbackToFree: true,
    pipelineMode: 'always',
  };

  const result = await runOrchestratedQuery({
    prompt: 'Give me a tip for better sleep',
    history: [],
    settings,
    fetchImpl,
  });

  assert.equal(calledModels.length, 3);
  assert.ok(calledModels[0].includes('gemini-4-neon'));
  assert.ok(calledModels[1].includes('gemini-helium'));
  assert.ok(calledModels[2].includes('gemini-4-hydrogen'));
  assert.equal(result.trace.orchestratorModelUsed, 'gemini-helium');
  assert.ok(result.trace.fallbackNotice?.includes('Auto-switched Orchestrator to Gemini Helium'));
  assert.equal(result.answer, 'Fallback worked seamlessly.');
});
