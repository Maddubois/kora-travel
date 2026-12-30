import { Moon, Sparkles, Sun } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { BRAND } from '../config/brand';
import { useI18n } from '../i18n/useI18n';

interface TopBarProps {
  activeTripTitle?: string;
  theme: 'light' | 'dark';
  aiReady?: boolean;
  hideAiSettings?: boolean;
  onToggleTheme: () => void;
  onGoHome: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  activeTripTitle,
  theme,
  aiReady,
  hideAiSettings,
  onToggleTheme,
  onGoHome,
  onOpenSettings,
}: TopBarProps) {
  const { toggleLang, t } = useI18n();

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button type="button" id="topbar-home-btn" className="brand-btn" onClick={onGoHome} title={t('myTrips')}>
          <BrandMark size={32} />
          <span className="brand-name">{BRAND.appName}</span>
          {activeTripTitle && (
            <>
              <span className="brand-sep">/</span>
              <span className="brand-context">{activeTripTitle}</span>
            </>
          )}
        </button>

        <div className="topbar-actions">
          <button
            type="button"
            id="topbar-lang-btn"
            className="lang-pill"
            onClick={toggleLang}
            aria-label={t('switchLang')}
          >
            {t('switchLang')}
          </button>
          <button
            type="button"
            id="topbar-theme-btn"
            className="btn-icon btn-icon-bordered"
            onClick={onToggleTheme}
            aria-label={t('toggleTheme')}
            title={t('toggleTheme')}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          {!hideAiSettings && (
            <button
              type="button"
              id="topbar-settings-btn"
              className={aiReady ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
              onClick={onOpenSettings}
              aria-label={t('settings')}
              title={t('settings')}
              style={{ height: 36, paddingLeft: 11, paddingRight: 11, borderRadius: 999 }}
            >
              <Sparkles size={15} />
              <span className="hide-xs">{aiReady ? t('aiActivePill') : t('activateAiPill')}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
