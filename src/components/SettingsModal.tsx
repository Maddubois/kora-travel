import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, RotateCcw, Sparkles, X, AlertCircle } from 'lucide-react';
import type { AIProvider, AISettings } from '../types/trip';
import { isAIConfigured, testAIConnection } from '../services/aiPlanner';
import { useI18n } from '../i18n/useI18n';

interface SettingsModalProps {
  settings: AISettings;
  onSave: (next: AISettings) => void;
  onResetDemos: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function SettingsModal({ settings, onSave, onResetDemos, onClose, onToast }: SettingsModalProps) {
  const { t, lang } = useI18n();
  const [draft, setDraft] = useState<AISettings>({ ...settings });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; message: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canTest = isAIConfigured(draft);

  const handleTest = async () => {
    if (!canTest) return;
    setTesting(true);
    setTestResult(null);
    const result = await testAIConnection(draft);
    setTestResult(result);
    setTesting(false);
  };

  const handleSave = () => {
    onSave(draft);
    onToast(t('settingsSaved'));
    onClose();
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flex-row">
            <Sparkles size={18} className="text-primary" />
            <h3>{t('settingsTitle')}</h3>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          <div className="field">
            <label className="field-label" htmlFor="ai-provider-select">
              {t('settingsProvider')}
            </label>
            <select
              id="ai-provider-select"
              className="select"
              value={draft.provider}
              onChange={(e) => {
                const next = e.target.value as AIProvider;
                setTestResult(null);
                setDraft((prev) => ({
                  ...prev,
                  provider: next,
                  model: next === 'openai' ? 'gpt-4o-mini' : next === 'gemini' ? 'gemini-3.5-flash-lite' : prev.model,
                }));
              }}
            >
              <option value="discovery">{t('providerDiscovery')}</option>
              <option value="gemini">{t('providerGemini')}</option>
              <option value="openai">{t('providerOpenai')}</option>
              <option value="proxy">{t('providerProxy')}</option>
            </select>
          </div>

          {draft.provider === 'gemini' && (
            <div className="callout callout-primary">
              <Sparkles size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="stack-xs">
                <span className="text-xs font-medium">
                  {lang === 'fr'
                    ? 'Le moyen le plus simple pour tester l’IA gratuitement en 30 secondes :'
                    : 'The fastest way to try AI for free in 30 seconds:'}
                </span>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-bold text-primary flex-row"
                  style={{ width: 'fit-content', textDecoration: 'underline' }}
                >
                  {t('getGeminiKeyLink')}
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>
          )}

          {draft.provider === 'proxy' && (
            <div className="field">
              <label className="field-label">{t('proxyUrlLabel')}</label>
              <input
                type="url"
                className="input"
                value={draft.proxyUrl}
                onChange={(e) => {
                  setTestResult(null);
                  setDraft({ ...draft, proxyUrl: e.target.value });
                }}
                placeholder="https://kora-ai-proxy.your-domain.workers.dev"
              />
              <span className="field-hint">{t('proxyUrlHint')}</span>
            </div>
          )}

          {(draft.provider === 'gemini' || draft.provider === 'openai') && (
            <>
              <div className="field">
                <label className="field-label">{t('apiKeyLabel')}</label>
                <input
                  type="password"
                  className="input"
                  value={draft.apiKey}
                  onChange={(e) => {
                    setTestResult(null);
                    setDraft({ ...draft, apiKey: e.target.value });
                  }}
                  placeholder={draft.provider === 'gemini' ? 'AIza…' : 'sk-…'}
                />
                <span className="field-hint">{t('apiKeyHint')}</span>
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label className="field-label">{t('modelLabel')}</label>
                  <input
                    type="text"
                    className="input"
                    list={draft.provider === 'gemini' ? 'gemini-models' : 'openai-models'}
                    value={draft.model}
                    onChange={(e) => {
                      setTestResult(null);
                      setDraft({ ...draft, model: e.target.value });
                    }}
                  />
                  <datalist id="gemini-models">
                    <option value="gemini-3.5-flash-lite" />
                    <option value="gemini-3.5-flash" />
                    <option value="gemini-2.5-pro" />
                  </datalist>
                  <datalist id="openai-models">
                    <option value="gpt-4o-mini" />
                    <option value="gpt-4.1-mini" />
                    <option value="gpt-4.1" />
                  </datalist>
                </div>
                {draft.provider === 'openai' && (
                  <div className="field">
                    <label className="field-label">{t('baseUrlLabel')}</label>
                    <input
                      type="url"
                      className="input"
                      value={draft.baseUrl}
                      onChange={(e) => {
                        setTestResult(null);
                        setDraft({ ...draft, baseUrl: e.target.value });
                      }}
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {draft.provider !== 'discovery' && (
            <div className="stack-xs">
              <button
                type="button"
                id="ai-test-btn"
                className="btn btn-secondary btn-sm"
                style={{ width: 'fit-content' }}
                disabled={!canTest || testing}
                onClick={() => void handleTest()}
              >
                {testing ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                {testing ? t('testingConnection') : t('testConnection')}
              </button>

              {testResult && (
                <div className={`callout ${testResult.ok ? 'callout-primary' : 'callout-warning'}`}>
                  {testResult.ok ? (
                    <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <span className="text-xs font-medium">
                    {testResult.ok
                      ? t('connectionOk', { ms: testResult.latencyMs })
                      : testResult.message}
                  </span>
                </div>
              )}
            </div>
          )}

          <div
            className="flex-between flex-wrap"
            style={{ paddingTop: 14, borderTop: '1px solid var(--border)' }}
          >
            <div>
              <div className="text-sm font-semibold">{t('resetDemoTitle')}</div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                onResetDemos();
                onToast(t('resetDone'));
              }}
            >
              <RotateCcw size={14} />
              {t('resetDemoBtn')}
            </button>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="button" id="ai-save-btn" className="btn btn-primary" onClick={handleSave}>
            {t('save')}
          </button>
        </div>
      </div>
    </div>
  );
}
