import type {
  BaseAccommodation,
  ChecklistItem,
  CulturalEvent,
  DayMeal,
  HighlightItem,
  MapPoint,
  MissedClassic,
  PracticalTip,
  QuickLink,
  Restaurant,
  Trip,
  TripDay,
  WizardInput,
} from '../types/trip';
import { uid } from '../types/trip';
import { estimateTravelTime, mapsSearchUrl, searchPlaces } from './geocoding';
import { fetchTripWeather } from './weather';
import { findBestPhoto } from './media';

const BASE_COLORS = ['#e06236', '#14665c', '#2b6cb0', '#b7791f', '#805ad5'];

interface DiscoveredPOI {
  title: string;
  lat: number;
  lng: number;
  extract: string;
  imageUrl?: string;
  score: number;
}

const EXCLUDE_TITLE =
  /\b(gare|station|airport|aéroport|aeroport|mairie|commune|canton|arrondissement|département|district|county|football|soccer|stadium|stade|cemetery|cimetière|hospital|hôpital|university|université|school|école|lycée|highway|autoroute|bridge|pont\s+autoroutier)\b/i;

function scorePoi(title: string, extract: string, interests: string[]): number {
  const hay = `${title} ${extract}`.toLowerCase();
  let score = 10;
  if (extract.length > 80) score += 8;
  if (interests.includes('nature') || interests.includes('hiking')) {
    if (/(parc|park|mont|peak|pic|lac|lake|cascade|waterfall|gorge|vallée|valley|forêt|forest|col\b|réserve|reserve|canyon|falaises|cliffs|sentier|trail)/.test(hay)) {
      score += 18;
    }
  }
  if (interests.includes('beaches')) {
    if (/(plage|beach|baie|bay|crique|cove|calanque|lagon|lagoon|île|island|cap\b|cape|côte|coast)/.test(hay)) {
      score += 18;
    }
  }
  if (interests.includes('culture')) {
    if (/(château|castle|abbaye|abbey|cathédrale|cathedral|musée|museum|citadelle|palais|palace|temple|shrine|monument|village|vieille ville|old town)/.test(hay)) {
      score += 16;
    }
  }
  if (interests.includes('avoidCities')) {
    if (/(métropole|centre-ville|downtown|shopping|quartier d'affaires)/.test(hay)) {
      score -= 10;
    }
  }
  return score;
}

async function discoverPoisNearBase(
  baseName: string,
  destination: string,
  lat: number,
  lng: number,
  lang: 'fr' | 'en',
  interests: string[],
): Promise<DiscoveredPOI[]> {
  const wikiHost = `https://${lang}.wikipedia.org/w/api.php`;
  const pageIds = new Set<number>();

  // 1) GeoSearch around base (18km radius for rich natural & cultural spots)
  try {
    const geoParams = new URLSearchParams({
      action: 'query',
      list: 'geosearch',
      gscoord: `${lat}|${lng}`,
      gsradius: '18000',
      gslimit: '30',
      format: 'json',
      origin: '*',
    });
    const res = await fetch(`${wikiHost}?${geoParams.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as {
        query?: { geosearch?: Array<{ pageid: number; title: string }> };
      };
      for (const g of data.query?.geosearch ?? []) {
        if (!EXCLUDE_TITLE.test(g.title)) pageIds.add(g.pageid);
      }
    }
  } catch {
    // ignore
  }

  // 2) Supplement with text search targeting destination + interests
  if (pageIds.size < 14) {
    try {
      const focusWord = interests.includes('hiking') || interests.includes('nature')
        ? lang === 'fr' ? 'nature randonnée paysage' : 'nature landscape hike'
        : interests.includes('beaches')
          ? lang === 'fr' ? 'plage côte baie' : 'beach coast bay'
          : lang === 'fr' ? 'à voir tourisme' : 'attractions sights';
      const searchParams = new URLSearchParams({
        action: 'query',
        list: 'search',
        srsearch: `${baseName} ${destination} ${focusWord}`,
        srlimit: '15',
        format: 'json',
        origin: '*',
      });
      const res = await fetch(`${wikiHost}?${searchParams.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          query?: { search?: Array<{ pageid: number; title: string }> };
        };
        for (const s of data.query?.search ?? []) {
          if (!EXCLUDE_TITLE.test(s.title)) pageIds.add(s.pageid);
        }
      }
    } catch {
      // ignore
    }
  }

  if (pageIds.size === 0) return [];

  // 3) Batch-fetch extracts, coordinates & thumbnails (filter out exact destination name)
  const destLower = destination.trim().toLowerCase();
  const baseLower = baseName.trim().toLowerCase();
  const idsList = Array.from(pageIds).slice(0, 40);
  try {
    const detParams = new URLSearchParams({
      action: 'query',
      pageids: idsList.join('|'),
      prop: 'coordinates|pageimages|extracts',
      exintro: '1',
      explaintext: '1',
      exsentences: '2',
      pithumbsize: '1000',
      format: 'json',
      origin: '*',
    });
    const res = await fetch(`${wikiHost}?${detParams.toString()}`);
    if (!res.ok) return [];

    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title: string;
            extract?: string;
            coordinates?: Array<{ lat: number; lon: number }>;
            thumbnail?: { source: string; width?: number; height?: number };
          }
        >;
      };
    };

    const items: DiscoveredPOI[] = [];
    for (const p of Object.values(data.query?.pages ?? {})) {
      if (!p.title || EXCLUDE_TITLE.test(p.title)) continue;
      const tLow = p.title.trim().toLowerCase();
      if (tLow === destLower || tLow === baseLower) continue;
      const coord = p.coordinates?.[0];
      if (!coord) continue;
      const extract = (p.extract ?? '').trim();
      if (extract.length < 30) continue;

      const thumb = p.thumbnail?.source;
      const score = scorePoi(p.title, extract, interests) + (thumb ? 10 : 0);
      items.push({
        title: p.title,
        lat: coord.lat,
        lng: coord.lon,
        extract,
        imageUrl: thumb,
        score,
      });
    }

    return items.sort((a, b) => b.score - a.score);
  } catch {
    return [];
  }
}

export function enumerateDates(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  const start = new Date(`${startIso}T12:00:00Z`);
  const end = new Date(`${endIso}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [startIso];
  }
  const cur = new Date(start);
  let safety = 0;
  while (cur <= end && safety < 21) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    safety++;
  }
  return out;
}

function formatDayLabels(isoDate: string, lang: 'fr' | 'en'): { shortLabel: string; fullLabel: string } {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return { shortLabel: isoDate, fullLabel: isoDate };
  const locale = lang === 'fr' ? 'fr-FR' : 'en-US';
  const wdShort = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d).replace('.', '');
  const dayNum = d.getUTCDate();
  const fullRaw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  return {
    shortLabel: `${wdShort.charAt(0).toUpperCase()}${wdShort.slice(1)}. ${dayNum}`,
    fullLabel: `${fullRaw.charAt(0).toUpperCase()}${fullRaw.slice(1)}`,
  };
}

export function computeDateRangeLabel(startIso: string, endIso: string, lang: 'fr' | 'en'): string {
  const locale = lang === 'fr' ? 'fr-FR' : 'en-US';
  const s = new Date(`${startIso}T12:00:00Z`);
  const e = new Date(`${endIso}T12:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} – ${endIso}`;
  }
  const sFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(s);
  const eFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(e);
  return `${sFmt} – ${eFmt}`;
}

export function assignBaseForDate(isoDate: string, bases: BaseAccommodation[]): BaseAccommodation {
  if (bases.length === 0) {
    return { id: 'base-fallback', name: '', areaLabel: '', checkIn: isoDate, checkOut: isoDate, lat: 0, lng: 0 };
  }
  for (const b of bases) {
    if (b.checkIn && b.checkOut && isoDate >= b.checkIn && isoDate < b.checkOut) {
      return b;
    }
  }
  for (const b of bases) {
    if (b.checkIn && b.checkOut && isoDate >= b.checkIn && isoDate <= b.checkOut) {
      return b;
    }
  }
  if (bases[0].checkIn && isoDate < bases[0].checkIn) {
    return bases[0];
  }
  return bases[bases.length - 1];
}

export function buildTravelTimeMatrix(
  points: MapPoint[],
  bases: BaseAccommodation[],
  mode: Trip['transportMode'],
  lang: 'fr' | 'en',
): MapPoint[] {
  return points.map((pt) => {
    const travelTimes: Record<string, string> = {};
    for (const b of bases) {
      travelTimes[b.id] = estimateTravelTime(b.lat, b.lng, pt.lat, pt.lng, mode, lang);
    }
    return { ...pt, travelTimes };
  });
}

function sqDist(a: MapPoint, b: MapPoint): number {
  const dLat = a.lat - b.lat;
  const dLng = (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return dLat * dLat + dLng * dLng;
}

/**
 * Reorders intermediate stops within each day's route [base, s1, s2, ..., base]
 * using nearest-neighbor + 2-opt to strictly minimize total daily travel time.
 */
export function optimizeDayRoutes(
  dayRoutes: Record<string, string[]>,
  mapPoints: MapPoint[],
): Record<string, string[]> {
  const ptMap = new Map(mapPoints.map((p) => [p.id, p]));
  const optimized: Record<string, string[]> = {};

  for (const [dayId, route] of Object.entries(dayRoutes)) {
    if (route.length <= 3) {
      optimized[dayId] = route;
      continue;
    }
    const startId = route[0];
    const endId = route[route.length - 1];
    const startPt = ptMap.get(startId);
    const endPt = ptMap.get(endId);
    const middleIds = route.slice(1, -1).filter((id) => ptMap.has(id));
    if (!startPt || !endPt || middleIds.length <= 1) {
      optimized[dayId] = route;
      continue;
    }

    // 1. Greedy nearest-neighbor from startPt
    const remaining = [...middleIds];
    const ordered: string[] = [];
    let cur = startPt;
    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const cand = ptMap.get(remaining[i])!;
        const d = sqDist(cur, cand);
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      const nextId = remaining.splice(bestIdx, 1)[0];
      ordered.push(nextId);
      cur = ptMap.get(nextId)!;
    }

    // 2. 2-opt local refinement on the full loop [startPt, ...ordered, endPt]
    const pathCost = (seq: string[]) => {
      let sum = Math.sqrt(sqDist(startPt, ptMap.get(seq[0])!));
      for (let i = 0; i < seq.length - 1; i++) {
        sum += Math.sqrt(sqDist(ptMap.get(seq[i])!, ptMap.get(seq[i + 1])!));
      }
      sum += Math.sqrt(sqDist(ptMap.get(seq[seq.length - 1])!, endPt));
      return sum;
    };

    let improved = true;
    let guard = 0;
    while (improved && guard < 20) {
      improved = false;
      guard++;
      let bestCost = pathCost(ordered);
      for (let i = 0; i < ordered.length - 1; i++) {
        for (let j = i + 1; j < ordered.length; j++) {
          const candidate = [
            ...ordered.slice(0, i),
            ...ordered.slice(i, j + 1).reverse(),
            ...ordered.slice(j + 1),
          ];
          const c = pathCost(candidate);
          if (c + 1e-9 < bestCost) {
            ordered.splice(0, ordered.length, ...candidate);
            bestCost = c;
            improved = true;
          }
        }
      }
    }

    optimized[dayId] = [startId, ...ordered, endId];
  }

  return optimized;
}

export function createBlankTrip(input: WizardInput, bases: BaseAccommodation[]): Trip {
  const dates = enumerateDates(input.startDate, input.endDate);
  const now = new Date().toISOString();
  const days: TripDay[] = dates.map((iso, idx) => {
    const base = assignBaseForDate(iso, bases);
    const { shortLabel, fullLabel } = formatDayLabels(iso, input.lang);
    return {
      id: `day-${idx + 1}`,
      date: iso,
      shortLabel,
      fullLabel,
      baseId: base.id,
      baseName: base.name,
      title: input.lang === 'fr' ? `Journée à ${base.name}` : `Day in ${base.name}`,
      slots: [],
      meals: [],
      backups: [],
    };
  });

  const basePoints: MapPoint[] = bases.map((b) => ({
    id: b.id,
    name: b.name,
    type: 'base',
    lat: b.lat,
    lng: b.lng,
    description: b.areaLabel || b.name,
    mapsQuery: b.mapsQuery || `${b.name} ${input.destination}`,
  }));

  return {
    id: uid('trip'),
    title: input.title.trim() || input.destination,
    destination: input.destination,
    country: input.country,
    subtitle: input.lang === 'fr'
      ? `Voyage personnalisé · ${days.length} jours · ${bases.length} base(s)`
      : `Custom trip · ${days.length} days · ${bases.length} base(s)`,
    dateRangeLabel: computeDateRangeLabel(input.startDate, input.endDate, input.lang),
    startDate: input.startDate,
    endDate: input.endDate,
    transportMode: input.transportMode,
    pace: input.pace,
    heroImageUrl: '',
    bases,
    days,
    dayRoutes: {},
    mapPoints: buildTravelTimeMatrix(basePoints, bases, input.transportMode, input.lang),
    restaurants: [],
    culturalEvents: [],
    highlights: [],
    missedClassics: [],
    checklist: [],
    quickLinks: [
      {
        id: uid('ql'),
        label: input.lang === 'fr' ? '🗺️ Ouvrir Maps' : '🗺️ Open Maps',
        url: mapsSearchUrl(`${input.destination} ${input.country}`.trim()),
        style: 'primary',
      },
    ],
    practicalTips: [],
    createdAt: now,
    updatedAt: now,
  };
}

export async function generateDiscoveryTrip(
  input: WizardInput,
  onProgress?: (labelKey: string) => void,
): Promise<Trip> {
  const { lang } = input;
  onProgress?.('progressGeocode');

  // 1) Resolve destination & bases coordinates
  const destGeo = (await searchPlaces(`${input.destination} ${input.country}`.trim(), lang))[0]
    ?? (await searchPlaces(input.destination, lang))[0];

  const rawBases = input.bases.filter((b) => b.name.trim().length > 0);
  const resolvedBases: BaseAccommodation[] = [];
  for (let i = 0; i < rawBases.length; i++) {
    const raw = rawBases[i];
    let lat = raw.lat;
    let lng = raw.lng;
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) {
      const hit = (await searchPlaces(`${raw.name} ${input.destination}`.trim(), lang))[0]
        ?? (await searchPlaces(raw.name, lang))[0];
      lat = hit?.lat ?? destGeo?.lat ?? 46.2;
      lng = hit?.lng ?? destGeo?.lng ?? 2.2;
    }
    resolvedBases.push({
      id: raw.id || uid('base'),
      name: raw.name.trim() || input.destination,
      areaLabel: raw.areaLabel.trim() || input.destination,
      checkIn: raw.checkIn || input.startDate,
      checkOut: raw.checkOut || input.endDate,
      lat,
      lng,
      color: BASE_COLORS[i % BASE_COLORS.length],
      privateAddress: raw.privateAddress?.trim() || undefined,
      bookingRef: raw.bookingRef?.trim() || undefined,
      mapsQuery: `${raw.name} ${input.destination}`.trim(),
    });
  }
  if (resolvedBases.length === 0) {
    resolvedBases.push({
      id: uid('base'),
      name: input.destination,
      areaLabel: input.country || input.destination,
      checkIn: input.startDate,
      checkOut: input.endDate,
      lat: destGeo?.lat ?? 46.2,
      lng: destGeo?.lng ?? 2.2,
      color: BASE_COLORS[0],
      mapsQuery: `${input.destination} ${input.country}`.trim(),
    });
  }

  // 2) Discover real Wikipedia POIs around each base
  onProgress?.('progressDiscover');
  const poisByBase = new Map<string, DiscoveredPOI[]>();
  const usedTitles = new Set<string>();

  for (const base of resolvedBases) {
    const pois = await discoverPoisNearBase(base.name, input.destination, base.lat, base.lng, lang, input.interests);
    const fresh = pois.filter((p) => !usedTitles.has(p.title.toLowerCase()));
    fresh.forEach((p) => usedTitles.add(p.title.toLowerCase()));
    poisByBase.set(base.id, fresh);
  }

  // 3) Fetch hero photo + fallback photos via Wikimedia Commons
  onProgress?.('progressPhotos');
  const heroPhoto = await findBestPhoto(
    `${input.destination} landscape`,
    `${input.destination} ${input.country}`,
  );

  // 4) Build days
  const dates = enumerateDates(input.startDate, input.endDate);
  const periodLabels =
    lang === 'fr'
      ? ['Matin', 'Après-midi', 'Fin de journée']
      : ['Morning', 'Afternoon', 'Late afternoon'];

  const poiCursorByBase = new Map<string, number>();
  const dayRoutes: Record<string, string[]> = {};
  const mapPoints: MapPoint[] = resolvedBases.map((b) => ({
    id: b.id,
    name: `${lang === 'fr' ? 'Base' : 'Base'}: ${b.name}`,
    type: 'base',
    lat: b.lat,
    lng: b.lng,
    description: `${b.areaLabel} (${b.checkIn} → ${b.checkOut})`,
    mapsQuery: b.mapsQuery,
  }));

  const highlights: HighlightItem[] = [];
  const backupsPool: Array<{ poi: DiscoveredPOI; dayId: string }> = [];

  const days: TripDay[] = dates.map((iso, idx) => {
    const base = assignBaseForDate(iso, resolvedBases);
    const { shortLabel, fullLabel } = formatDayLabels(iso, lang);
    const dayId = `day-${idx + 1}`;
    const pool = poisByBase.get(base.id) ?? [];
    let cursor = poiCursorByBase.get(base.id) ?? 0;

    const slotsForThisDay =
      input.pace === 'relaxed'
        ? 1
        : input.pace === 'active'
          ? 3
          : input.pace === 'mixed'
            ? idx % 2 === 0
              ? 2
              : 1
            : 2;
    const chosen: DiscoveredPOI[] = [];
    for (let s = 0; s < slotsForThisDay; s++) {
      if (cursor < pool.length) {
        chosen.push(pool[cursor]);
        cursor++;
      }
    }
    poiCursorByBase.set(base.id, cursor);

    const slots = chosen.map((p, sIdx) => {
      const pointId = uid('pt');
      mapPoints.push({
        id: pointId,
        name: p.title,
        type: 'stop',
        dayId,
        lat: p.lat,
        lng: p.lng,
        description: p.extract,
        mapsQuery: `${p.title} ${input.destination}`,
      });
      if (!dayRoutes[dayId]) dayRoutes[dayId] = [base.id];
      dayRoutes[dayId].push(pointId);

      if (highlights.length < 8 && p.imageUrl) {
        highlights.push({
          id: uid('hl'),
          title: p.title,
          dayLabel: shortLabel,
          tag: base.name,
          duration: sIdx === 0 ? '2h–3h' : '1h30–2h',
          imageUrl: p.imageUrl,
          description: p.extract,
        });
      }

      return {
        id: uid('slot'),
        period: periodLabels[sIdx] ?? periodLabels[1],
        title: p.title,
        duration: sIdx === 0 ? '2h–3h' : '1h30–2h',
        description: p.extract,
        mapsQuery: `${p.title} ${input.destination}`,
      };
    });

    if (dayRoutes[dayId]) {
      dayRoutes[dayId].push(base.id);
    }

    const dayImage = chosen.find((p) => p.imageUrl)?.imageUrl || heroPhoto?.thumbUrl || '';
    const dayCaption = chosen.find((p) => p.imageUrl)?.title || heroPhoto?.caption || '';

    const meals: DayMeal[] = [
      {
        id: uid('meal'),
        type: lang === 'fr' ? 'Midi' : 'Lunch',
        name: lang === 'fr'
          ? `Adresses locales autour de ${chosen[0]?.title || base.name}`
          : `Authentic lunch near ${chosen[0]?.title || base.name}`,
        description: lang === 'fr'
          ? 'Recherche pré-filtrée des restaurants locaux bien notés à proximité (modifiez librement).'
          : 'Quick local search for well-rated traditional restaurants nearby (editable).',
        mapsQuery: lang === 'fr'
          ? `restaurant traditionnel local ${chosen[0]?.title || base.name} ${input.destination}`
          : `authentic local restaurant ${chosen[0]?.title || base.name} ${input.destination}`,
      },
      {
        id: uid('meal'),
        type: lang === 'fr' ? 'Soir' : 'Dinner',
        name: lang === 'fr'
          ? `Dîner authentique à ${base.name}`
          : `Local dinner in ${base.name}`,
        description: lang === 'fr'
          ? 'Table conviviale près de votre hébergement — cliquez sur GPS pour comparer les meilleurs avis.'
          : 'Cozy neighborhood table near your base — tap GPS to check top local reviews.',
        mapsQuery: lang === 'fr'
          ? `restaurant typique ${base.name} ${input.country}`
          : `traditional restaurant ${base.name} ${input.country}`,
      },
    ];

    const extra = pool[cursor];
    const backups = extra
      ? [
          {
            id: uid('bk'),
            title: extra.title,
            description: extra.extract,
            mapsQuery: `${extra.title} ${input.destination}`,
          },
        ]
      : [];
    if (extra) {
      backupsPool.push({ poi: extra, dayId });
      poiCursorByBase.set(base.id, cursor + 1);
    }

    const dayTitle = chosen.length > 0
      ? chosen.map((c) => c.title).slice(0, 2).join(' & ')
      : lang === 'fr'
        ? `Exploration libre autour de ${base.name}`
        : `Free exploration around ${base.name}`;

    return {
      id: dayId,
      date: iso,
      shortLabel,
      fullLabel,
      baseId: base.id,
      baseName: base.name,
      title: dayTitle,
      imageUrl: dayImage,
      imageCaption: dayCaption,
      slots,
      meals,
      backups,
    };
  });

  // 5) Remaining POIs become Missed Classics + backup pins
  const missedClassics: MissedClassic[] = [];
  for (const base of resolvedBases) {
    const pool = poisByBase.get(base.id) ?? [];
    const cursor = poiCursorByBase.get(base.id) ?? 0;
    const leftover = pool.slice(cursor, cursor + 3);
    for (const p of leftover) {
      if (missedClassics.length >= 6) break;
      missedClassics.push({
        id: uid('mc'),
        title: p.title,
        verdict: lang === 'fr' ? 'Alternative / option' : 'Alternative / optional',
        imageUrl: p.imageUrl || heroPhoto?.thumbUrl,
        why: p.extract,
        swap: lang === 'fr'
          ? `Facile à ajouter depuis ${base.name} si la météo ou vos envies changent.`
          : `Easy add-on from ${base.name} if weather or plans shift.`,
      });
      mapPoints.push({
        id: uid('pt'),
        name: `${lang === 'fr' ? 'Option' : 'Backup'}: ${p.title}`,
        type: 'backup',
        lat: p.lat,
        lng: p.lng,
        description: p.extract,
        mapsQuery: `${p.title} ${input.destination}`,
      });
    }
  }

  // 6) Restaurants discovery cards per base
  const restaurants: Restaurant[] = resolvedBases.flatMap((b) => [
    {
      id: uid('res'),
      name: lang === 'fr' ? `Meilleurs restos locaux · ${b.name}` : `Top local dining · ${b.name}`,
      area: b.name,
      meal: 'both',
      price: '€€',
      specialty: lang === 'fr' ? 'Cuisine régionale & spécialités' : 'Regional cuisine & specialties',
      note: lang === 'fr'
        ? 'Ouvrez Google Maps pour repérer les adresses familiales notées 4,6★+ hors des zones touristiques. Ajoutez ensuite vos favoris ici !'
        : 'Open Google Maps to find family-run 4.6★+ spots away from tourist hubs. Save your favorites right here!',
      mapsQuery: lang === 'fr'
        ? `restaurant traditionnel local ${b.name} ${input.country}`
        : `authentic local restaurant ${b.name} ${input.country}`,
    },
    {
      id: uid('res'),
      name: lang === 'fr' ? `Marchés & cafés · ${b.name}` : `Markets & cafés · ${b.name}`,
      area: b.name,
      meal: 'midi',
      price: '€',
      specialty: lang === 'fr' ? 'Pique-niques, produits locaux & pauses' : 'Picnics, local produce & coffee',
      note: lang === 'fr'
        ? 'Pratique avant une balade ou une journée nature.'
        : 'Handy before a hike or scenic drive.',
      mapsQuery: `bakery market cafe ${b.name} ${input.country}`,
    },
  ]);

  // 7) Starter cultural events
  const culturalEvents: CulturalEvent[] = [
    {
      id: uid('ce'),
      when: computeDateRangeLabel(input.startDate, input.endDate, lang),
      where: input.destination,
      title: lang === 'fr' ? `Événements locaux & marchés à ${input.destination}` : `Local events & markets in ${input.destination}`,
      description: lang === 'fr'
        ? 'Vérifiez l’agenda municipal ou l’office de tourisme local pour les fêtes de village, marchés nocturnes et concerts pendant vos dates.'
        : 'Check the local tourism board calendar for village festivals, night markets, and concerts during your dates.',
      tag: lang === 'fr' ? 'À vérifier' : 'Check dates',
    },
  ];

  // 8) Checklist & tips
  const checklist: ChecklistItem[] = [
    {
      id: uid('ck'),
      label: lang === 'fr' ? `Vérifier les réservations d’hébergement (${resolvedBases.map((b) => b.name).join(' · ')})` : `Confirm accommodation bookings (${resolvedBases.map((b) => b.name).join(' · ')})`,
      category: 'booking',
      done: false,
    },
    {
      id: uid('ck'),
      label: lang === 'fr' ? `Billets transport / location (${input.transportMode})` : `Transport tickets / rental (${input.transportMode})`,
      category: 'transport',
      done: false,
    },
    {
      id: uid('ck'),
      label: lang === 'fr' ? 'Télécharger les cartes hors ligne (Google Maps / Organic Maps)' : 'Download offline maps (Google Maps / Organic Maps)',
      category: 'transport',
      done: false,
    },
    {
      id: uid('ck'),
      label: lang === 'fr' ? 'Vêtements adaptés à la météo locale & chaussures confortables' : 'Weather-appropriate layers & comfortable walking shoes',
      category: 'packing',
      done: false,
    },
  ];

  const practicalTips: PracticalTip[] = [
    {
      id: uid('tip'),
      title: lang === 'fr' ? 'Mode Découverte live' : 'Live Discovery Mode',
      content: lang === 'fr'
        ? 'Ce programme a été assemblé automatiquement avec Open-Meteo (météo), Wikipédia (lieux GPS) et Wikimedia Commons (vraies photos). Tout est modifiable à la main — ou vous pouvez brancher une clé IA (Gemini / OpenAI) dans Paramètres pour obtenir des restaurants précis et un récit sur mesure.'
        : 'This itinerary was automatically assembled using Open-Meteo (weather), Wikipedia (GPS sights), and Wikimedia Commons (real photos). Everything is editable — or connect an AI key (Gemini / OpenAI) in Settings for curated restaurants and bespoke planning.',
    },
  ];

  const quickLinks: QuickLink[] = [
    {
      id: uid('ql'),
      label: lang === 'fr' ? '🗺️ Explorer Google Maps' : '🗺️ Explore Google Maps',
      url: mapsSearchUrl(`${input.destination} ${input.country}`.trim()),
      style: 'primary',
    },
    {
      id: uid('ql'),
      label: lang === 'fr' ? '🌤️ Météo Open-Meteo' : '🌤️ Open-Meteo Weather',
      url: `https://www.ventusky.com/?p=${resolvedBases[0].lat.toFixed(2)};${resolvedBases[0].lng.toFixed(2)};9&l=temperature-2m`,
    },
    {
      id: uid('ql'),
      label: lang === 'fr' ? '🧭 Wikivoyage' : '🧭 Wikivoyage',
      url: `https://${lang}.wikivoyage.org/wiki/${encodeURIComponent(input.destination)}`,
    },
  ];

  // 9) Live Weather enrichment
  onProgress?.('progressWeather');
  let daysWithWeather = days;
  try {
    daysWithWeather = await fetchTripWeather(resolvedBases, days, lang);
  } catch {
    // Keep discovery trip succeeding even when Open-Meteo is offline
  }

  // 10) Compute travel time matrix
  onProgress?.('progressFinalize');
  const enrichedPoints = buildTravelTimeMatrix(mapPoints, resolvedBases, input.transportMode, lang);
  const now = new Date().toISOString();

  return {
    id: uid('trip'),
    title: input.title.trim() || (lang === 'fr' ? `Escapade · ${input.destination}` : `Trip · ${input.destination}`),
    destination: input.destination,
    country: input.country,
    departureCity: input.departureCity,
    subtitle:
      input.notes.trim() ||
      (lang === 'fr'
        ? `Itinéraire ${resolvedBases.length} base(s) · ${days.length} jours · généré avec données live`
        : `${resolvedBases.length}-base itinerary · ${days.length} days · built with live data`),
    dateRangeLabel: computeDateRangeLabel(input.startDate, input.endDate, lang),
    startDate: input.startDate,
    endDate: input.endDate,
    transportMode: input.transportMode,
    pace: input.pace,
    heroImageUrl: heroPhoto?.thumbUrl || daysWithWeather.find((d) => d.imageUrl)?.imageUrl || '',
    heroImageCaption: heroPhoto?.caption || input.destination,
    bases: resolvedBases,
    days: daysWithWeather,
    dayRoutes: optimizeDayRoutes(dayRoutes, enrichedPoints),
    mapPoints: enrichedPoints,
    restaurants,
    culturalEvents,
    highlights,
    missedClassics,
    checklist,
    quickLinks,
    practicalTips,
    createdAt: now,
    updatedAt: now,
  };
}
