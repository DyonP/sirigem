import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Lock,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Upload,
  AlertCircle,
} from 'lucide-react';
import {
  MODEL_LIST,
  PIPELINE_PRESETS,
  clampThinkingLevel,
  formatThinkingLabel,
  getModelSpec,
  type ModelId,
  type PipelineMode,
  type SiriGemSettings,
  type ThinkingLevel,
} from '../lib/models.ts';
import { testGeminiApiKey } from '../lib/orchestrator.ts';
import {
  buildBackupJson,
  hashPin,
  parseBackupJson,
  type ChatSession,
} from '../lib/storage.ts';

interface SettingsViewProps {
  settings: SiriGemSettings;
  sessions: ChatSession[];
  onChangeSettings: (next: SiriGemSettings) => void;
  onRestoreBackup: (data: {
    settings?: Partial<SiriGemSettings>;
    sessions?: ChatSession[];
  }) => void;
  onClearHistory: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  sessions,
  onChangeSettings,
  onRestoreBackup,
  onClearHistory,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [testingModel, setTestingModel] = useState<ModelId | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [includeKeyInBackup, setIncludeKeyInBackup] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [privacyStatus, setPrivacyStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const orchSpec = getModelSpec(settings.orchestratorModel);
  const execSpec = getModelSpec(settings.executorModel);

  const update = (patch: Partial<SiriGemSettings>) => {
    onChangeSettings({ ...settings, ...patch });
  };

  const applyPreset = (presetId: (typeof PIPELINE_PRESETS)[number]['id']) => {
    const preset = PIPELINE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    update({
      presetId: preset.id,
      orchestratorModel: preset.orchestratorModel,
      orchestratorThinking: preset.orchestratorThinking,
      executorModel: preset.executorModel,
      executorThinking: preset.executorThinking,
    });
  };

  const runKeyTest = async (model: ModelId) => {
    setTestingModel(model);
    setTestResult(null);
    const res = await testGeminiApiKey(settings.apiKey, model);
    setTestingModel(null);
    setTestResult({ ok: res.ok, message: res.message });
  };

  const handleSetPin = async () => {
    if (!/^\d{4}$/.test(pinDraft)) {
      setPrivacyStatus('PIN must be exactly 4 digits.');
      return;
    }
    const hashed = await hashPin(pinDraft);
    update({ pinHash: hashed });
    setPinDraft('');
    setPrivacyStatus('Local 4-digit PIN enabled.');
  };

  const handleDisablePin = () => {
    update({ pinHash: null });
    setPrivacyStatus('PIN lock disabled.');
  };

  const handleExport = () => {
    const json = buildBackupJson(settings, sessions, includeKeyInBackup);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sirigem-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setPrivacyStatus('Backup exported.');
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseBackupJson(String(reader.result ?? ''));
        onRestoreBackup(parsed);
        setPrivacyStatus('Backup restored.');
      } catch (err) {
        setPrivacyStatus(err instanceof Error ? err.message : 'Invalid backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="view-shell">
      <header className="top-bar">
        <div className="top-bar-spacer" />
        <div className="top-bar-center">
          <div className="app-wordmark">
            <SettingsIcon size={15} className="wordmark-icon" />
            <span>Settings</span>
          </div>
          <span className="top-bar-sub">Stored 100% locally on your iPhone</span>
        </div>
        <div className="top-bar-spacer" />
      </header>

      <main className="page-scroll">
        {/* API Key Section */}
        <section className="settings-group">
          <h2 className="group-label">Gemini API Key</h2>
          <div className="settings-card">
            <label className="field-label" htmlFor="api-key-input">
              Google AI Studio Key
            </label>
            <div className="input-row">
              <input
                id="api-key-input"
                type={showKey ? 'text' : 'password'}
                className="text-input"
                placeholder="AIza..."
                value={settings.apiKey}
                onChange={(e) => update({ apiKey: e.target.value.trim() })}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
              >
                {showKey ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <p className="field-hint">
              Get a free key (no credit card) at{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="md-link"
              >
                aistudio.google.com/apikey
              </a>
              . Never leaves your phone except direct HTTPS calls to Google.
            </p>

            <div className="btn-pair">
              <button
                type="button"
                className="btn-secondary"
                disabled={testingModel !== null}
                onClick={() => void runKeyTest('gemini-4-hydrogen')}
              >
                {testingModel === 'gemini-4-hydrogen' ? 'Testing...' : 'Test Free Key (Hydrogen)'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={testingModel !== null}
                onClick={() => void runKeyTest('gemini-4-neon')}
              >
                {testingModel === 'gemini-4-neon' ? 'Checking...' : 'Check Neon Access'}
              </button>
            </div>

            {testResult ? (
              <div className={`status-box ${testResult.ok ? 'ok' : 'warn'}`}>
                {testResult.ok ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                <span>{testResult.message}</span>
              </div>
            ) : null}
          </div>
        </section>

        {/* Presets Section */}
        <section className="settings-group">
          <h2 className="group-label">Orchestrator Presets</h2>
          <div className="preset-list">
            {PIPELINE_PRESETS.map((preset) => {
              const selected = settings.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-card ${selected ? 'selected' : ''}`}
                  onClick={() => applyPreset(preset.id)}
                >
                  <div className="preset-top">
                    <strong>{preset.name}</strong>
                    <span className={`tier-badge ${preset.id === 'neon-orchestrator' ? 'paid' : 'free'}`}>
                      {preset.badge}
                    </span>
                  </div>
                  <p>{preset.description}</p>
                  <span className="preset-note">{preset.tierNote}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Custom Pipeline Config */}
        <section className="settings-group">
          <h2 className="group-label">Pipeline Configuration</h2>
          <div className="settings-card stack-gap">
            <div>
              <label className="field-label" htmlFor="pipeline-mode">
                Orchestration Mode
              </label>
              <select
                id="pipeline-mode"
                className="select-input"
                value={settings.pipelineMode}
                onChange={(e) => update({ pipelineMode: e.target.value as PipelineMode })}
              >
                <option value="always">Always Orchestrate (Stage 1 → Stage 2)</option>
                <option value="smart">Smart Auto (Skip plan on tiny queries)</option>
                <option value="executor_only">Executor Only (Direct 1-hop speed)</option>
              </select>
            </div>

            <div className="grid-2">
              <div>
                <label className="field-label" htmlFor="orch-model">
                  Orchestrator
                </label>
                <select
                  id="orch-model"
                  className="select-input"
                  value={settings.orchestratorModel}
                  onChange={(e) => {
                    const model = e.target.value as ModelId;
                    update({
                      presetId: 'custom',
                      orchestratorModel: model,
                      orchestratorThinking:
                        clampThinkingLevel(model, settings.orchestratorThinking) ?? 'high',
                    });
                  }}
                >
                  {MODEL_LIST.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortLabel} ({m.tier === 'free' ? '$0' : 'Paid'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="orch-think">
                  Thinking
                </label>
                <select
                  id="orch-think"
                  className="select-input"
                  disabled={orchSpec.thinkingLevels.length === 0}
                  value={clampThinkingLevel(settings.orchestratorModel, settings.orchestratorThinking) ?? ''}
                  onChange={(e) =>
                    update({
                      presetId: 'custom',
                      orchestratorThinking: e.target.value as ThinkingLevel,
                    })
                  }
                >
                  {orchSpec.thinkingLevels.length === 0 ? (
                    <option value="">Default</option>
                  ) : (
                    orchSpec.thinkingLevels.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {formatThinkingLabel(lvl)}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="grid-2">
              <div>
                <label className="field-label" htmlFor="exec-model">
                  Executor
                </label>
                <select
                  id="exec-model"
                  className="select-input"
                  value={settings.executorModel}
                  onChange={(e) => {
                    const model = e.target.value as ModelId;
                    update({
                      presetId: 'custom',
                      executorModel: model,
                      executorThinking:
                        clampThinkingLevel(model, settings.executorThinking) ?? 'low',
                    });
                  }}
                >
                  {MODEL_LIST.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortLabel} ({m.tier === 'free' ? '$0' : 'Paid'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="exec-think">
                  Thinking
                </label>
                <select
                  id="exec-think"
                  className="select-input"
                  disabled={execSpec.thinkingLevels.length === 0}
                  value={clampThinkingLevel(settings.executorModel, settings.executorThinking) ?? ''}
                  onChange={(e) =>
                    update({
                      presetId: 'custom',
                      executorThinking: e.target.value as ThinkingLevel,
                    })
                  }
                >
                  {execSpec.thinkingLevels.length === 0 ? (
                    <option value="">Default</option>
                  ) : (
                    execSpec.thinkingLevels.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {formatThinkingLabel(lvl)}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <label className="toggle-row">
              <div>
                <strong>Auto-fallback to Free Helium</strong>
                <span>If Neon/Carbon returns a paid-tier error, automatically plan with Helium.</span>
              </div>
              <input
                type="checkbox"
                checked={settings.autoFallbackToFree}
                onChange={(e) => update({ autoFallbackToFree: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <strong>Spoken-style Siri responses</strong>
                <span>Keeps answers crisp and natural without noisy markdown when read aloud.</span>
              </div>
              <input
                type="checkbox"
                checked={settings.voiceConciseMode}
                onChange={(e) => update({ voiceConciseMode: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <strong>Auto-speak replies</strong>
                <span>Automatically reads new assistant replies aloud using iOS speech synthesis.</span>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSpeakReplies}
                onChange={(e) => update({ autoSpeakReplies: e.target.checked })}
              />
            </label>

            <div>
              <label className="field-label" htmlFor="custom-sys">
                Personal Instructions (Optional)
              </label>
              <textarea
                id="custom-sys"
                rows={3}
                className="text-area"
                placeholder="e.g., Prefer metric units, keep workout plans beginner-friendly..."
                value={settings.customSystemPrompt}
                onChange={(e) => update({ customSystemPrompt: e.target.value })}
              />
            </div>
          </div>
        </section>

        {/* Privacy & Backup */}
        <section className="settings-group">
          <h2 className="group-label">Privacy & Local Backup</h2>
          <div className="settings-card stack-gap">
            <div className="privacy-row">
              <ShieldCheck size={18} className="privacy-icon" />
              <span>All chats and your key stay strictly inside this iPhone browser/PWA.</span>
            </div>

            <div className="pin-setup-block">
              <label className="field-label" htmlFor="pin-input">
                <Lock size={13} /> Local 4-Digit PIN Lock
              </label>
              {settings.pinHash ? (
                <button type="button" className="btn-secondary" onClick={handleDisablePin}>
                  Disable PIN Lock
                </button>
              ) : (
                <div className="input-row">
                  <input
                    id="pin-input"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    className="text-input"
                    placeholder="Set 4 digits"
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                  <button type="button" className="btn-primary-sm" onClick={() => void handleSetPin()}>
                    Enable
                  </button>
                </div>
              )}
            </div>

            <label className="toggle-row compact">
              <span>Include API key in exported backup file</span>
              <input
                type="checkbox"
                checked={includeKeyInBackup}
                onChange={(e) => setIncludeKeyInBackup(e.target.checked)}
              />
            </label>

            <div className="btn-pair">
              <button type="button" className="btn-secondary" onClick={handleExport}>
                <Download size={15} />
                Export JSON
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={handleImport}
              />
            </div>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={() => {
                onClearHistory();
                setPrivacyStatus('All local conversations cleared.');
              }}
            >
              <Trash2 size={15} />
              Clear All Chat History
            </button>

            {privacyStatus ? <p className="field-hint">{privacyStatus}</p> : null}
          </div>
        </section>
      </main>
    </div>
  );
};
