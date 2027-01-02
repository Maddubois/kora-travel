import type { BaseAccommodation, DayWeather, TripDay } from '../types/trip';

interface WmoInfo {
  icon: string;
  fr: string;
  en: string;
}

const WMO_MAP: Record<number, WmoInfo> = {
  0: { icon: '☀️', fr: 'Ciel dégagé', en: 'Clear sky' },
  1: { icon: '🌤️', fr: 'Plutôt dégagé', en: 'Mainly clear' },
  2: { icon: '⛅', fr: 'Partiellement nuageux', en: 'Partly cloudy' },
  3: { icon: '☁️', fr: 'Couvert', en: 'Overcast' },
  45: { icon: '🌫️', fr: 'Brouillard', en: 'Foggy' },
  48: { icon: '🌫️', fr: 'Brouillard givrant', en: 'Rime fog' },
  51: { icon: '🌦️', fr: 'Bruine légère', en: 'Light drizzle' },
  53: { icon: '🌦️', fr: 'Bruine', en: 'Drizzle' },
  55: { icon: '🌧️', fr: 'Bruine dense', en: 'Dense drizzle' },
  61: { icon: '🌦️', fr: 'Pluie légère', en: 'Light rain' },
  63: { icon: '🌧️', fr: 'Pluie modérée', en: 'Moderate rain' },
  65: { icon: '🌧️', fr: 'Forte pluie', en: 'Heavy rain' },
  71: { icon: '🌨️', fr: 'Neige légère', en: 'Light snow' },
  73: { icon: '❄️', fr: 'Neige', en: 'Snow' },
  75: { icon: '❄️', fr: 'Forte neige', en: 'Heavy snow' },
  80: { icon: '🌦️', fr: 'Averses éparses', en: 'Rain showers' },
  81: { icon: '🌧️', fr: 'Averses modérées', en: 'Showers' },
  82: { icon: '⛈️', fr: 'Fortes averses', en: 'Heavy showers' },
  95: { icon: '⛈️', fr: 'Orage', en: 'Thunderstorm' },
};

function decodeWmo(code: number, lang: 'fr' | 'en'): { icon: string; summary: string } {
  const entry = WMO_MAP[code] ?? (code >= 60 ? WMO_MAP[61] : code >= 50 ? WMO_MAP[51] : WMO_MAP[2]);
  return { icon: entry.icon, summary: lang === 'fr' ? entry.fr : entry.en };
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function clampLeapDay(isoDate: string): string {
  return isoDate.endsWith('-02-29') ? `${isoDate.slice(0, 5)}02-28` : isoDate;
}

function shiftYearIso(isoDate: string, yearDelta: number): string {
  const safe = clampLeapDay(isoDate);
  const d = new Date(`${safe}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + yearDelta);
  return d.toISOString().slice(0, 10);
}

interface DailyWeatherEntry {
  icon: string;
  tempMax: number;
  tempMin: number;
  precipProb: number;
  summary: string;
  isSeasonalAverage: boolean;
}

interface DailyWeatherMap {
  [isoDate: string]: DailyWeatherEntry;
}

interface OpenMeteoResponse {
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max?: number[];
    precipitation_sum?: number[];
  };
}

async function fetchOpenMeteoRange(
  apiBase: string,
  lat: number,
  lng: number,
  queryStart: string,
  queryEnd: string,
  precipField: string,
): Promise<OpenMeteoResponse> {
  const url = `${apiBase}?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&daily=weather_code,temperature_2m_max,temperature_2m_min,${precipField}&timezone=auto&start_date=${queryStart}&end_date=${queryEnd}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }
  return (await res.json()) as OpenMeteoResponse;
}

function parseDailyEntry(
  data: NonNullable<OpenMeteoResponse['daily']>,
  idx: number,
  lang: 'fr' | 'en',
  isSeasonalAverage: boolean,
): DailyWeatherEntry {
  const wmo = decodeWmo(data.weather_code[idx] ?? 2, lang);
  const tMax = Math.round(data.temperature_2m_max[idx] ?? 18);
  const tMin = Math.round(data.temperature_2m_min[idx] ?? 12);
  let precipProb = 20;
  if (data.precipitation_probability_max) {
    precipProb = Math.round(data.precipitation_probability_max[idx] ?? 0);
  } else if (data.precipitation_sum) {
    const mm = data.precipitation_sum[idx] ?? 0;
    precipProb = mm >= 8 ? 80 : mm >= 3 ? 55 : mm >= 0.5 ? 30 : 10;
  }
  return {
    icon: wmo.icon,
    tempMax: tMax,
    tempMin: tMin,
    precipProb,
    summary: wmo.summary,
    isSeasonalAverage,
  };
}

async function fetchBaseDailyWeather(
  lat: number,
  lng: number,
  dates: string[],
  lang: 'fr' | 'en',
): Promise<DailyWeatherMap> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return {};
  }

  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  const todayIso = new Date().toISOString().slice(0, 10);
  const maxForecastIso = addDaysIso(todayIso, 15);
  const map: DailyWeatherMap = {};

  // 1. Live forecast for any portion overlapping [todayIso, maxForecastIso] (covers in-progress & upcoming trips)
  const liveStart = startDate > todayIso ? startDate : todayIso;
  const liveEnd = endDate < maxForecastIso ? endDate : maxForecastIso;
  let fetchedAny = false;

  if (liveStart <= liveEnd) {
    const data = await fetchOpenMeteoRange(
      'https://api.open-meteo.com/v1/forecast',
      lat,
      lng,
      liveStart,
      liveEnd,
      'precipitation_probability_max',
    );
    if (data.daily) {
      fetchedAny = true;
      for (let i = 0; i < data.daily.time.length; i++) {
        map[data.daily.time[i]] = parseDailyEntry(data.daily, i, lang, false);
      }
    }
  }

  // 2. Seasonal archive baseline for any remaining dates outside live forecast window
  const missingDates = dates.filter((d) => !map[d]);
  if (missingDates.length > 0) {
    const cutoff = addDaysIso(todayIso, -5);
    const missStart = missingDates[0];
    const missEnd = missingDates[missingDates.length - 1];
    let shift = -1;
    let queryStart = shiftYearIso(missStart, shift);
    let queryEnd = shiftYearIso(missEnd, shift);
    while (queryEnd > cutoff && shift > -10) {
      shift -= 1;
      queryStart = shiftYearIso(missStart, shift);
      queryEnd = shiftYearIso(missEnd, shift);
    }

    const data = await fetchOpenMeteoRange(
      'https://archive-api.open-meteo.com/v1/archive',
      lat,
      lng,
      queryStart,
      queryEnd,
      'precipitation_sum',
    );
    if (data.daily) {
      fetchedAny = true;
      const byMonthDay = new Map<string, DailyWeatherEntry>();
      for (let i = 0; i < data.daily.time.length; i++) {
        const md = data.daily.time[i].slice(5); // MM-DD
        byMonthDay.set(md, parseDailyEntry(data.daily, i, lang, true));
      }
      for (const target of missingDates) {
        const md = clampLeapDay(target).slice(5);
        const match = byMonthDay.get(md);
        if (match) {
          map[target] = match;
        }
      }
    }
  }

  if (!fetchedAny) {
    throw new Error('No weather data returned');
  }

  return map;
}

export async function fetchTripWeather(
  bases: BaseAccommodation[],
  days: TripDay[],
  lang: 'fr' | 'en' = 'fr',
): Promise<TripDay[]> {
  if (!bases.length || !days.length) return days;

  const sortedDates = Array.from(new Set(days.map((d) => d.date).filter(Boolean))).sort();
  if (!sortedDates.length) return days;

  let succeededBases = 0;
  const baseWeatherResults = await Promise.all(
    bases.map(async (b) => {
      try {
        const w = await fetchBaseDailyWeather(b.lat, b.lng, sortedDates, lang);
        if (Object.keys(w).length > 0) succeededBases += 1;
        return [b.id, w] as const;
      } catch {
        return [b.id, {} as DailyWeatherMap] as const;
      }
    }),
  );

  if (succeededBases === 0) {
    throw new Error('Unable to fetch weather for any base');
  }

  const byBaseId = new Map<string, DailyWeatherMap>(baseWeatherResults);
  const fallbackBaseId = bases[0].id;

  return days.map((day) => {
    const primaryMap = byBaseId.get(day.baseId) ?? byBaseId.get(fallbackBaseId);
    const primary = primaryMap?.[day.date];
    if (!primary) return day;

    const byBase: NonNullable<DayWeather['byBase']> = {};
    for (const b of bases) {
      const entry = byBaseId.get(b.id)?.[day.date];
      if (entry) {
        byBase[b.id] = {
          icon: entry.icon,
          tempMax: entry.tempMax,
          tempMin: entry.tempMin,
          precipProb: entry.precipProb,
          summary: entry.summary,
        };
      }
    }

    return {
      ...day,
      weather: {
        icon: primary.icon,
        tempMax: primary.tempMax,
        tempMin: primary.tempMin,
        precipProb: primary.precipProb,
        summary: primary.summary,
        isSeasonalAverage: primary.isSeasonalAverage,
        byBase,
      },
    };
  });
}
