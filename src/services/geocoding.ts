import type { GeocodedPlace, TransportMode } from '../types/trip';

function combineSignal(external?: AbortSignal, timeoutMs = 6000): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!external) return timeoutSig;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([external, timeoutSig]);
  }
  return external;
}

export async function searchPlaces(
  query: string,
  lang: 'fr' | 'en' = 'fr',
  signal?: AbortSignal,
): Promise<GeocodedPlace[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  if (signal?.aborted) return [];

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=${lang}&format=json`;
    const res = await fetch(url, { signal: combineSignal(signal, 6000) });
    if (res.ok) {
      const data = (await res.json()) as {
        results?: Array<{
          name: string;
          admin1?: string;
          country?: string;
          country_code?: string;
          latitude: number;
          longitude: number;
        }>;
      };
      if (data.results && data.results.length > 0) {
        return data.results.map((r) => ({
          name: r.name,
          admin1: r.admin1,
          country: r.country,
          countryCode: r.country_code,
          lat: r.latitude,
          lng: r.longitude,
          displayName: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
        }));
      }
    }
  } catch {
    if (signal?.aborted) return [];
    // fall through to Nominatim
  }

  if (signal?.aborted) return [];

  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(clean)}&format=json&limit=5&accept-language=${lang}`;
    const res = await fetch(url, { signal: combineSignal(signal, 6000) });
    if (res.ok) {
      const rows = (await res.json()) as Array<{
        display_name: string;
        name?: string;
        lat: string;
        lon: string;
      }>;
      return rows
        .map((r) => ({
          name: r.name || r.display_name.split(',')[0].trim(),
          lat: Number(r.lat),
          lng: Number(r.lon),
          displayName: r.display_name,
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
    }
  } catch {
    // return empty
  }

  return [];
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateSegmentMinutes(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  mode: TransportMode = 'car',
): number {
  const straightKm = haversineKm(lat1, lng1, lat2, lng2);
  if (straightKm < 0.8) return 0;

  const profiles: Record<TransportMode, { factor: number; speedKmh: number }> = {
    car: { factor: 1.35, speedKmh: 55 },
    transit: { factor: 1.45, speedKmh: 42 },
    mixed: { factor: 1.38, speedKmh: 48 },
    walking: { factor: 1.25, speedKmh: 4.5 },
  };

  const p = profiles[mode] ?? profiles.car;
  const roadKm = straightKm * p.factor;
  return Math.max(5, Math.round(((roadKm / p.speedKmh) * 60) / 5) * 5);
}

export function formatDurationMinutes(mins: number, lang: 'fr' | 'en' = 'fr'): string {
  if (mins <= 0) return lang === 'fr' ? 'Sur place' : 'On site';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

export function estimateTravelTime(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  mode: TransportMode = 'car',
  lang: 'fr' | 'en' = 'fr',
): string {
  const mins = estimateSegmentMinutes(lat1, lng1, lat2, lng2, mode);
  return formatDurationMinutes(mins, lang);
}

export function mapsSearchUrl(query: string): string {
  if (/^https?:\/\//i.test(query)) return query;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function mapsCoordsUrl(lat: number, lng: number, label?: string): string {
  const q = label ? `${lat},${lng}` : `${lat},${lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function appleMapsUrl(lat: number, lng: number, label?: string): string {
  const q = label ? `&q=${encodeURIComponent(label)}` : '';
  return `https://maps.apple.com/?ll=${lat},${lng}${q}`;
}
