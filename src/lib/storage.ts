import { DEFAULT_SETTINGS, type SiriGemSettings } from './models.ts';
import type { OrchestratorPlan, PipelineTrace } from './orchestrator.ts';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  plan?: OrchestratorPlan;
  trace?: PipelineTrace;
  isError?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface SiriChecklistState {
  orchestrated: Record<string, boolean>;
  fast: Record<string, boolean>;
}

const SETTINGS_KEY = 'sirigem.settings.v1';
const SESSIONS_KEY = 'sirigem.sessions.v1';
const CHECKLIST_KEY = 'sirigem.shortcut_checklist.v1';

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createEmptySession(): ChatSession {
  const now = Date.now();
  return {
    id: createId('chat'),
    title: 'New Chat',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function loadSettings(): SiriGemSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SiriGemSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: SiriGemSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as ChatSession[];
  } catch {
    return [];
  }
}

export function saveSessions(sessions: ChatSession[]): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export function loadChecklist(): SiriChecklistState {
  try {
    const raw = localStorage.getItem(CHECKLIST_KEY);
    if (!raw) return { orchestrated: {}, fast: {} };
    const parsed = JSON.parse(raw) as Partial<SiriChecklistState>;
    return {
      orchestrated: parsed.orchestrated ?? {},
      fast: parsed.fast ?? {},
    };
  } catch {
    return { orchestrated: {}, fast: {} };
  }
}

export function saveChecklist(state: SiriChecklistState): void {
  try {
    localStorage.setItem(CHECKLIST_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors.
  }
}

export async function hashPin(pin: string): Promise<string> {
  const salted = `sirigem-local-pin:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(salted);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Safe deterministic fallback if crypto.subtle is unavailable in an insecure context.
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fb_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export interface BackupPayload {
  app: 'SiriGem';
  version: 1;
  exportedAt: string;
  settings: Partial<SiriGemSettings>;
  sessions: ChatSession[];
}

export function buildBackupJson(
  settings: SiriGemSettings,
  sessions: ChatSession[],
  includeApiKey: boolean
): string {
  const safeSettings: Partial<SiriGemSettings> = { ...settings };
  if (!includeApiKey) {
    delete safeSettings.apiKey;
  }
  const payload: BackupPayload = {
    app: 'SiriGem',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    sessions,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupJson(raw: string): {
  settings?: Partial<SiriGemSettings>;
  sessions?: ChatSession[];
} {
  const parsed = JSON.parse(raw) as Partial<BackupPayload>;
  if (!parsed || typeof parsed !== 'object' || parsed.app !== 'SiriGem') {
    throw new Error('This file does not look like a SiriGem backup JSON.');
  }
  const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : undefined;
  const settings =
    parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : undefined;
  return { settings, sessions };
}
