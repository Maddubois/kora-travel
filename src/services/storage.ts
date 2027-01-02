import { BRAND } from '../config/brand';
import type { AISettings, Trip } from '../types/trip';

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: BRAND.defaultAiProxyUrl ? 'proxy' : 'discovery',
  proxyUrl: BRAND.defaultAiProxyUrl,
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  baseUrl: 'https://api.openai.com/v1',
};

export function loadTrips(fallbackTemplates: Trip[]): Trip[] {
  try {
    const raw = localStorage.getItem(BRAND.storageKeys.trips);
    if (!raw) {
      localStorage.setItem(BRAND.storageKeys.trips, JSON.stringify([]));
      localStorage.setItem(BRAND.storageKeys.seeded, '1');
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed as Trip[];
    }
  } catch {
    // ignore corrupted storage
  }
  void fallbackTemplates;
  return [];
}

export function saveTrips(trips: Trip[]): boolean {
  try {
    localStorage.setItem(BRAND.storageKeys.trips, JSON.stringify(trips));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveTripId(): string | null {
  try {
    return localStorage.getItem(BRAND.storageKeys.activeTripId);
  } catch {
    return null;
  }
}

export function saveActiveTripId(id: string | null): void {
  try {
    if (id) localStorage.setItem(BRAND.storageKeys.activeTripId, id);
    else localStorage.removeItem(BRAND.storageKeys.activeTripId);
  } catch {
    // ignore
  }
}

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(BRAND.storageKeys.aiSettings);
    if (!raw) return { ...DEFAULT_AI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    return {
      provider: parsed.provider ?? DEFAULT_AI_SETTINGS.provider,
      proxyUrl: parsed.proxyUrl ?? DEFAULT_AI_SETTINGS.proxyUrl,
      apiKey: parsed.apiKey ?? '',
      model: parsed.model ?? DEFAULT_AI_SETTINGS.model,
      baseUrl: parsed.baseUrl ?? DEFAULT_AI_SETTINGS.baseUrl,
    };
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export function saveAISettings(settings: AISettings): void {
  try {
    localStorage.setItem(BRAND.storageKeys.aiSettings, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(BRAND.storageKeys.theme);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(BRAND.storageKeys.theme, theme);
  } catch {
    // ignore
  }
}
