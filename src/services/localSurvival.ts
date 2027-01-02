/**
 * Local travel survival info (currency, offline-cached exchange rate, emergency numbers)
 * derived from trip destination/country — zero API keys required.
 */

export interface LocalSurvivalInfo {
  currencyCode: string;
  currencySymbol: string;
  fallbackRateFromEur: number; // 1 EUR = X local currency
  emergencyPolice: string;
  emergencyMedical: string;
  tippingFr: string;
  tippingEn: string;
}

const COUNTRY_PROFILES: Array<{ match: RegExp; info: LocalSurvivalInfo }> = [
  {
    match: /japon|japan|tokyo|kyoto|osaka/i,
    info: {
      currencyCode: 'JPY',
      currencySymbol: '¥',
      fallbackRateFromEur: 165,
      emergencyPolice: '110',
      emergencyMedical: '119',
      tippingFr: 'Pas de pourboire (peut être mal perçu).',
      tippingEn: 'No tipping (can be considered impolite).',
    },
  },
  {
    match: /maroc|morocco|marrakech|f[eè]s|casablanca|agadir/i,
    info: {
      currencyCode: 'MAD',
      currencySymbol: 'MAD',
      fallbackRateFromEur: 10.8,
      emergencyPolice: '19',
      emergencyMedical: '15',
      tippingFr: '5–10 % au resto, quelques dirhams pour guides/bagages.',
      tippingEn: '5–10% at restaurants, small coins for guides/porters.',
    },
  },
  {
    match: /royaume-uni|uk|united kingdom|[eé]cosse|scotland|londres|london|england|wales/i,
    info: {
      currencyCode: 'GBP',
      currencySymbol: '£',
      fallbackRateFromEur: 0.85,
      emergencyPolice: '999',
      emergencyMedical: '999',
      tippingFr: '10–12,5 % si le service n’est pas déjà inclus sur l’addition.',
      tippingEn: '10–12.5% if service charge is not already included.',
    },
  },
  {
    match: /suisse|switzerland|gen[eè]ve|zurich/i,
    info: {
      currencyCode: 'CHF',
      currencySymbol: 'CHF',
      fallbackRateFromEur: 0.94,
      emergencyPolice: '117',
      emergencyMedical: '144',
      tippingFr: 'Service inclus — arrondir de 5 % si très satisfait.',
      tippingEn: 'Service included — round up ~5% for great service.',
    },
  },
  {
    match: /[eé]tats-unis|usa|united states|new york|california|florida/i,
    info: {
      currencyCode: 'USD',
      currencySymbol: '$',
      fallbackRateFromEur: 1.08,
      emergencyPolice: '911',
      emergencyMedical: '911',
      tippingFr: '15–20 % quasi obligatoire au restaurant (hors taxes).',
      tippingEn: '15–20% standard at restaurants (pre-tax).',
    },
  },
  {
    match: /canada|qu[eé]bec|montr[eé]al|vancouver/i,
    info: {
      currencyCode: 'CAD',
      currencySymbol: 'CA$',
      fallbackRateFromEur: 1.48,
      emergencyPolice: '911',
      emergencyMedical: '911',
      tippingFr: '15–18 % au restaurant (hors taxes).',
      tippingEn: '15–18% at restaurants (pre-tax).',
    },
  },
  {
    match: /islande|iceland|reykjavik/i,
    info: {
      currencyCode: 'ISK',
      currencySymbol: 'kr',
      fallbackRateFromEur: 149,
      emergencyPolice: '112',
      emergencyMedical: '112',
      tippingFr: 'Pas de pourboire nécessaire (service inclus).',
      tippingEn: 'No tipping expected (service included).',
    },
  },
  {
    match: /tha[ïi]lande|thailand|bangkok|chiang mai/i,
    info: {
      currencyCode: 'THB',
      currencySymbol: '฿',
      fallbackRateFromEur: 37,
      emergencyPolice: '191',
      emergencyMedical: '1669',
      tippingFr: 'Facultatif (20–50 THB ou arrondir dans les petits restos).',
      tippingEn: 'Optional (20–50 THB or round up at local spots).',
    },
  },
  {
    match: /norv[eè]ge|norway|oslo|lofoten/i,
    info: {
      currencyCode: 'NOK',
      currencySymbol: 'kr',
      fallbackRateFromEur: 11.6,
      emergencyPolice: '112',
      emergencyMedical: '113',
      tippingFr: 'Service inclus (arrondir 5–10 % si excellent).',
      tippingEn: 'Service included (round up 5–10% if great).',
    },
  },
];

const DEFAULT_EU_PROFILE: LocalSurvivalInfo = {
  currencyCode: 'EUR',
  currencySymbol: '€',
  fallbackRateFromEur: 1,
  emergencyPolice: '112',
  emergencyMedical: '112',
  tippingFr: 'Service inclus — laisser 5–10 % ou arrondir si très satisfait.',
  tippingEn: 'Service included — leave 5–10% or round up if very happy.',
};

export function getLocalSurvivalInfo(destination: string, country?: string): LocalSurvivalInfo {
  const hay = `${destination} ${country || ''}`;
  const found = COUNTRY_PROFILES.find((p) => p.match.test(hay));
  return found ? found.info : DEFAULT_EU_PROFILE;
}

const RATE_CACHE_KEY = 'kora_fx_cache_v1';

export async function fetchEurRate(currencyCode: string, fallback: number): Promise<number> {
  if (currencyCode === 'EUR') return 1;
  try {
    const cachedRaw = localStorage.getItem(RATE_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw) as Record<string, { rate: number; ts: number }>;
      const hit = cached[currencyCode];
      if (hit && Date.now() - hit.ts < 24 * 60 * 60 * 1000 && Number.isFinite(hit.rate)) {
        return hit.rate;
      }
    }
  } catch {
    // ignore cache error
  }

  try {
    const res = await fetch(
      `https://api.frankfurter.app/latest?from=EUR&to=${encodeURIComponent(currencyCode)}`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) return fallback;
    const data = (await res.json()) as { rates?: Record<string, number> };
    const rate = data.rates?.[currencyCode];
    if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
      try {
        const prev = JSON.parse(localStorage.getItem(RATE_CACHE_KEY) || '{}') as Record<string, { rate: number; ts: number }>;
        prev[currencyCode] = { rate, ts: Date.now() };
        localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(prev));
      } catch {
        // ignore storage quota
      }
      return rate;
    }
  } catch {
    // offline or currency unsupported by ECB (e.g. MAD) -> use fallback
  }
  return fallback;
}
