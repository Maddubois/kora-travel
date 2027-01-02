import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AISettings, Trip } from './types/trip';
import { uid } from './types/trip';
import { getShowcaseTemplates } from './data/templates';
import {
  loadActiveTripId,
  loadAISettings,
  loadTheme,
  loadTrips,
  saveActiveTripId,
  saveAISettings,
  saveTheme,
  saveTrips,
} from './services/storage';
import { decodeTripFromHash } from './services/share';
import { isAIConfigured } from './services/aiPlanner';
import { BRAND, resolveManagedAiProxyUrl } from './config/brand';
import { I18nProvider, useI18n } from './i18n/useI18n';
import { TopBar } from './components/TopBar';
import { TripsHome } from './components/TripsHome';
import { TripView } from './components/TripView';
import { TripWizard } from './components/TripWizard';
import { SettingsModal } from './components/SettingsModal';

function AppShell() {
  const { lang, t } = useI18n();
  const templates = useMemo(() => getShowcaseTemplates(lang), [lang]);

  const [trips, setTrips] = useState<Trip[]>(() => loadTrips(getShowcaseTemplates('fr')));
  const [activeTripId, setActiveTripId] = useState<string | null>(() => loadActiveTripId());
  const [sharedTrip, setSharedTrip] = useState<Trip | null>(() => decodeTripFromHash(window.location.hash));
  const [theme, setTheme] = useState<'light' | 'dark'>(loadTheme);
  const [aiSettings, setAISettings] = useState<AISettings>(loadAISettings);
  const [managedProxyUrl, setManagedProxyUrl] = useState<string>('');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const candidate = resolveManagedAiProxyUrl();
    if (!candidate) return;
    let cancelled = false;
    fetch(candidate, { method: 'GET' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; configured?: boolean } | null) => {
        if (!cancelled && data?.ok && data?.configured) {
          setManagedProxyUrl(candidate);
        }
      })
      .catch(() => {
        // Not running behind managed proxy — keep local settings
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveAISettings: AISettings = useMemo(
    () =>
      managedProxyUrl
        ? { provider: 'proxy', proxyUrl: managedProxyUrl, apiKey: '', model: '', baseUrl: '' }
        : aiSettings,
    [managedProxyUrl, aiSettings],
  );
  const managedAiActive = Boolean(managedProxyUrl);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    saveTheme(theme);
    if (Capacitor.isNativePlatform()) {
      void StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light });
    }
  }, [theme]);

  useEffect(() => {
    const saved = saveTrips(trips);
    if (!saved) {
      showToast(
        lang === 'fr'
          ? 'Stockage navigateur plein — exporte tes voyages en JSON ou supprime un ancien voyage.'
          : 'Browser storage full — export your trips to JSON or delete an older trip.',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trips]);

  useEffect(() => {
    saveActiveTripId(activeTripId);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeTripId, sharedTrip]);

  useEffect(() => {
    const onHash = () => {
      const decoded = decodeTripFromHash(window.location.hash);
      if (decoded) setSharedTrip(decoded);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Resolve currently viewed trip: shared preview > saved trip > showcase template
  const activeTrip: Trip | null = sharedTrip
    ? sharedTrip
    : activeTripId
      ? trips.find((tr) => tr.id === activeTripId) ?? templates.find((tpl) => tpl.id === activeTripId) ?? null
      : null;

  const isViewingTemplate = Boolean(activeTrip && !sharedTrip && templates.some((tpl) => tpl.id === activeTrip.id));

  const handleUpdateTrip = (updated: Trip) => {
    if (sharedTrip) {
      setSharedTrip(updated);
      return;
    }
    if (isViewingTemplate) {
      // Editing a template auto-clones it into the user's saved trips so templates remain clean
      const cloned: Trip = {
        ...updated,
        id: uid('trip'),
        isTemplate: false,
        templateBadge: undefined,
        updatedAt: new Date().toISOString(),
      };
      setTrips((prev) => [cloned, ...prev]);
      setActiveTripId(cloned.id);
      showToast(t('tripDuplicated'));
      return;
    }
    setTrips((prev) => prev.map((tr) => (tr.id === updated.id ? updated : tr)));
  };

  const handleDuplicateTemplate = (tpl: Trip) => {
    const now = new Date().toISOString();
    const copy: Trip = {
      ...(JSON.parse(JSON.stringify(tpl)) as Trip),
      id: uid('trip'),
      isTemplate: false,
      templateBadge: undefined,
      createdAt: now,
      updatedAt: now,
    };
    setTrips((prev) => [copy, ...prev]);
    setActiveTripId(copy.id);
    showToast(t('tripDuplicated'));
  };

  const handleSaveShared = () => {
    if (!sharedTrip) return;
    const now = new Date().toISOString();
    const saved: Trip = {
      ...sharedTrip,
      id: uid('trip'),
      isTemplate: false,
      templateBadge: undefined,
      createdAt: now,
      updatedAt: now,
    };
    setTrips((prev) => [saved, ...prev]);
    setSharedTrip(null);
    setActiveTripId(saved.id);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    showToast(t('tripImported'));
  };

  const handleGoHome = () => {
    setSharedTrip(null);
    setActiveTripId(null);
    if (window.location.hash.includes('share=')) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  };

  const handleDeleteTrip = (id: string) => {
    setTrips((prev) => prev.filter((tr) => tr.id !== id));
    if (activeTripId === id) setActiveTripId(null);
    showToast(t('tripDeleted'));
  };

  const handleCreatedTrip = (trip: Trip) => {
    setTrips((prev) => [trip, ...prev]);
    setSharedTrip(null);
    setActiveTripId(trip.id);
  };

  const handleSaveAISettings = (next: AISettings) => {
    setAISettings(next);
    saveAISettings(next);
  };

  const handleResetDemos = () => {
    setActiveTripId(null);
    setSharedTrip(null);
  };

  return (
    <div className="app-shell">
      <TopBar
        activeTripTitle={activeTrip?.title}
        theme={theme}
        aiReady={isAIConfigured(effectiveAISettings)}
        hideAiSettings={managedAiActive}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onGoHome={handleGoHome}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="main-container">
        {activeTrip ? (
          <TripView
            trip={activeTrip}
            isSharedPreview={Boolean(sharedTrip)}
            aiSettings={effectiveAISettings}
            onSaveShared={sharedTrip ? handleSaveShared : undefined}
            onBack={handleGoHome}
            onUpdateTrip={handleUpdateTrip}
            onOpenSettings={() => setSettingsOpen(true)}
            onToast={showToast}
          />
        ) : (
          <TripsHome
            trips={trips}
            templates={templates}
            onOpenTrip={(tr) => setActiveTripId(tr.id)}
            onDuplicateTemplate={handleDuplicateTemplate}
            onDeleteTrip={handleDeleteTrip}
            onCreateNew={() => setWizardOpen(true)}
            onImportTrip={handleCreatedTrip}
            onToast={showToast}
          />
        )}
      </main>

      <footer className="app-footer">
        {BRAND.appName} v{BRAND.version} · {BRAND.tagline[lang]} · OpenStreetMap, Open-Meteo &amp; Wikimedia Commons
      </footer>

      {wizardOpen && (
        <TripWizard
          aiSettings={effectiveAISettings}
          managedAi={managedAiActive}
          onCreated={handleCreatedTrip}
          onOpenSettings={() => setSettingsOpen(true)}
          onClose={() => setWizardOpen(false)}
          onToast={showToast}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={aiSettings}
          onSave={handleSaveAISettings}
          onResetDemos={handleResetDemos}
          onClose={() => setSettingsOpen(false)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="toast-host" aria-live="polite">
          <div className="toast">{toast}</div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppShell />
    </I18nProvider>
  );
}
