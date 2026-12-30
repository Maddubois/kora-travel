import type { AISettings, BaseAccommodation, MapPoint, Trip, TripDay, WizardInput } from '../types/trip';
import { uid } from '../types/trip';
import { searchPlaces } from './geocoding';
import { fetchTripWeather } from './weather';
import { findBestPhoto } from './media';
import {
  assignBaseForDate,
  buildTravelTimeMatrix,
  computeDateRangeLabel,
  enumerateDates,
} from './discoveryPlanner';

const BASE_COLORS = ['#e06236', '#14665c', '#2b6cb0', '#b7791f', '#805ad5'];

export function isAIConfigured(settings: AISettings): boolean {
  if (settings.provider === 'proxy') return Boolean(settings.proxyUrl.trim());
  if (settings.provider === 'gemini') return Boolean(settings.apiKey.trim());
  if (settings.provider === 'openai') return Boolean(settings.apiKey.trim());
  return false;
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string' && parsed.error) return `${fallback}: ${parsed.error}`;
      if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
        return `${fallback}: ${parsed.error.message}`;
      }
      if (parsed.message) return `${fallback}: ${parsed.message}`;
    } catch {
      return `${fallback}: ${raw.slice(0, 180)}`;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function callLLMJson(systemPrompt: string, userPrompt: string, settings: AISettings): Promise<string> {
  if (settings.provider === 'proxy') {
    const res = await fetch(settings.proxyUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemPrompt, prompt: userPrompt }),
    });
    if (!res.ok) throw new Error(await readApiError(res, `Proxy HTTP ${res.status}`));
    const data = (await res.json()) as { text?: string; content?: string; error?: string };
    if (data.error) throw new Error(data.error);
    const out = data.text ?? data.content;
    if (!out) throw new Error('Empty proxy response');
    return out;
  }

  if (settings.provider === 'gemini') {
    const model = settings.model.trim() || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.7,
          maxOutputTokens: 16384,
        },
      }),
    });
    if (!res.ok) throw new Error(await readApiError(res, `Gemini HTTP ${res.status}`));
    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string; thought?: boolean }>;
        };
      }>;
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text =
      parts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim())?.text ??
      parts.map((p) => p.text ?? '').join('');
    if (!text.trim()) throw new Error('Empty Gemini response');
    return text;
  }

  // OpenAI-compatible
  const baseUrl = (settings.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = settings.model.trim() || 'gpt-4o-mini';
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(await readApiError(res, `OpenAI HTTP ${res.status}`));
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty OpenAI response');
  return text;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Invalid JSON returned by AI model');
  }
}

export async function testAIConnection(
  settings: AISettings,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const started = performance.now();
  try {
    const raw = await callLLMJson(
      'Return strictly one valid JSON object: {"status":"ok"}',
      'Ping',
      settings,
    );
    parseJsonObject(raw);
    return {
      ok: true,
      latencyMs: Math.round(performance.now() - started),
      message: 'ok',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: err instanceof Error ? err.message : 'Unknown error',
    };
  }
}

const SYSTEM_PROMPT = `You are Kora, an expert travel planner who designs authentic, non-touristy, multi-base day-by-day itineraries.
Output strictly ONE valid JSON object (no markdown fences, no commentary) matching this structure:
{
  "title": "string",
  "subtitle": "string",
  "heroImageQuery": "English Wikimedia landscape query e.g. Corsica coast cliffs",
  "days": [
    {
      "date": "YYYY-MM-DD",
      "title": "string",
      "imageQuery": "English landscape photo query for Wikimedia Commons",
      "slots": [
        { "period": "Matin|Après-midi", "title": "string", "duration": "2h", "bookingBadge": "optional", "description": "string", "mapsQuery": "exact place + region" }
      ],
      "meals": [
        { "type": "Midi|Soir", "name": "real authentic restaurant name", "description": "why locals love it + dish", "price": "€€", "mapsQuery": "restaurant name city" }
      ],
      "backups": [
        { "title": "string", "description": "bad-weather or optional bonus", "mapsQuery": "string" }
      ]
    }
  ],
  "mapPoints": [
    { "name": "string", "type": "stop|backup", "dayIndex": 0, "lat": 0.0, "lng": 0.0, "description": "string", "mapsQuery": "string" }
  ],
  "restaurants": [
    { "name": "string", "area": "string", "meal": "midi|soir|both", "rating": "4.7★", "price": "€€", "specialty": "string", "note": "string", "closedDays": "optional", "mapsQuery": "string" }
  ],
  "culturalEvents": [
    { "when": "string", "where": "string", "title": "string", "description": "string", "tag": "string" }
  ],
  "missedClassics": [
    { "title": "string", "verdict": "string", "why": "string", "swap": "string", "imageQuery": "English query" }
  ],
  "checklist": [
    { "label": "string", "category": "booking|transport|packing|other", "url": "optional official URL" }
  ],
  "practicalTips": [
    { "title": "string", "content": "string" }
  ],
  "quickLinks": [
    { "label": "string", "url": "https://..." }
  ]
}
Write all human text in the requested language. Keep imageQuery fields in English for best Wikimedia Commons results. Prioritize real, well-known local restaurants (avoid tourist traps), realistic morning/afternoon pacing, honest missed classics, and seasonal/cultural traditions happening during the user's exact dates.`;

export async function generateAITrip(
  input: WizardInput,
  settings: AISettings,
  onProgress?: (labelKey: string) => void,
): Promise<Trip> {
  onProgress?.('progressGeocode');

  const resolvedBases: BaseAccommodation[] = [];
  for (let i = 0; i < input.bases.length; i++) {
    const raw = input.bases[i];
    let lat = raw.lat;
    let lng = raw.lng;
    if (lat == null || lng == null) {
      const hit = (await searchPlaces(`${raw.name} ${input.destination}`.trim(), input.lang))[0];
      lat = hit?.lat ?? 0;
      lng = hit?.lng ?? 0;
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

  onProgress?.('progressAI');
  const dates = enumerateDates(input.startDate, input.endDate);
  const userPrompt = `Language: ${input.lang === 'fr' ? 'French' : 'English'}
Destination: ${input.destination} (${input.country})
Requested Title: ${input.title || input.destination}
Dates: ${input.startDate} to ${input.endDate} (${dates.length} days: ${dates.join(', ')})
Transport Mode: ${input.transportMode}
Pace: ${input.pace}
Interests: ${input.interests.join(', ') || 'nature, scenery, authentic dining'}
Extra wishes: ${input.notes || 'none'}
Accommodations (bases):
${resolvedBases.map((b) => `- ${b.name} (${b.areaLabel}): ${b.checkIn} to ${b.checkOut} [${b.lat.toFixed(3)}, ${b.lng.toFixed(3)}]`).join('\n')}`;

  const rawJson = await callLLMJson(SYSTEM_PROMPT, userPrompt, settings);
  const data = parseJsonObject(rawJson);

  onProgress?.('progressPhotos');
  const heroQuery = typeof data.heroImageQuery === 'string' ? data.heroImageQuery : `${input.destination} landscape`;
  const heroPhoto = await findBestPhoto(heroQuery, input.destination);

  const locale = input.lang === 'fr' ? 'fr-FR' : 'en-US';
  const rawDays = Array.isArray(data.days) ? (data.days as Array<Record<string, unknown>>) : [];

  const days: TripDay[] = await Promise.all(
    dates.map(async (iso, idx) => {
      const rDay = rawDays[idx] ?? {};
      const base = assignBaseForDate(iso, resolvedBases);
      const dObj = new Date(`${iso}T12:00:00Z`);
      const wdShort = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(dObj).replace('.', '');
      const fullRaw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(dObj);

      const q = typeof rDay.imageQuery === 'string' ? rDay.imageQuery : `${input.destination} ${String(rDay.title ?? '')}`;
      const photo = idx < 8 ? await findBestPhoto(q, input.destination) : null;

      return {
        id: `day-${idx + 1}`,
        date: iso,
        shortLabel: `${wdShort.charAt(0).toUpperCase()}${wdShort.slice(1)}. ${dObj.getUTCDate()}`,
        fullLabel: `${fullRaw.charAt(0).toUpperCase()}${fullRaw.slice(1)}`,
        baseId: base.id,
        baseName: base.name,
        title: String(rDay.title ?? base.name),
        imageUrl: photo?.thumbUrl || heroPhoto?.thumbUrl || '',
        imageCaption: photo?.caption || heroPhoto?.caption || '',
        slots: Array.isArray(rDay.slots)
          ? (rDay.slots as Array<Record<string, unknown>>).map((s) => ({
              id: uid('slot'),
              period: String(s.period ?? ''),
              title: String(s.title ?? ''),
              duration: s.duration ? String(s.duration) : undefined,
              bookingBadge: s.bookingBadge ? String(s.bookingBadge) : undefined,
              description: String(s.description ?? ''),
              mapsQuery: s.mapsQuery ? String(s.mapsQuery) : undefined,
            }))
          : [],
        meals: Array.isArray(rDay.meals)
          ? (rDay.meals as Array<Record<string, unknown>>).map((m) => ({
              id: uid('meal'),
              type: String(m.type ?? ''),
              name: String(m.name ?? ''),
              description: String(m.description ?? ''),
              price: m.price ? String(m.price) : undefined,
              mapsQuery: m.mapsQuery ? String(m.mapsQuery) : undefined,
            }))
          : [],
        backups: Array.isArray(rDay.backups)
          ? (rDay.backups as Array<Record<string, unknown>>).map((bk) => ({
              id: uid('bk'),
              title: String(bk.title ?? ''),
              description: String(bk.description ?? ''),
              mapsQuery: bk.mapsQuery ? String(bk.mapsQuery) : undefined,
            }))
          : [],
      };
    }),
  );

  // Build map points & routes
  const mapPoints: MapPoint[] = resolvedBases.map((b) => ({
    id: b.id,
    name: `Base: ${b.name}`,
    type: 'base',
    lat: b.lat,
    lng: b.lng,
    description: `${b.areaLabel} (${b.checkIn} → ${b.checkOut})`,
    mapsQuery: b.mapsQuery,
  }));

  const dayRoutes: Record<string, string[]> = {};
  const rawPts = Array.isArray(data.mapPoints) ? (data.mapPoints as Array<Record<string, unknown>>) : [];
  for (const rp of rawPts) {
    let lat = Number(rp.lat);
    let lng = Number(rp.lng);
    if (!lat || !lng || Number.isNaN(lat) || Number.isNaN(lng)) {
      const hit = (await searchPlaces(`${String(rp.name ?? '')} ${input.destination}`, input.lang))[0];
      if (!hit) continue;
      lat = hit.lat;
      lng = hit.lng;
    }
    const dayIdx = typeof rp.dayIndex === 'number' ? rp.dayIndex : -1;
    const dayId = dayIdx >= 0 && dayIdx < days.length ? days[dayIdx].id : undefined;
    const ptId = uid('pt');
    mapPoints.push({
      id: ptId,
      name: String(rp.name ?? ''),
      type: rp.type === 'backup' ? 'backup' : 'stop',
      dayId,
      lat,
      lng,
      description: String(rp.description ?? ''),
      mapsQuery: rp.mapsQuery ? String(rp.mapsQuery) : `${String(rp.name ?? '')} ${input.destination}`,
    });
    if (dayId && rp.type !== 'backup') {
      const baseId = days[dayIdx]?.baseId ?? resolvedBases[0].id;
      if (!dayRoutes[dayId]) dayRoutes[dayId] = [baseId];
      dayRoutes[dayId].push(ptId);
    }
  }
  for (const [dId, list] of Object.entries(dayRoutes)) {
    const baseId = list[0];
    if (list.length > 1) list.push(baseId);
    dayRoutes[dId] = list;
  }

  onProgress?.('progressWeather');
  const daysWithWeather = await fetchTripWeather(resolvedBases, days, input.lang);

  onProgress?.('progressFinalize');
  const now = new Date().toISOString();

  const missedClassics = Array.isArray(data.missedClassics)
    ? await Promise.all(
        (data.missedClassics as Array<Record<string, unknown>>).slice(0, 8).map(async (mc) => {
          const p = typeof mc.imageQuery === 'string' ? await findBestPhoto(mc.imageQuery, input.destination) : null;
          return {
            id: uid('mc'),
            title: String(mc.title ?? ''),
            verdict: String(mc.verdict ?? ''),
            imageUrl: p?.thumbUrl || heroPhoto?.thumbUrl,
            why: String(mc.why ?? ''),
            swap: String(mc.swap ?? ''),
          };
        }),
      )
    : [];

  return {
    id: uid('trip'),
    title: String(data.title || input.title || input.destination),
    destination: input.destination,
    country: input.country,
    subtitle: String(data.subtitle || input.notes || input.destination),
    dateRangeLabel: computeDateRangeLabel(input.startDate, input.endDate, input.lang),
    startDate: input.startDate,
    endDate: input.endDate,
    transportMode: input.transportMode,
    pace: input.pace,
    heroImageUrl: heroPhoto?.thumbUrl || daysWithWeather[0]?.imageUrl || '',
    heroImageCaption: heroPhoto?.caption || input.destination,
    bases: resolvedBases,
    days: daysWithWeather,
    dayRoutes,
    mapPoints: buildTravelTimeMatrix(mapPoints, resolvedBases, input.transportMode, input.lang),
    restaurants: Array.isArray(data.restaurants)
      ? (data.restaurants as Array<Record<string, unknown>>).map((r) => ({
          id: uid('res'),
          name: String(r.name ?? ''),
          area: String(r.area ?? input.destination),
          meal: r.meal === 'midi' || r.meal === 'soir' ? r.meal : 'both',
          rating: r.rating ? String(r.rating) : undefined,
          price: r.price ? String(r.price) : undefined,
          specialty: String(r.specialty ?? ''),
          note: String(r.note ?? ''),
          closedDays: r.closedDays ? String(r.closedDays) : undefined,
          mapsQuery: r.mapsQuery ? String(r.mapsQuery) : undefined,
        }))
      : [],
    culturalEvents: Array.isArray(data.culturalEvents)
      ? (data.culturalEvents as Array<Record<string, unknown>>).map((c) => ({
          id: uid('ce'),
          when: String(c.when ?? ''),
          where: String(c.where ?? ''),
          title: String(c.title ?? ''),
          description: String(c.description ?? ''),
          tag: c.tag ? String(c.tag) : undefined,
        }))
      : [],
    highlights: daysWithWeather
      .filter((d) => d.imageUrl)
      .slice(0, 8)
      .map((d) => ({
        id: uid('hl'),
        title: d.title,
        dayLabel: d.shortLabel,
        tag: d.baseName,
        imageUrl: d.imageUrl || '',
        description: d.slots[0]?.description || d.title,
      })),
    missedClassics,
    checklist: Array.isArray(data.checklist)
      ? (data.checklist as Array<Record<string, unknown>>).map((ck) => ({
          id: uid('ck'),
          label: String(ck.label ?? ''),
          category:
            ck.category === 'booking' || ck.category === 'transport' || ck.category === 'packing'
              ? ck.category
              : 'other',
          done: false,
          url: ck.url ? String(ck.url) : undefined,
        }))
      : [],
    quickLinks: Array.isArray(data.quickLinks)
      ? (data.quickLinks as Array<Record<string, unknown>>).map((q, idx) => ({
          id: uid('ql'),
          label: String(q.label ?? ''),
          url: String(q.url ?? '#'),
          style: idx === 0 ? 'primary' : 'default',
        }))
      : [],
    practicalTips: Array.isArray(data.practicalTips)
      ? (data.practicalTips as Array<Record<string, unknown>>).map((tp) => ({
          id: uid('tip'),
          title: String(tp.title ?? ''),
          content: String(tp.content ?? ''),
        }))
      : [],
    createdAt: now,
    updatedAt: now,
  };
}

export async function enhanceTripWithAI(
  trip: Trip,
  instruction: string,
  settings: AISettings,
  lang: 'fr' | 'en',
): Promise<Trip> {
  const sys = `You update an existing travel itinerary JSON according to the user's request. Return ONLY valid JSON containing updated arrays among: "days" (preserving ids/dates/baseId/baseName/imageUrl/weather), "restaurants", "culturalEvents", "checklist", "practicalTips". Language: ${lang === 'fr' ? 'French' : 'English'}.`;
  const compact = {
    title: trip.title,
    destination: trip.destination,
    days: trip.days.map((d) => ({
      id: d.id,
      date: d.date,
      title: d.title,
      slots: d.slots,
      meals: d.meals,
      backups: d.backups,
    })),
    restaurants: trip.restaurants,
    culturalEvents: trip.culturalEvents,
    checklist: trip.checklist,
    practicalTips: trip.practicalTips,
  };
  const raw = await callLLMJson(sys, `Current trip:\n${JSON.stringify(compact)}\n\nUser request:\n${instruction}`, settings);
  const patch = parseJsonObject(raw);

  const next: Trip = { ...trip, updatedAt: new Date().toISOString() };
  if (Array.isArray(patch.days)) {
    const patchMap = new Map((patch.days as Array<Record<string, unknown>>).map((d) => [String(d.id), d]));
    next.days = trip.days.map((d) => {
      const p = patchMap.get(d.id);
      if (!p) return d;
      return {
        ...d,
        title: p.title ? String(p.title) : d.title,
        slots: Array.isArray(p.slots) ? (p.slots as TripDay['slots']) : d.slots,
        meals: Array.isArray(p.meals) ? (p.meals as TripDay['meals']) : d.meals,
        backups: Array.isArray(p.backups) ? (p.backups as TripDay['backups']) : d.backups,
      };
    });
  }
  if (Array.isArray(patch.restaurants)) next.restaurants = patch.restaurants as Trip['restaurants'];
  if (Array.isArray(patch.culturalEvents)) next.culturalEvents = patch.culturalEvents as Trip['culturalEvents'];
  if (Array.isArray(patch.checklist)) next.checklist = patch.checklist as Trip['checklist'];
  if (Array.isArray(patch.practicalTips)) next.practicalTips = patch.practicalTips as Trip['practicalTips'];
  return next;
}
