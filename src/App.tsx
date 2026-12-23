import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Mic, Settings } from 'lucide-react';
import { type SiriGemSettings } from './lib/models.ts';
import { runOrchestratedQuery, type PipelinePhase } from './lib/orchestrator.ts';
import {
  createEmptySession,
  createId,
  loadChecklist,
  loadSessions,
  loadSettings,
  saveChecklist,
  saveSessions,
  saveSettings,
  type ChatMessage,
  type ChatSession,
  type SiriChecklistState,
} from './lib/storage.ts';
import { ChatView } from './components/ChatView.tsx';
import { PinLockScreen } from './components/PinLockScreen.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { SiriSetupView } from './components/SiriSetupView.tsx';

type ActiveTab = 'chat' | 'siri' | 'settings';

function readHandoffQuery(): string | null {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch = searchParams.get('q');
    if (fromSearch && fromSearch.trim()) return fromSearch.trim();

    if (window.location.hash.includes('q=')) {
      const hashQuery = window.location.hash.replace(/^#\/?/, '');
      const hashParams = new URLSearchParams(hashQuery.startsWith('?') ? hashQuery.slice(1) : hashQuery);
      const fromHash = hashParams.get('q');
      if (fromHash && fromHash.trim()) return fromHash.trim();
    }
  } catch {
    return null;
  }
  return null;
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<SiriGemSettings>(() => loadSettings());
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    const existing = loadSessions();
    return existing.length > 0 ? existing : [createEmptySession()];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const existing = loadSessions();
    return existing.length > 0 ? existing[0].id : '';
  });
  const [checklist, setChecklist] = useState<SiriChecklistState>(() => loadChecklist());
  const [tab, setTab] = useState<ActiveTab>('chat');
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => !loadSettings().pinHash);
  const [phase, setPhase] = useState<PipelinePhase | null>(null);
  const [isSending, setIsSending] = useState(false);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? createEmptySession();

  useEffect(() => {
    if (!activeSessionId && sessions[0]) {
      setActiveSessionId(sessions[0].id);
    }
  }, [activeSessionId, sessions]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    saveChecklist(checklist);
  }, [checklist]);

  const appendMessage = useCallback((sessionId: string, msg: ChatMessage, titleIfEmpty?: string) => {
    setSessions((prev) =>
      prev.map((session) => {
        if (session.id !== sessionId) return session;
        const isFirstUser = session.messages.length === 0 && msg.role === 'user';
        return {
          ...session,
          title:
            isFirstUser && titleIfEmpty
              ? titleIfEmpty.slice(0, 42) + (titleIfEmpty.length > 42 ? '…' : '')
              : session.title,
          updatedAt: Date.now(),
          messages: [...session.messages, msg],
        };
      })
    );
  }, []);

  const handleSend = useCallback(
    async (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt || isSending) return;

      const targetSessionId = activeSession.id;
      const historySnapshot = activeSession.messages
        .filter((m) => !m.isError)
        .map((m) => ({ role: m.role, text: m.text }));

      appendMessage(
        targetSessionId,
        {
          id: createId('msg'),
          role: 'user',
          text: prompt,
          createdAt: Date.now(),
        },
        prompt
      );

      if (!settings.apiKey.trim()) {
        appendMessage(targetSessionId, {
          id: createId('msg'),
          role: 'assistant',
          text: 'Please add your free Google AI Studio API key in **Settings** first so SiriGem can reach Gemini.',
          createdAt: Date.now(),
          isError: true,
        });
        return;
      }

      setIsSending(true);
      setPhase({
        stage: 'planning',
        model: settings.orchestratorModel,
        thinking: settings.orchestratorThinking,
      });

      try {
        const result = await runOrchestratedQuery({
          prompt,
          history: historySnapshot,
          settings,
          onPhaseChange: (nextPhase) => setPhase(nextPhase),
        });

        appendMessage(targetSessionId, {
          id: createId('msg'),
          role: 'assistant',
          text: result.answer,
          createdAt: Date.now(),
          plan: result.plan,
          trace: result.trace,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to reach Gemini API. Check your key and internet connection.';
        appendMessage(targetSessionId, {
          id: createId('msg'),
          role: 'assistant',
          text: `Request failed: ${message}`,
          createdAt: Date.now(),
          isError: true,
        });
      } finally {
        setIsSending(false);
        setPhase(null);
      }
    },
    [activeSession.id, activeSession.messages, appendMessage, isSending, settings]
  );

  // Handle Siri -> App handoff (?q=... or #q=...) once on mount.
  const handoffHandledRef = useRef(false);
  useEffect(() => {
    if (handoffHandledRef.current || !isUnlocked) return;
    const query = readHandoffQuery();
    if (!query) return;
    handoffHandledRef.current = true;
    try {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // Ignore history errors in restricted preview contexts.
    }
    setTab('chat');
    void handleSend(query);
  }, [handleSend, isUnlocked]);

  const handleNewChat = () => {
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setTab('chat');
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const filtered = prev.filter((s) => s.id !== id);
      if (filtered.length === 0) {
        const fresh = createEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(filtered[0].id);
      }
      return filtered;
    });
  };

  const handleToggleChecklistStep = (blueprintId: 'orchestrated' | 'fast', stepId: string) => {
    setChecklist((prev) => ({
      ...prev,
      [blueprintId]: {
        ...prev[blueprintId],
        [stepId]: !prev[blueprintId][stepId],
      },
    }));
  };

  const handleRestoreBackup = (data: {
    settings?: Partial<SiriGemSettings>;
    sessions?: ChatSession[];
  }) => {
    if (data.settings) {
      setSettings((prev) => ({
        ...prev,
        ...data.settings,
        apiKey: data.settings?.apiKey ?? prev.apiKey,
      }));
    }
    if (data.sessions && data.sessions.length > 0) {
      setSessions(data.sessions);
      setActiveSessionId(data.sessions[0].id);
    }
  };

  const handleClearHistory = () => {
    const fresh = createEmptySession();
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
  };

  if (settings.pinHash && !isUnlocked) {
    return (
      <PinLockScreen
        expectedHash={settings.pinHash}
        onUnlock={() => setIsUnlocked(true)}
      />
    );
  }

  return (
    <div className="app-frame">
      <div className="app-content">
        {tab === 'chat' ? (
          <ChatView
            settings={settings}
            sessions={sessions}
            activeSession={activeSession}
            phase={phase}
            isSending={isSending}
            onSend={(p) => void handleSend(p)}
            onNewChat={handleNewChat}
            onSelectSession={setActiveSessionId}
            onDeleteSession={handleDeleteSession}
            onOpenSettings={() => setTab('settings')}
            onOpenSiriSetup={() => setTab('siri')}
          />
        ) : null}

        {tab === 'siri' ? (
          <SiriSetupView
            settings={settings}
            checklist={checklist}
            onToggleStep={handleToggleChecklistStep}
          />
        ) : null}

        {tab === 'settings' ? (
          <SettingsView
            settings={settings}
            sessions={sessions}
            onChangeSettings={setSettings}
            onRestoreBackup={handleRestoreBackup}
            onClearHistory={handleClearHistory}
          />
        ) : null}
      </div>

      <nav className="tab-bar" aria-label="Primary navigation">
        <button
          type="button"
          className={`tab-btn ${tab === 'chat' ? 'active' : ''}`}
          onClick={() => setTab('chat')}
          aria-current={tab === 'chat' ? 'page' : undefined}
        >
          <MessageSquare size={21} />
          <span>Chat</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'siri' ? 'active' : ''}`}
          onClick={() => setTab('siri')}
          aria-current={tab === 'siri' ? 'page' : undefined}
        >
          <Mic size={21} />
          <span>Siri Setup</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => setTab('settings')}
          aria-current={tab === 'settings' ? 'page' : undefined}
        >
          <Settings size={21} />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
};

export default App;
