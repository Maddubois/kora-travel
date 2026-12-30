export const BRAND = {
  appName: 'Kora',
  appId: 'app.kora.travel',
  version: '1.0.0',
  tagline: {
    fr: 'Compagnon de voyage générique · Web, PWA & Mobile',
    en: 'Generic travel companion · Web, PWA & Mobile',
  },
  description: {
    fr: 'Créez, personnalisez et partagez des programmes de voyage jour par jour avec météo en direct, carte interactive et adresses locales.',
    en: 'Create, customize, and share day-by-day travel itineraries with live weather, interactive maps, and authentic local spots.',
  },
  defaultAiProxyUrl: (import.meta.env.VITE_AI_API_URL as string | undefined) || '',
  storageKeys: {
    trips: 'kora_trips_v1',
    activeTripId: 'kora_active_trip_v1',
    aiSettings: 'kora_ai_settings_v1',
    theme: 'kora_theme_v1',
    lang: 'kora_lang_v1',
    seeded: 'kora_seeded_v1',
  },
} as const;

export function resolveManagedAiProxyUrl(): string {
  if (BRAND.defaultAiProxyUrl) return BRAND.defaultAiProxyUrl;
  if (typeof window === 'undefined') return 'https://kora-travel.vercel.app/api/ai';
  const host = window.location.hostname.toLowerCase();
  if (host.endsWith('.vercel.app') || (!host.endsWith('github.io') && host !== 'localhost' && host !== '127.0.0.1')) {
    return `${window.location.origin}/api/ai`;
  }
  return 'https://kora-travel.vercel.app/api/ai';
}
