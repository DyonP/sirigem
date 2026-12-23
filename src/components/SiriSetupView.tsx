import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Mic,
  Smartphone,
  Zap,
} from 'lucide-react';
import type { SiriGemSettings } from '../lib/models.ts';
import { buildShortcutBlueprints } from '../lib/shortcutTemplates.ts';
import type { SiriChecklistState } from '../lib/storage.ts';

interface SiriSetupViewProps {
  settings: SiriGemSettings;
  checklist: SiriChecklistState;
  onToggleStep: (blueprintId: 'orchestrated' | 'fast', stepId: string) => void;
}

export const SiriSetupView: React.FC<SiriSetupViewProps> = ({
  settings,
  checklist,
  onToggleStep,
}) => {
  const [tab, setTab] = useState<'orchestrated' | 'fast'>('orchestrated');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const blueprints = useMemo(() => buildShortcutBlueprints(settings), [settings]);
  const active = blueprints[tab];
  const checkedMap = checklist[tab];
  const completedCount = active.steps.filter((s) => checkedMap[s.id]).length;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      // Fallback ignored if clipboard blocked.
    }
  };

  return (
    <div className="view-shell">
      <header className="top-bar">
        <div className="top-bar-spacer" />
        <div className="top-bar-center">
          <div className="app-wordmark">
            <Mic size={15} className="wordmark-icon" />
            <span>Siri Setup</span>
          </div>
          <span className="top-bar-sub">Synced with your active models</span>
        </div>
        <div className="top-bar-spacer" />
      </header>

      <main className="page-scroll">
        <div className="info-card">
          <p>
            Apple blocks unsigned <code>.shortcut</code> imports made outside a Mac, so follow this
            guided checklist once on your iPhone with 1-tap copy buttons. It works directly in Siri
            for <strong>$0 forever</strong>.
          </p>
        </div>

        <div className="segmented-control" role="tablist" aria-label="Shortcut blueprint type">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'orchestrated'}
            className={`seg-btn ${tab === 'orchestrated' ? 'active' : ''}`}
            onClick={() => setTab('orchestrated')}
          >
            2-Stage Orchestrator
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'fast'}
            className={`seg-btn ${tab === 'fast' ? 'active' : ''}`}
            onClick={() => setTab('fast')}
          >
            <Zap size={13} />
            Fast 1-Hop
          </button>
        </div>

        <section className="blueprint-summary">
          <div>
            <h2>{active.title}</h2>
            <p>{active.subtitle}</p>
          </div>
          <div className="progress-badge">
            {completedCount}/{active.steps.length} done
          </div>
        </section>

        <div className="step-list">
          {active.steps.map((step, idx) => {
            const done = Boolean(checkedMap[step.id]);
            return (
              <article key={step.id} className={`step-card ${done ? 'done' : ''}`}>
                <button
                  type="button"
                  className="step-header"
                  onClick={() => onToggleStep(tab, step.id)}
                  aria-pressed={done}
                >
                  <span className="step-check">
                    {done ? (
                      <CheckCircle2 size={20} className="check-done" />
                    ) : (
                      <Circle size={20} className="check-idle" />
                    )}
                  </span>
                  <div className="step-title-wrap">
                    <span className="step-num">Step {idx + 1}</span>
                    <h3>{step.title}</h3>
                  </div>
                </button>

                <p className="step-instruction">{step.instruction}</p>

                {step.snippets?.map((snippet, sIdx) => {
                  const sKey = `${step.id}-${sIdx}`;
                  const isCopied = copiedKey === sKey;
                  return (
                    <div key={sKey} className="snippet-box">
                      <div className="snippet-top">
                        <span>{snippet.label}</span>
                        <button
                          type="button"
                          className="copy-btn"
                          onClick={() => void copyText(sKey, snippet.value)}
                        >
                          {isCopied ? <Check size={13} /> : <Copy size={13} />}
                          <span>{isCopied ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="snippet-code">
                        <code>{snippet.value}</code>
                      </pre>
                      {snippet.note ? <p className="snippet-note">{snippet.note}</p> : null}
                    </div>
                  );
                })}
              </article>
            );
          })}
        </div>

        <section className="trigger-card">
          <div className="trigger-head">
            <Smartphone size={18} />
            <h3>Fast Ways to Trigger</h3>
          </div>
          <ul className="trigger-list">
            <li>
              <strong>Voice:</strong> Say <em>“Hey Siri, Ask Gemini”</em> (or <em>“Quick Gemini”</em>) on iPhone, AirPods, or CarPlay.
            </li>
            <li>
              <strong>Action Button (iPhone 15 Pro+):</strong> Settings → Action Button → Shortcut → pick <em>Ask Gemini</em>.
            </li>
            <li>
              <strong>Back Tap (any iPhone):</strong> Settings → Accessibility → Touch → Back Tap → Double Tap → pick <em>Ask Gemini</em>.
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
};
