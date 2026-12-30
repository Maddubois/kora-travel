import { useEffect, useState } from 'react';
import { RotateCcw, Sparkles, X } from 'lucide-react';
import type { AIProvider, AISettings } from '../types/trip';
import { useI18n } from '../i18n/useI18n';

interface SettingsModalProps {
  settings: AISettings;
  onSave: (next: AISettings) => void;
  onResetDemos: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function SettingsModal({ settings, onSave, onResetDemos, onClose, onToast }: SettingsModalProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<AISettings>({ ...settings });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
                setDraft((prev) => ({
                  ...prev,
                  provider: next,
                  model: next === 'openai' ? 'gpt-4o-mini' : next === 'gemini' ? 'gemini-2.5-flash' : prev.model,
                }));
              }}
            >
              <option value="discovery">{t('providerDiscovery')}</option>
              <option value="proxy">{t('providerProxy')}</option>
              <option value="gemini">{t('providerGemini')}</option>
              <option value="openai">{t('providerOpenai')}</option>
            </select>
          </div>

          {draft.provider === 'proxy' && (
            <div className="field">
              <label className="field-label">{t('proxyUrlLabel')}</label>
              <input
                type="url"
                className="input"
                value={draft.proxyUrl}
                onChange={(e) => setDraft({ ...draft, proxyUrl: e.target.value })}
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
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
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
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  />
                </div>
                {draft.provider === 'openai' && (
                  <div className="field">
                    <label className="field-label">{t('baseUrlLabel')}</label>
                    <input
                      type="url"
                      className="input"
                      value={draft.baseUrl}
                      onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                )}
              </div>
            </>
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
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            {t('save')}
          </button>
        </div>
      </div>
    </div>
  );
}
