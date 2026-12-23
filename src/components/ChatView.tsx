import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Check,
  History,
  KeyRound,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatPipelineLabel,
  formatThinkingLabel,
  getModelSpec,
  type SiriGemSettings,
} from '../lib/models.ts';
import type { PipelinePhase } from '../lib/orchestrator.ts';
import type { ChatMessage, ChatSession } from '../lib/storage.ts';
import { MarkdownText } from './MarkdownText.tsx';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

interface ChatViewProps {
  settings: SiriGemSettings;
  sessions: ChatSession[];
  activeSession: ChatSession;
  phase: PipelinePhase | null;
  isSending: boolean;
  onSend: (prompt: string) => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onOpenSettings: () => void;
  onOpenSiriSetup: () => void;
}

const STARTER_PROMPTS = [
  'Plan my 30-min evening workout with no equipment',
  'Explain quantum tunneling in simple spoken terms',
  'Draft a polite text to reschedule coffee to Friday',
  'Compare cooking salmon in an air fryer vs oven',
];

function stripForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/[`*_#>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ChatView: React.FC<ChatViewProps> = ({
  settings,
  sessions,
  activeSession,
  phase,
  isSending,
  onSend,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onOpenSettings,
  onOpenSiriSetup,
}) => {
  const [draft, setDraft] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expandedPlans, setExpandedPlans] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const pipelinePill = formatPipelineLabel(
    settings.orchestratorModel,
    settings.orchestratorThinking,
    settings.executorModel,
    settings.executorThinking,
    settings.pipelineMode
  );

  useEffect(() => {
    if (activeSession.messages.length === 0 && !isSending) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSession.messages.length, isSending, phase?.stage]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Auto-speak latest assistant reply when enabled in Settings.
  const lastSpokenIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!settings.autoSpeakReplies) return;
    const last = activeSession.messages[activeSession.messages.length - 1];
    if (
      last &&
      last.role === 'assistant' &&
      !last.isError &&
      last.id !== lastSpokenIdRef.current &&
      !isSending
    ) {
      lastSpokenIdRef.current = last.id;
      handleSpeak(last);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession.messages, isSending, settings.autoSpeakReplies]);

  const adjustTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || isSending) return;
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    onSend(cleaned);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts.
    }
  };

  const handleSpeak = (msg: ChatMessage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(stripForSpeech(msg.text));
    utterance.rate = 1.03;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const toggleMic = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Ctor) {
      setMicNote('Voice dictation is unavailable in this browser. On iPhone, use Safari or the keyboard mic.');
      setTimeout(() => setMicNote(null), 4000);
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';
      const baseText = draft.trim();
      rec.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0].transcript;
        }
        const combined = baseText ? `${baseText} ${transcript}` : transcript;
        setDraft(combined);
        requestAnimationFrame(adjustTextarea);
      };
      rec.onerror = () => {
        setIsListening(false);
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setMicNote(null);
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const togglePlan = (id: string) => {
    setExpandedPlans((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const hasApiKey = settings.apiKey.trim().length > 0;

  return (
    <div className="view-shell chat-shell">
      <header className="top-bar">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setHistoryOpen(true)}
          aria-label="Open chat history"
        >
          <History size={20} />
        </button>

        <div className="top-bar-center">
          <div className="app-wordmark">
            <Sparkles size={15} className="wordmark-icon" />
            <span>SiriGem</span>
          </div>
          <button
            type="button"
            className="pipeline-pill"
            onClick={onOpenSettings}
            title="Change orchestrator & executor models"
          >
            {pipelinePill}
          </button>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onNewChat}
          aria-label="Start new chat"
        >
          <Plus size={22} />
        </button>
      </header>

      <main className="chat-scroll" aria-live="polite">
        {!hasApiKey ? (
          <div className="banner-card">
            <KeyRound size={18} className="banner-icon" />
            <div className="banner-copy">
              <strong>Add your free Gemini API key</strong>
              <span>
                Keys stay strictly on your iPhone. Get a free key from Google AI Studio (no card needed).
              </span>
            </div>
            <button type="button" className="btn-primary-sm" onClick={onOpenSettings}>
              Setup
            </button>
          </div>
        ) : null}

        {activeSession.messages.length === 0 ? (
          <section className="empty-state">
            <div className="hero-orb" aria-hidden="true">
              <Sparkles size={28} />
            </div>
            <h1 className="hero-title">Two-Stage Gemini for Siri</h1>
            <p className="hero-subtitle">
              Your <strong>Orchestrator</strong> plans the brief, then fast{' '}
              <strong>{getModelSpec(settings.executorModel).shortLabel}</strong> executes your reply — privately on your iPhone.
            </p>

            <div className="chip-grid">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  className="starter-chip"
                  onClick={() => onSend(starter)}
                  disabled={isSending}
                >
                  {starter}
                </button>
              ))}
            </div>

            <button type="button" className="ghost-link-btn" onClick={onOpenSiriSetup}>
              Connect “Hey Siri, Ask Gemini” in ~3 minutes →
            </button>
          </section>
        ) : (
          <div className="message-list">
            {activeSession.messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="msg-row msg-row-user">
                    <div className="bubble bubble-user">{msg.text}</div>
                  </div>
                );
              }

              const planOpen = Boolean(expandedPlans[msg.id]);
              return (
                <div key={msg.id} className="msg-row msg-row-assistant">
                  <article className={`bubble bubble-assistant ${msg.isError ? 'bubble-error' : ''}`}>
                    {msg.trace?.fallbackNotice ? (
                      <div className="fallback-badge">
                        <AlertTriangle size={13} />
                        <span>{msg.trace.fallbackNotice}</span>
                      </div>
                    ) : null}

                    <MarkdownText text={msg.text} />

                    {msg.trace && !msg.isError ? (
                      <div className="trace-row">
                        <span className="trace-chip">
                          {msg.trace.modeUsed === 'orchestrated' && msg.trace.orchestratorModelUsed
                            ? `${getModelSpec(msg.trace.orchestratorModelUsed).shortLabel} → ${getModelSpec(msg.trace.executorModelUsed).shortLabel}`
                            : `${getModelSpec(msg.trace.executorModelUsed).shortLabel} direct`}
                        </span>
                        <span className="trace-time">
                          <Clock size={11} />
                          {(msg.trace.totalMs / 1000).toFixed(1)}s
                        </span>
                      </div>
                    ) : null}

                    {msg.plan ? (
                      <div className="plan-drawer">
                        <button
                          type="button"
                          className="plan-toggle"
                          onClick={() => togglePlan(msg.id)}
                          aria-expanded={planOpen}
                        >
                          <span className="plan-toggle-label">
                            Orchestrator Plan · <em>{msg.plan.complexity}</em>
                          </span>
                          {planOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>

                        {planOpen ? (
                          <div className="plan-body">
                            <div className="plan-field">
                              <span className="plan-key">Intent</span>
                              <p>{msg.plan.intent}</p>
                            </div>
                            <div className="plan-field">
                              <span className="plan-key">Steps</span>
                              <ol>
                                {msg.plan.steps.map((step, i) => (
                                  <li key={`${msg.id}-step-${i}`}>{step}</li>
                                ))}
                              </ol>
                            </div>
                            {msg.plan.keyConstraints.length > 0 ? (
                              <div className="plan-field">
                                <span className="plan-key">Constraints</span>
                                <ul>
                                  {msg.plan.keyConstraints.map((c, i) => (
                                    <li key={`${msg.id}-c-${i}`}>{c}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            <div className="plan-field">
                              <span className="plan-key">Executor Brief</span>
                              <p>{msg.plan.executorBrief}</p>
                            </div>
                            {msg.trace ? (
                              <div className="plan-metrics">
                                {msg.trace.orchestratorMs !== undefined ? (
                                  <span>Plan: {msg.trace.orchestratorMs}ms</span>
                                ) : null}
                                <span>Execute: {msg.trace.executorMs}ms</span>
                                <span>Total: {msg.trace.totalMs}ms</span>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {!msg.isError ? (
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="action-pill"
                          onClick={() => handleSpeak(msg)}
                          aria-label={speakingId === msg.id ? 'Stop speaking' : 'Speak reply'}
                        >
                          {speakingId === msg.id ? <VolumeX size={14} /> : <Volume2 size={14} />}
                          <span>{speakingId === msg.id ? 'Stop' : 'Speak'}</span>
                        </button>
                        <button
                          type="button"
                          className="action-pill"
                          onClick={() => void handleCopy(msg.id, msg.text)}
                          aria-label="Copy reply"
                        >
                          {copiedId === msg.id ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    ) : null}
                  </article>
                </div>
              );
            })}

            {isSending && phase && phase.stage !== 'done' ? (
              <div className="msg-row msg-row-assistant">
                <div className="progress-card" role="status">
                  <div className={`stage-item ${phase.stage === 'planning' ? 'active' : 'completed'}`}>
                    <span className="stage-dot" />
                    <span>
                      {phase.stage === 'planning'
                        ? `1. Planning with ${getModelSpec(phase.model).shortLabel} (${formatThinkingLabel(phase.thinking)})${phase.fallback ? ' · Free fallback' : ''}...`
                        : `1. Plan ready`}
                    </span>
                  </div>
                  <div className={`stage-item ${phase.stage === 'executing' ? 'active' : ''}`}>
                    <span className="stage-dot" />
                    <span>
                      {phase.stage === 'executing'
                        ? `2. Executing with ${getModelSpec(phase.model).shortLabel}${phase.thinking ? ` (${formatThinkingLabel(phase.thinking)})` : ''}...`
                        : `2. Waiting to execute with ${getModelSpec(settings.executorModel).shortLabel}`}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
        <div ref={endRef} />
      </main>

      {micNote ? <div className="toast-note">{micNote}</div> : null}

      <form className="composer-bar" onSubmit={handleSubmit}>
        <button
          type="button"
          className={`mic-btn ${isListening ? 'listening' : ''}`}
          onClick={toggleMic}
          aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
        >
          {isListening ? <MicOff size={20} /> : <Mic size={20} />}
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          className="composer-input"
          placeholder={isListening ? 'Listening...' : 'Ask SiriGem anything...'}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            adjustTextarea();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
        />

        <button
          type="submit"
          className="send-btn"
          disabled={!draft.trim() || isSending}
          aria-label="Send prompt"
        >
          <ArrowUp size={20} />
        </button>
      </form>

      {historyOpen ? (
        <div className="sheet-backdrop" onClick={() => setHistoryOpen(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Chat History">
            <div className="sheet-header">
              <h2>Conversations</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
              >
                <X size={20} />
              </button>
            </div>
            <div className="sheet-list">
              {sessions.length === 0 ? (
                <p className="muted-center">No saved chats yet.</p>
              ) : (
                sessions.map((session) => (
                  <div
                    key={session.id}
                    className={`history-item ${session.id === activeSession.id ? 'active' : ''}`}
                  >
                    <button
                      type="button"
                      className="history-select"
                      onClick={() => {
                        onSelectSession(session.id);
                        setHistoryOpen(false);
                      }}
                    >
                      <strong>{session.title}</strong>
                      <span>
                        {session.messages.length} msgs ·{' '}
                        {new Date(session.updatedAt).toLocaleDateString()}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger-ghost"
                      onClick={() => onDeleteSession(session.id)}
                      aria-label={`Delete ${session.title}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
