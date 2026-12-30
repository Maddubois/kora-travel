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

function shiftYearIso(isoDate: string, yearDelta: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + yearDelta);
  return d.toISOString().slice(0, 10);
}

interface DailyWeatherMap {
  [isoDate: string]: {
    icon: string;
    tempMax: number;
    tempMin: number;
    precipProb: number;
    summary: string;
    isSeasonalAverage: boolean;
  };
}

async function fetchBaseDailyWeather(
  lat: number,
  lng: number,
  startDate: string,
  endDate: string,
  lang: 'fr' | 'en',
): Promise<DailyWeatherMap> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const maxForecastIso = addDaysIso(todayIso, 15);
  const useForecast = startDate >= todayIso && endDate <= maxForecastIso;

  let queryStart = startDate;
  let queryEnd = endDate;
  let isSeasonalAverage = false;
  let apiBase = 'https://api.open-meteo.com/v1/forecast';
  let precipField = 'precipitation_probability_max';

  if (!useForecast) {
    // Shift into prior completed year for reliable seasonal baseline
    const lastYearStart = shiftYearIso(startDate, -1);
    const lastYearEnd = shiftYearIso(endDate, -1);
    const cutoff = addDaysIso(todayIso, -5);
    if (lastYearEnd <= cutoff) {
      queryStart = lastYearStart;
      queryEnd = lastYearEnd;
    } else {
      queryStart = shiftYearIso(startDate, -2);
      queryEnd = shiftYearIso(endDate, -2);
    }
    apiBase = 'https://archive-api.open-meteo.com/v1/archive';
    precipField = 'precipitation_sum';
    isSeasonalAverage = true;
  }

  const url = `${apiBase}?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&daily=weather_code,temperature_2m_max,temperature_2m_min,${precipField}&timezone=auto&start_date=${queryStart}&end_date=${queryEnd}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    daily?: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_probability_max?: number[];
      precipitation_sum?: number[];
    };
  };

  const map: DailyWeatherMap = {};
  if (!data.daily) return map;

  const times = data.daily.time;
  for (let i = 0; i < times.length; i++) {
    const targetDate = addDaysIso(startDate, i);
    const wmo = decodeWmo(data.daily.weather_code[i] ?? 2, lang);
    const tMax = Math.round(data.daily.temperature_2m_max[i] ?? 18);
    const tMin = Math.round(data.daily.temperature_2m_min[i] ?? 12);
    let precipProb = 20;
    if (data.daily.precipitation_probability_max) {
      precipProb = Math.round(data.daily.precipitation_probability_max[i] ?? 0);
    } else if (data.daily.precipitation_sum) {
      const mm = data.daily.precipitation_sum[i] ?? 0;
      precipProb = mm >= 8 ? 80 : mm >= 3 ? 55 : mm >= 0.5 ? 30 : 10;
    }

    map[targetDate] = {
      icon: wmo.icon,
      tempMax: tMax,
      tempMin: tMin,
      precipProb,
      summary: wmo.summary,
      isSeasonalAverage,
    };
  }

  return map;
}

export async function fetchTripWeather(
  bases: BaseAccommodation[],
  days: TripDay[],
  lang: 'fr' | 'en' = 'fr',
): Promise<TripDay[]> {
  if (!bases.length || !days.length) return days;

  const sortedDates = [...days].map((d) => d.date).filter(Boolean).sort();
  if (!sortedDates.length) return days;
  const startDate = sortedDates[0];
  const endDate = sortedDates[sortedDates.length - 1];

  const baseWeatherResults = await Promise.all(
    bases.map(async (b) => {
      try {
        const w = await fetchBaseDailyWeather(b.lat, b.lng, startDate, endDate, lang);
        return [b.id, w] as const;
      } catch {
        return [b.id, {} as DailyWeatherMap] as const;
      }
    }),
  );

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
