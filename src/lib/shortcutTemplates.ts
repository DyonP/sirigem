import { clampThinkingLevel, getModelSpec, type SiriGemSettings } from './models.ts';
import { buildEndpointUrl } from './orchestrator.ts';

export interface ShortcutSnippet {
  label: string;
  value: string;
  note?: string;
}

export interface ShortcutStep {
  id: string;
  title: string;
  instruction: string;
  snippets?: ShortcutSnippet[];
}

export interface ShortcutBlueprint {
  id: 'orchestrated' | 'fast';
  title: string;
  subtitle: string;
  estimatedTime: string;
  steps: ShortcutStep[];
}

function getEffectiveAppUrl(): string {
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.href)) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return 'https://YOUR-SIRIGEM-URL/';
}

export function buildShortcutBlueprints(settings: SiriGemSettings): {
  orchestrated: ShortcutBlueprint;
  fast: ShortcutBlueprint;
} {
  const orchSpec = getModelSpec(settings.orchestratorModel);
  const execSpec = getModelSpec(settings.executorModel);
  const orchLevel = clampThinkingLevel(settings.orchestratorModel, settings.orchestratorThinking);
  const execLevel = clampThinkingLevel(settings.executorModel, settings.executorThinking);

  const orchUrl = buildEndpointUrl(settings.orchestratorModel);
  const execUrl = buildEndpointUrl(settings.executorModel);

  const orchBodyObj = {
    systemInstruction: {
      parts: [
        {
          text: 'You are the Orchestrator stage for SiriGem on iPhone. Read the conversation and latest request, then write a concise execution brief (3-5 lines max): user intent, key facts or steps to cover, and constraints. Plain text only.',
        },
      ],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: '[[REPLACE_WITH_CONVERSATION_VARIABLE]]' }],
      },
    ],
    ...(orchLevel
      ? { generationConfig: { thinkingConfig: { thinkingLevel: orchLevel } } }
      : {}),
  };

  const execBodyObj = {
    systemInstruction: {
      parts: [
        {
          text: 'You are the Executor stage for SiriGem on iPhone. Follow the Orchestrator brief accurately. Answer in 2-4 crisp natural spoken sentences with no markdown symbols so Siri reads it clearly.',
        },
      ],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: '[[REPLACE_WITH_PROMPT_AND_BRIEF]]' }],
      },
    ],
    ...(execLevel
      ? { generationConfig: { thinkingConfig: { thinkingLevel: execLevel } } }
      : {}),
  };

  const fastBodyObj = {
    systemInstruction: {
      parts: [
        {
          text: 'You are SiriGem, a helpful personal iPhone voice assistant. Answer in 2-4 crisp natural spoken sentences with no markdown, asterisks, or bullet symbols.',
        },
      ],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: '[[REPLACE_WITH_CONVERSATION_VARIABLE]]' }],
      },
    ],
    ...(execLevel
      ? { generationConfig: { thinkingConfig: { thinkingLevel: execLevel } } }
      : {}),
  };

  const handoffUrl = `${getEffectiveAppUrl()}?q=[[URL_ENCODED_PROMPT]]`;

  const orchestrated: ShortcutBlueprint = {
    id: 'orchestrated',
    title: 'Two-Stage Orchestrator Loop',
    subtitle: `${orchSpec.shortLabel}${orchLevel ? ` (${orchLevel})` : ''} plans → ${execSpec.shortLabel}${execLevel ? ` (${execLevel})` : ''} answers in Siri`,
    estimatedTime: '~3 min setup',
    steps: [
      {
        id: 'orch-1',
        title: 'Create Shortcut named "Ask Gemini"',
        instruction:
          'Open the Shortcuts app on your iPhone, tap +, and rename the Shortcut to "Ask Gemini" so saying "Hey Siri, Ask Gemini" launches it immediately.',
      },
      {
        id: 'orch-2',
        title: 'Save your API key & start history',
        instruction:
          'Add a Text action containing your free Google AI Studio API key, then add Set Variable → name it "ApiKey". Add a second Text action (leave empty) and Set Variable → name it "History".',
        snippets: [
          {
            label: 'Header Name',
            value: 'x-goog-api-key',
            note: 'You will reuse this header in both API calls.',
          },
        ],
      },
      {
        id: 'orch-3',
        title: 'Ask first question & wrap Repeat loop',
        instruction:
          'Add "Ask for Input" (Text, Prompt: "What would you like to ask?"), then add "Set Variable" → name it "Question". Below it, add "Repeat" → set count to 10 (gives up to 10 multi-turn follow-ups; Stop breaks early).',
      },
      {
        id: 'orch-4',
        title: 'Append question to History',
        instruction:
          'Inside Repeat, add a Text action containing `History`, a newline, and `User: Question` (using the Magic Variables), then Set Variable → "History".',
      },
      {
        id: 'orch-5',
        title: `Stage 1: Call Orchestrator (${orchSpec.shortLabel})`,
        instruction:
          'Add "Get Contents of URL". Set Method = POST, add headers `Content-Type: application/json` and `x-goog-api-key: ApiKey`. Choose Request Body = File or paste JSON into a Text action and replace the placeholder with your `History` variable.',
        snippets: [
          { label: 'Orchestrator URL', value: orchUrl },
          {
            label: 'Stage 1 Request Body (JSON)',
            value: JSON.stringify(orchBodyObj, null, 2),
            note: 'Replace [[REPLACE_WITH_CONVERSATION_VARIABLE]] with the History variable.',
          },
        ],
      },
      {
        id: 'orch-6',
        title: 'Read Orchestrator brief',
        instruction:
          'Add "Get Dictionary Value" for key `candidates.1.content.parts.1.text` (or chain Get Dictionary Value for `candidates` → First Item → `content` → `parts` → First Item → `text`). Set Variable → "Brief".',
        snippets: [
          {
            label: 'JSON Path Keys (in order)',
            value: 'candidates -> [First Item] -> content -> parts -> [First Item] -> text',
          },
        ],
      },
      {
        id: 'orch-7',
        title: `Stage 2: Call Executor (${execSpec.shortLabel})`,
        instruction:
          'Add a second "Get Contents of URL" (Method = POST, same headers `Content-Type` and `x-goog-api-key`). Pass both `History` and `Brief` inside the user text.',
        snippets: [
          { label: 'Executor URL', value: execUrl },
          {
            label: 'Stage 2 Request Body (JSON)',
            value: JSON.stringify(execBodyObj, null, 2),
            note: 'Replace [[REPLACE_WITH_PROMPT_AND_BRIEF]] with: History + newline + "Orchestrator Brief: " + Brief.',
          },
        ],
      },
      {
        id: 'orch-8',
        title: 'Extract reply, speak aloud & save turn',
        instruction:
          'Extract `candidates -> First Item -> content -> parts -> First Item -> text` into variable "Reply". Add "Speak Text" with `Reply` (Siri reads it back!), and append `Assistant: Reply` to `History`.',
      },
      {
        id: 'orch-9',
        title: 'Loop for follow-ups (or stop)',
        instruction:
          'Add "Ask for Input" (Prompt: "Anything else?"). Add an "If" check: if Provided Input does NOT have any value OR equals "stop" / "no" / "done", run "Stop This Shortcut". Otherwise Set Variable "Question" = Provided Input.',
      },
      {
        id: 'orch-10',
        title: 'Optional: Hand off to SiriGem app',
        instruction:
          'Want to view or copy a long answer inside SiriGem? Add "URL Encode" on `Question`, insert it in the link below, and use "Open URLs" to jump straight into this app.',
        snippets: [
          {
            label: 'Siri -> App Handoff URL',
            value: handoffUrl,
            note: 'Opening this URL pre-fills and runs your prompt inside SiriGem.',
          },
        ],
      },
    ],
  };

  const fast: ShortcutBlueprint = {
    id: 'fast',
    title: 'Ultra-Fast 1-Hop Siri Loop',
    subtitle: `Direct call to ${execSpec.shortLabel}${execLevel ? ` (${execLevel})` : ''} — lowest voice latency`,
    estimatedTime: '~90 sec setup',
    steps: [
      {
        id: 'fast-1',
        title: 'Create Shortcut named "Quick Gemini"',
        instruction:
          'Open Shortcuts, tap +, and name it "Quick Gemini". Use this when you want the fastest possible single-call spoken response.',
      },
      {
        id: 'fast-2',
        title: 'Add API Key + Ask for Input',
        instruction:
          'Add a Text action with your free AI Studio API key → Set Variable "ApiKey". Add "Ask for Input" (Text, Prompt: "Ask Gemini"). Set Variable "History" = `Provided Input`.',
        snippets: [{ label: 'Header Name', value: 'x-goog-api-key' }],
      },
      {
        id: 'fast-3',
        title: `POST directly to ${execSpec.shortLabel}`,
        instruction:
          'Add "Get Contents of URL" with Method = POST, headers `Content-Type: application/json` and `x-goog-api-key: ApiKey`, and paste this JSON body.',
        snippets: [
          { label: 'Executor URL', value: execUrl },
          {
            label: 'Request Body (JSON)',
            value: JSON.stringify(fastBodyObj, null, 2),
            note: 'Replace [[REPLACE_WITH_CONVERSATION_VARIABLE]] with your History variable.',
          },
        ],
      },
      {
        id: 'fast-4',
        title: 'Extract answer & Speak Text',
        instruction:
          'Chain Get Dictionary Value (`candidates` → First Item → `content` → `parts` → First Item → `text`) and pass the result to "Speak Text".',
        snippets: [
          {
            label: 'JSON Path Keys (in order)',
            value: 'candidates -> [First Item] -> content -> parts -> [First Item] -> text',
          },
        ],
      },
      {
        id: 'fast-5',
        title: 'Optional: Repeat for multi-turn follow-ups',
        instruction:
          'Wrap steps 3–4 inside "Repeat" (count: 10), append `Assistant: Reply` to `History`, ask "Anything else?", and stop if input is empty or "stop".',
      },
    ],
  };

  return { orchestrated, fast };
}
