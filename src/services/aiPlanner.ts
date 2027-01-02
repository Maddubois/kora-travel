import type { ActivitySlot, AISettings, BaseAccommodation, BudgetAssessment, MapPoint, Trip, TripDay, WizardInput } from '../types/trip';
import { uid } from '../types/trip';
import { searchPlaces } from './geocoding';
import { fetchTripWeather } from './weather';
import { findBestPhoto, photoCanonicalKey, searchWikimediaPhotos } from './media';
import {
  assignBaseForDate,
  buildTravelTimeMatrix,
  computeDateRangeLabel,
  enumerateDates,
  optimizeDayRoutes,
} from './discoveryPlanner';

import { safeHttpUrl } from '../utils/urlSafety';

const BASE_COLORS = ['#e06236', '#14665c', '#2b6cb0', '#b7791f', '#805ad5'];

export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function combineSignal(external?: AbortSignal, timeoutMs = 65_000): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!external) return timeoutSig;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([external, timeoutSig]);
  }
  return external;
}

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

async function callLLMJson(
  systemPrompt: string,
  userPrompt: string,
  settings: AISettings,
  signal?: AbortSignal,
  tier: 'eco' | 'expert' = 'eco',
): Promise<string> {
  const fetchSignal = combineSignal(signal, 65_000);

  if (settings.provider === 'proxy') {
    const res = await fetch(settings.proxyUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: fetchSignal,
      body: JSON.stringify({ systemPrompt, prompt: userPrompt, tier }),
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
      signal: fetchSignal,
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
    signal: fetchSignal,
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
  const cleaned = raw.trim().replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  const ensureObject = (val: unknown): Record<string, unknown> => {
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      return val as Record<string, unknown>;
    }
    throw new Error('AI response is not a JSON object');
  };
  try {
    return ensureObject(JSON.parse(cleaned));
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return ensureObject(JSON.parse(cleaned.slice(start, end + 1)));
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

export interface InterviewMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface InterviewExtracted {
  destination?: string;
  country?: string;
  departureCity?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
  transportMode?: WizardInput['transportMode'];
  pace?: WizardInput['pace'];
  optimizeTravelTime?: boolean;
  letAiChooseBases?: boolean;
  travelersCount?: number;
  totalBudget?: number;
  foodBudget?: WizardInput['foodBudget'];
  interests?: string[];
  notes?: string;
  bases?: Array<{
    name: string;
    areaLabel?: string;
    checkIn?: string;
    checkOut?: string;
  }>;
}

export interface InterviewTurnResult {
  assistantMessage: string;
  quickReplies: string[];
  extracted: InterviewExtracted;
  readyToGenerate: boolean;
}

const INTERVIEW_SYSTEM_PROMPT = `You are Kora, a concise, structured travel-planning co-pilot guiding users through a fast tunnel (via voice or text).
Output strictly ONE valid JSON object (no markdown fences):
{
  "assistantMessage": "1 to 2 ultra-short sentences: briefly confirm what you understood, then point out ONLY the single most important missing item (never ask multiple open-ended questions at once).",
  "quickReplies": ["Concrete option 1", "Concrete option 2", "Concrete option 3", "Passer / pas encore décidé"],
  "extracted": {
    "destination": "city/island/region if known",
    "country": "country if known",
    "departureCity": "home departure city/country if mentioned (e.g. Paris, Lyon, Marseille, Bruxelles)",
    "title": "nice short trip title if destination is known",
    "startDate": "YYYY-MM-DD if known or deduced from today's date",
    "endDate": "YYYY-MM-DD (>= startDate) if known or deduced from duration",
    "transportMode": "car|transit|mixed|walking (only if mentioned or strongly implied)",
    "pace": "relaxed|balanced|active|mixed (use 'mixed' when they want a mix of relaxed and intense days)",
    "optimizeTravelTime": true,
    "letAiChooseBases": true,
    "travelersCount": 2,
    "totalBudget": 1500,
    "foodBudget": "budget|moderate|gourmet",
    "interests": ["subset of: nature, hiking, beaches, culture, food, avoidCities, diving, family"],
    "notes": "concise summary of all specific wishes, constraints, or pace preferences mentioned so far",
    "bases": [{ "name": "village/city", "areaLabel": "area", "checkIn": "YYYY-MM-DD", "checkOut": "YYYY-MM-DD" }]
  },
  "readyToGenerate": true
}
Rules:
- Speak in the user's language (French or English).
- AVOID open-ended questions! Always state clearly what is missing and offer 2-3 concrete solutions plus a skip option ("Passer / pas encore décidé" in FR or "Skip / not sure yet" in EN) in quickReplies.
- Follow this priority order for missing info: 1) destination (+ departure city if not known), 2) dates/duration, 3) travelers & pace, 4) accommodation bases (suggest 1-3 optimal bases with letAiChooseBases=true), 5) food budget + overall A-to-Z budget.
- STRICT A-TO-Z BUDGET REALISM CHECK (INCLUDING ROUND-TRIP TRANSPORT FROM HOME!):
  * Whenever totalBudget is stated, mentally estimate the FULL A-to-Z cost: round-trip flights/train/car from departureCity (default France/Paris if French and unspecified) + lodging + meals + local transport + activities + extras.
  * Example: Japan 15 days for 3 people from France = ~3×950€ flights (2850€) + 14×160€ lodging (2240€) + 15×3×35€ food (1575€) + ~900€ JR/local transit + ~400€ activities/extras ≈ 8000€ minimum! So 6000€ is NOT feasible — NEVER say it is OK!
  * If user's totalBudget is too low, be 100% honest immediately in assistantMessage: state the realistic A-to-Z minimum (including flights/transport from home) and offer concrete solutions in quickReplies (shorten duration, raise budget, or pick a closer destination).
- Preserve previously extracted fields unless the user changes them.
- Set readyToGenerate=true as soon as destination is known.`;

export async function runTripInterviewTurn(
  messages: InterviewMessage[],
  currentDraft: Partial<WizardInput>,
  settings: AISettings,
  lang: 'fr' | 'en',
): Promise<InterviewTurnResult> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const prompt = `Today's date: ${todayIso}
Language: ${lang === 'fr' ? 'French' : 'English'}
Current draft state: ${JSON.stringify({
    destination: currentDraft.destination,
    country: currentDraft.country,
    departureCity: currentDraft.departureCity,
    startDate: currentDraft.startDate,
    endDate: currentDraft.endDate,
    transportMode: currentDraft.transportMode,
    pace: currentDraft.pace,
    optimizeTravelTime: currentDraft.optimizeTravelTime,
    letAiChooseBases: currentDraft.letAiChooseBases,
    travelersCount: currentDraft.travelersCount,
    totalBudget: currentDraft.totalBudget,
    foodBudget: currentDraft.foodBudget,
    interests: currentDraft.interests,
    bases: currentDraft.bases?.map((b) => ({ name: b.name, checkIn: b.checkIn, checkOut: b.checkOut })),
    notes: currentDraft.notes,
  })}

Conversation so far:
${messages.map((m) => `${m.role === 'user' ? 'User' : 'Kora'}: ${m.content}`).join('\n')}`;

  const raw = await callLLMJson(INTERVIEW_SYSTEM_PROMPT, prompt, settings);
  const data = parseJsonObject(raw);
  const extracted = (data.extracted && typeof data.extracted === 'object' ? data.extracted : {}) as InterviewExtracted;
  return {
    assistantMessage:
      typeof data.assistantMessage === 'string' && data.assistantMessage.trim()
        ? data.assistantMessage.trim()
        : lang === 'fr'
          ? 'Super ! Dis-moi tes dates, votre budget repas/global ou tes envies, ou clique sur Générer quand tu es prêt.'
          : 'Great! Share your dates, food/overall budget, or click Generate whenever you are ready.',
    quickReplies: Array.isArray(data.quickReplies)
      ? (data.quickReplies as unknown[]).map((x) => String(x)).filter(Boolean).slice(0, 4)
      : [],
    extracted,
    readyToGenerate: Boolean(data.readyToGenerate),
  };
}

const SYSTEM_PROMPT = `You are Kora, an expert travel planner who designs authentic, non-touristy, geographically optimized multi-base day-by-day itineraries.
Output strictly ONE valid JSON object (no markdown fences, no commentary) matching this structure:
{
  "title": "string",
  "subtitle": "string",
  "heroImageQuery": "English Wikimedia panoramic landscape query e.g. Corsica coast cliffs sunset",
  "budgetAssessment": {
    "status": "realistic|tight|unrealistic",
    "currency": "€",
    "excludesFlights": false,
    "departureCity": "Paris, France",
    "outboundTransportMode": "Vols A/R Paris → Tokyo (bagages inclus)",
    "outboundTransportPerPerson": 950,
    "lodgingPerNight": 140,
    "foodPerPersonDay": 35,
    "localTransportTotal": 650,
    "activitiesTotal": 240,
    "miscTotal": 180,
    "estimatedMinTotal": 6530,
    "breakdown": "Transport A/R depuis Paris : P pers. × W € = ... · Logement : X nuits × Y € = ... · Repas : N j × P pers. × Z €/j = ... · Transports sur place : ... · Activités : ... · Transferts aéroport / eSIM / imprévus : ...",
    "advice": "Clear honest A-to-Z verdict INCLUDING round-trip transport from home: if userBudget < estimatedMinTotal, NEVER say it is OK — explicitly state how much is missing and give the realistic A-to-Z minimum",
    "alternatives": ["Option 1: shorten to X days to fit budget", "Option 2: raise total budget to Y €", "Option 3: adjust stays/transport/closer destination"]
  },
  "recommendedBases": [
    { "name": "village or town", "areaLabel": "region/sector", "checkIn": "YYYY-MM-DD", "checkOut": "YYYY-MM-DD", "lat": 0.0, "lng": 0.0, "why": "short rationale" }
  ],
  "days": [
    {
      "date": "YYYY-MM-DD",
      "title": "string",
      "dayPace": "relaxed|balanced|intense",
      "imageQuery": "UNIQUE English Wikimedia query for this exact day's zone/subject (scenic landscape for nature days; specific monument/statue/square/historic building for cultural days)",
      "slots": [
        {
          "period": "Matin|Après-midi",
          "title": "string",
          "duration": "2h",
          "bookingBadge": "optional e.g. Réserver",
          "description": "string",
          "mapsQuery": "exact place + region",
          "website": "optional official booking URL specific to this country/site (parks, ferries, museums, trains)"
        }
      ],
      "meals": [
        { "type": "Midi — Option 1", "name": "real authentic restaurant name", "rating": "4.7★", "description": "why locals love it + dish", "price": "€€", "mapsQuery": "restaurant name city" },
        { "type": "Midi — Option 2", "name": "second real local lunch option", "rating": "4.5★", "description": "alternative style/price", "price": "€", "mapsQuery": "restaurant name city" },
        { "type": "Soir — Option 1", "name": "real authentic dinner spot", "rating": "4.8★", "description": "why locals love it + dish", "price": "€€", "mapsQuery": "restaurant name city" },
        { "type": "Soir — Option 2", "name": "second real local dinner option", "rating": "4.6★", "description": "cozy alternative nearby", "price": "€€", "mapsQuery": "restaurant name city" }
      ],
      "backups": [
        { "title": "Bad-weather backup in same sector", "description": "sheltered cultural/indoor or alternate spot", "mapsQuery": "string" },
        { "title": "Optional scenic bonus nearby", "description": "extra viewpoint, cove, or village if extra time", "mapsQuery": "string" }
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
    { "title": "string", "verdict": "string", "why": "string", "swap": "string", "imageQuery": "UNIQUE English Wikimedia query" }
  ],
  "checklist": [
    { "label": "string", "category": "booking|transport|packing|other", "url": "official booking URL when applicable" }
  ],
  "practicalTips": [
    { "title": "string", "content": "string" }
  ],
  "quickLinks": [
    { "label": "string", "url": "https://... (official country-specific booking portals, ferries, trains, park permits, webcams)" }
  ]
}
CRITICAL PLANNING RULES:
1. UNIQUE, SUBJECT-AWARE PHOTO QUERIES:
   - Every single day and missedClassic MUST have a DIFFERENT, specific English "imageQuery".
   - For nature/coast/mountain days: query a famous scenic landscape of that exact zone (e.g. "Capo Rosso Corsica cliffs sea landscape").
   - For cultural/city/heritage days: query the iconic monument, statue, historic square, or building visited (e.g. "Bonifacio citadel cliffs Corsica" or "Piazza Navona Rome fountain").
2. MEALS, RESTAURANTS, CULTURE & BACKUPS QUOTAS (STRICT):
   - Every day MUST include 4 meal entries: 2 distinct lunch proposals (Midi — Option 1 & Option 2) AND 2 distinct dinner proposals (Soir — Option 1 & Option 2) matched to the user's food budget (budget=€, moderate=€€, gourmet=€€€), each with its realistic public rating (e.g. "4.6★").
   - Top-level "restaurants" MUST contain 8 to 12 real, well-rated authentic restaurants evenly split between lunch ("midi"), dinner ("soir"), and "both" across all bases/sectors, EVERY one with a realistic "rating" (e.g. "4.7★"), "price", "specialty", and "closedDays" when relevant.
   - Top-level "culturalEvents" MUST contain 4 to 6 rich local cultural experiences, festivals, weekly markets, traditional rituals, concerts, or evening traditions happening during the trip's exact dates/season (never leave it sparse with only 1–2 items!).
   - Every day MUST include at least 2 distinct backup/bonus ideas in "backups" (1 rainy-day/sheltered alternative + 1 scenic bonus in the same sector).
3. COMPLETE, HONEST A-TO-Z BUDGET MATH (INCLUDING ROUND-TRIP TRANSPORT FROM HOME!):
   - ALWAYS calculate the COMPLETE A-to-Z trip budget (set excludesFlights=false): NEVER exclude flights/train from home!
   - Compute realistic unit numbers and make estimatedMinTotal EQUAL (travelersCount * outboundTransportPerPerson + nights * lodgingPerNight + days * travelersCount * foodPerPersonDay + localTransportTotal + activitiesTotal + miscTotal):
     * outboundTransportPerPerson: realistic round-trip transport per person from departureCity to destination (including checked baggage if long-haul):
       - Long-haul intercontinental (e.g. France ↔ Japan/USA/Asia): typically 800–1300 €/pers A/R depending on season.
       - Medium-haul Europe / Mediterranean (e.g. France ↔ Malta/Greece/Madeira/Portugal): typically 150–380 €/pers A/R.
       - Domestic / neighboring country (train TGV/Eurostar or car fuel+tolls split per person): typically 60–180 €/pers A/R.
     * outboundTransportMode: concise label (e.g. "Vols A/R Paris → Tokyo (bagages inclus)" or "TGV A/R Lyon → Marseille").
     * lodgingPerNight: realistic local nightly rate for the WHOLE group (for 3+ people, account for family room / 2 rooms / larger apartment!).
     * foodPerPersonDay: calibrate honestly to destination cost of living AND requested foodBudget:
       - budget (€): street-food, bakeries, konbini/picnics (~15–25 €/pers/day)
       - moderate (€€): 1 light lunch + 1 authentic local sit-down dinner (~28–45 €/pers/day)
       - gourmet (€€€): 2 sit-down quality restaurants/day (~65–100 €/pers/day)
     * localTransportTotal: realistic on-site transit for the whole group (e.g. Shinkansen/JR Pass/IC card in Japan, or car rental + actual fuel at ~7L/100km × local fuel price — NEVER inflate fuel for short drives!).
     * activitiesTotal: realistic museum/temple/park/ferry/excursion tickets for all travelers.
     * miscTotal: airport transfers, eSIM/data, travel insurance, tourist taxes/visas (~40–80 €/pers for long-haul, ~20–40 €/pers for Europe).
   - Show every line in "breakdown" so the user can verify every euro.
   - STRICT HONESTY RULE: If userBudget is provided and below estimatedMinTotal * 0.90, set status="unrealistic", NEVER say it is OK or "feasible with part of flights", explicitly state the deficit (estimatedMinTotal - userBudget), and propose 2-3 concrete alternatives (shorten duration, raise budget to estimatedMinTotal, or choose a closer destination).
4. MAXIMUM TRAVEL TIME OPTIMIZATION (mandatory when optimizeTravelTime=true):
   - Cluster stops strictly by micro-sector around each day's base so there is ZERO cross-region zigzagging or redundant back-and-forth!
   - Order each day's slots in a single geographic corridor or loop (Base → Stop 1 → nearby Stop 2 → lunch right there → nearby Stop 3 → Base) so consecutive activities are as close to each other as possible (typically 5–20 min between consecutive stops, while still using up to 30–40 min from the base when needed for major highlights).
   - On base-change days (Base A → Base B), schedule stops EN ROUTE between Base A and Base B so travel time does double duty.
   - If letAiChooseBases=true, design 1 to 3 strategically placed bases in "recommendedBases" covering the exact trip dates to minimize total driving/transit hours across the whole trip.
5. COUNTRY-SPECIFIC OFFICIAL BOOKING LINKS:
   - Include real official local booking URLs (national parks, trail permits, ferries, trains, museums) in slot.website, quickLinks, and checklist.url.
6. VARIABLE PACE:
   - Label each day with "dayPace": "relaxed" | "balanced" | "intense". For "mixed" pace, alternate intense highlight days and relaxed days.`;

export async function generateAITrip(
  input: WizardInput,
  settings: AISettings,
  onProgress?: (labelKey: string) => void,
  signal?: AbortSignal,
): Promise<Trip> {
  onProgress?.('progressGeocode');

  const destHit = (await searchPlaces(`${input.destination} ${input.country}`.trim(), input.lang, signal))[0];
  const fallbackLat = destHit?.lat ?? 46.2;
  const fallbackLng = destHit?.lng ?? 2.2;

  const userProvidedBases = !input.letAiChooseBases && input.bases.some((b) => b.name.trim().length > 0);
  let resolvedBases: BaseAccommodation[] = [];

  if (userProvidedBases) {
    const validRaw = input.bases.filter((b) => b.name.trim().length > 0);
    const geocoded = await Promise.all(
      validRaw.map(async (raw) => {
        if (raw.lat != null && raw.lng != null && !(raw.lat === 0 && raw.lng === 0)) {
          return { lat: raw.lat, lng: raw.lng };
        }
        const hit = (await searchPlaces(`${raw.name} ${input.destination}`.trim(), input.lang, signal))[0];
        return { lat: hit?.lat ?? fallbackLat, lng: hit?.lng ?? fallbackLng };
      }),
    );
    validRaw.forEach((raw, i) => {
      resolvedBases.push({
        id: raw.id || uid('base'),
        name: raw.name.trim(),
        areaLabel: raw.areaLabel.trim() || input.destination,
        checkIn: raw.checkIn || input.startDate,
        checkOut: raw.checkOut || input.endDate,
        lat: geocoded[i].lat,
        lng: geocoded[i].lng,
        color: BASE_COLORS[i % BASE_COLORS.length],
        privateAddress: raw.privateAddress?.trim() || undefined,
        bookingRef: raw.bookingRef?.trim() || undefined,
        mapsQuery: `${raw.name} ${input.destination}`.trim(),
      });
    });
  }

  onProgress?.('progressAI');
  const safeStart = isValidIsoDate(input.startDate) ? input.startDate : new Date().toISOString().slice(0, 10);
  const safeEnd = isValidIsoDate(input.endDate) && input.endDate >= safeStart ? input.endDate : safeStart;
  const dates = enumerateDates(safeStart, safeEnd);
  const optimizeTravel = input.optimizeTravelTime !== false;
  const basesSection =
    resolvedBases.length > 0
      ? `User's booked bases (use these exact bases):\n${resolvedBases.map((b) => `- ${b.name} (${b.areaLabel}): ${b.checkIn} to ${b.checkOut} [${b.lat.toFixed(3)}, ${b.lng.toFixed(3)}]`).join('\n')}`
      : `User has NOT booked bases yet (letAiChooseBases=true): You MUST propose the 1 to 3 geographically optimal bases in "recommendedBases" covering ${safeStart} to ${safeEnd} to minimize daily driving/transit times.`;

  const travelersCount = input.travelersCount || 2;
  const departureCity = input.departureCity?.trim() || (input.lang === 'fr' ? 'Paris, France' : 'London, UK');
  const foodBudgetLabel =
    input.foodBudget === 'budget'
      ? 'Budget / street-food & simple local eateries (€)'
      : input.foodBudget === 'gourmet'
        ? 'Gourmet / fine local dining (€€€)'
        : 'Moderate / authentic local restaurants (€€)';

  const userPrompt = `Language: ${input.lang === 'fr' ? 'French' : 'English'}
Departure City (home): ${departureCity}
Destination: ${input.destination} (${input.country})
Requested Title: ${input.title || input.destination}
Dates: ${safeStart} to ${safeEnd} (${dates.length} days: ${dates.join(', ')})
Travelers: ${travelersCount} person(s)
Total A-to-Z Budget (all travelers combined, INCLUDING round-trip transport from ${departureCity}): ${input.totalBudget ? `${input.totalBudget} €` : 'not specified (estimate a realistic A-to-Z minimum)'}
Food Budget (for everyone): ${foodBudgetLabel}
Transport Mode on site: ${input.transportMode}
Pace: ${input.pace}${input.pace === 'mixed' ? ' (alternate relaxed recovery days and intense discovery days)' : ''}
Optimize Travel Time: ${optimizeTravel ? 'YES — STRICTLY cluster stops by sector, zero useless back-and-forth!' : 'Standard'}
Interests: ${input.interests.join(', ') || 'nature, scenery, authentic dining'}
Extra wishes / conversation notes: ${input.notes || 'none'}
${basesSection}`;

  const genTier: 'eco' | 'expert' =
    dates.length >= 8 || resolvedBases.length >= 2 || Boolean(input.totalBudget) ? 'expert' : 'eco';
  const rawJson = await callLLMJson(SYSTEM_PROMPT, userPrompt, settings, signal, genTier);
  const data = parseJsonObject(rawJson);

  // If AI chose the optimal bases, resolve & geocode them in parallel
  if (resolvedBases.length === 0) {
    const recBases = Array.isArray(data.recommendedBases)
      ? (data.recommendedBases as Array<Record<string, unknown>>).filter((rb) => String(rb.name ?? '').trim())
      : [];
    const geoRec = await Promise.all(
      recBases.map(async (rb) => {
        const bName = String(rb.name ?? '').trim();
        const lat = Number(rb.lat);
        const lng = Number(rb.lng);
        if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
          return { lat, lng };
        }
        const hit = (await searchPlaces(`${bName} ${input.destination}`.trim(), input.lang, signal))[0];
        return { lat: hit?.lat ?? fallbackLat, lng: hit?.lng ?? fallbackLng };
      }),
    );
    recBases.forEach((rb, i) => {
      const bName = String(rb.name ?? '').trim();
      resolvedBases.push({
        id: uid('base'),
        name: bName,
        areaLabel: String(rb.areaLabel || rb.why || input.destination),
        checkIn: isValidIsoDate(rb.checkIn) ? rb.checkIn : safeStart,
        checkOut: isValidIsoDate(rb.checkOut) ? rb.checkOut : safeEnd,
        lat: geoRec[i].lat,
        lng: geoRec[i].lng,
        color: BASE_COLORS[i % BASE_COLORS.length],
        mapsQuery: `${bName} ${input.destination}`.trim(),
      });
    });
  }

  // Absolute fallback if still empty
  if (resolvedBases.length === 0) {
    resolvedBases = [
      {
        id: uid('base'),
        name: input.destination,
        areaLabel: input.country || input.destination,
        checkIn: safeStart,
        checkOut: safeEnd,
        lat: fallbackLat,
        lng: fallbackLng,
        color: BASE_COLORS[0],
        mapsQuery: `${input.destination} ${input.country}`.trim(),
      },
    ];
  }

  onProgress?.('progressPhotos');
  // Strict deduplication set so NO two days/hero/classics ever reuse the same photo.
  // Fetch Wikimedia pools in polite waves of 3 so Wikimedia Commons never rate-limits (HTTP 429).
  const runInWaves = async <T, R>(items: T[], waveSize: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> => {
    const out: R[] = [];
    for (let i = 0; i < items.length; i += waveSize) {
      const slice = items.slice(i, i + waveSize);
      const res = await Promise.all(slice.map((item, j) => fn(item, i + j)));
      out.push(...res);
    }
    return out;
  };

  const usedPhotoKeys = new Set<string>();
  const heroQuery = typeof data.heroImageQuery === 'string' ? data.heroImageQuery : `${input.destination} landscape`;
  const locale = input.lang === 'fr' ? 'fr-FR' : 'en-US';
  const rawDays = Array.isArray(data.days) ? (data.days as Array<Record<string, unknown>>) : [];
  const rawMissed = Array.isArray(data.missedClassics)
    ? (data.missedClassics as Array<Record<string, unknown>>).slice(0, 8)
    : [];

  const [heroPhoto, fb1, fb2] = await Promise.all([
    findBestPhoto(heroQuery, `${input.destination} ${input.country}`.trim(), usedPhotoKeys),
    searchWikimediaPhotos(`${input.destination} landscape`, 20),
    searchWikimediaPhotos(`${input.destination} ${input.country} architecture coast`.trim(), 20),
  ]);
  const [fb3, fb4] = await Promise.all([
    searchWikimediaPhotos(`${input.destination} village harbour view`, 16),
    input.country ? searchWikimediaPhotos(`${input.country} nature landscape`, 16) : Promise.resolve([]),
  ]);
  const fallbackPool = [...fb1, ...fb2, ...fb3, ...fb4];

  const dayCandidatePools = await runInWaves(dates, 3, (iso, idx) => {
    const rDay = rawDays[idx] ?? {};
    const base = assignBaseForDate(iso, resolvedBases);
    const q = typeof rDay.imageQuery === 'string' ? rDay.imageQuery : `${base.name} ${input.destination} landscape`;
    return searchWikimediaPhotos(q, 8);
  });

  const missedCandidatePools = await runInWaves(rawMissed, 3, (mc) => {
    const q = typeof mc.imageQuery === 'string' ? mc.imageQuery : `${String(mc.title ?? '')} ${input.destination}`;
    return searchWikimediaPhotos(q, 6);
  });

  const pickUniqueFrom = (
    primary: Awaited<ReturnType<typeof searchWikimediaPhotos>>,
    backup: Awaited<ReturnType<typeof searchWikimediaPhotos>>,
  ) => {
    const isUnused = (p: Awaited<ReturnType<typeof searchWikimediaPhotos>>[number]) =>
      !usedPhotoKeys.has(p.thumbUrl) && !usedPhotoKeys.has(photoCanonicalKey(p));
    const found = primary.find(isUnused) ?? backup.find(isUnused) ?? null;
    if (found) {
      usedPhotoKeys.add(found.thumbUrl);
      usedPhotoKeys.add(photoCanonicalKey(found));
    }
    return found;
  };

  const days: TripDay[] = dates.map((iso, idx) => {
    const rDay = rawDays[idx] ?? {};
    const base = assignBaseForDate(iso, resolvedBases);
    const dObj = new Date(`${iso}T12:00:00Z`);
    const wdShort = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(dObj).replace('.', '');
    const fullRaw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(dObj);

    const photo = pickUniqueFrom(dayCandidatePools[idx] ?? [], fallbackPool);
    const rawPace = String(rDay.dayPace ?? '');
    const dayPace: TripDay['dayPace'] =
      rawPace === 'relaxed' || rawPace === 'balanced' || rawPace === 'intense'
        ? rawPace
        : undefined;

    return {
      id: `day-${idx + 1}`,
      date: iso,
      shortLabel: `${wdShort.charAt(0).toUpperCase()}${wdShort.slice(1)}. ${dObj.getUTCDate()}`,
      fullLabel: `${fullRaw.charAt(0).toUpperCase()}${fullRaw.slice(1)}`,
      baseId: base.id,
      baseName: base.name,
      title: String(rDay.title ?? base.name),
      dayPace,
      imageUrl: photo?.thumbUrl || '',
      imageCaption: photo?.caption || String(rDay.title ?? base.name),
      slots: Array.isArray(rDay.slots)
        ? (rDay.slots as Array<Record<string, unknown>>).map((s) => ({
            id: uid('slot'),
            period: String(s.period ?? ''),
            title: String(s.title ?? ''),
            duration: s.duration ? String(s.duration) : undefined,
            bookingBadge: s.bookingBadge ? String(s.bookingBadge) : undefined,
            description: String(s.description ?? ''),
            mapsQuery: s.mapsQuery ? String(s.mapsQuery) : undefined,
            website: safeHttpUrl(s.website),
          }))
        : [],
      meals: Array.isArray(rDay.meals)
        ? (rDay.meals as Array<Record<string, unknown>>).map((m) => ({
            id: uid('meal'),
            type: String(m.type ?? ''),
            name: String(m.name ?? ''),
            description: String(m.description ?? ''),
            price: m.price ? String(m.price) : undefined,
            rating: m.rating ? String(m.rating) : undefined,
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
  });

  // Build map points & routes (geocode missing coords in parallel)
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
  const resolvedRawPts = await Promise.all(
    rawPts.map(async (rp) => {
      let lat = Number(rp.lat);
      let lng = Number(rp.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        const hit = (await searchPlaces(`${String(rp.name ?? '')} ${input.destination}`, input.lang, signal))[0];
        if (!hit) return null;
        lat = hit.lat;
        lng = hit.lng;
      }
      return { rp, lat, lng };
    }),
  );

  for (const item of resolvedRawPts) {
    if (!item) continue;
    const { rp, lat, lng } = item;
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
  let daysWithWeather = days;
  try {
    daysWithWeather = await fetchTripWeather(resolvedBases, days, input.lang);
  } catch {
    // Keep trip creation succeeding even if Open-Meteo is temporarily unreachable
  }

  onProgress?.('progressFinalize');
  const now = new Date().toISOString();

  const missedClassics: Trip['missedClassics'] = rawMissed.map((mc, idx) => {
    const p = pickUniqueFrom(missedCandidatePools[idx] ?? [], fallbackPool);
    return {
      id: uid('mc'),
      title: String(mc.title ?? ''),
      verdict: String(mc.verdict ?? ''),
      imageUrl: p?.thumbUrl || undefined,
      why: String(mc.why ?? ''),
      swap: String(mc.swap ?? ''),
    };
  });

  const budgetAssessment =
    data.budgetAssessment && typeof data.budgetAssessment === 'object'
      ? normalizeBudgetAssessment(data.budgetAssessment as Record<string, unknown>, {
          daysCount: daysWithWeather.length,
          travelersCount,
          userBudget: input.totalBudget,
          departureCity,
          lang: input.lang,
        })
      : undefined;

  const resolvedHero = heroPhoto ?? pickUniqueFrom([], fallbackPool);

  return {
    id: uid('trip'),
    title: String(data.title || input.title || input.destination),
    destination: input.destination,
    country: input.country,
    departureCity,
    subtitle: String(data.subtitle || input.notes || input.destination),
    dateRangeLabel: computeDateRangeLabel(safeStart, safeEnd, input.lang),
    startDate: safeStart,
    endDate: safeEnd,
    transportMode: input.transportMode,
    pace: input.pace,
    optimizeTravelTime: optimizeTravel,
    travelersCount,
    totalBudget: input.totalBudget,
    foodBudget: input.foodBudget,
    budgetAssessment,
    heroImageUrl: resolvedHero?.thumbUrl || '',
    heroImageCaption: resolvedHero?.caption || input.destination,
    bases: resolvedBases,
    days: daysWithWeather,
    dayRoutes: optimizeDayRoutes(dayRoutes, mapPoints),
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
          url: safeHttpUrl(ck.url),
        }))
      : [],
    quickLinks: Array.isArray(data.quickLinks)
      ? (data.quickLinks as Array<Record<string, unknown>>)
          .map((q, idx) => ({
            id: uid('ql'),
            label: String(q.label ?? ''),
            url: safeHttpUrl(q.url) || '',
            style: (idx === 0 ? 'primary' : 'default') as 'primary' | 'default',
          }))
          .filter((q) => Boolean(q.label && q.url))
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

export async function suggestSlotReplacements(
  trip: Trip,
  day: TripDay,
  slot: ActivitySlot,
  reason: string,
  settings: AISettings,
  lang: 'fr' | 'en',
): Promise<ActivitySlot[]> {
  const sys = `You are Kora, a local travel expert. Propose strictly 3 realistic replacement half-day activities in the SAME geographical sector as the user's base for that day (no long back-and-forth drives).
Return strictly ONE valid JSON object:
{
  "options": [
    {
      "period": "${slot.period}",
      "title": "string",
      "duration": "1h30–2h",
      "bookingBadge": "optional",
      "description": "Why this is a great replacement right now",
      "mapsQuery": "exact place + region",
      "website": "optional official booking URL"
    }
  ]
}
Language: ${lang === 'fr' ? 'French' : 'English'}. Never repeat activities already planned in this trip.`;

  const existingTitles = trip.days.flatMap((d) => d.slots.map((s) => s.title)).join(', ');
  const prompt = `Destination: ${trip.destination} (${trip.country})
Day: ${day.fullLabel} · Base for this day: ${day.baseName}
Original activity being replaced (${slot.period}): ${slot.title}
User's reason for replacing: ${reason}
Already planned activities to avoid duplicating: ${existingTitles}`;

  const raw = await callLLMJson(sys, prompt, settings);
  const data = parseJsonObject(raw);
  const opts = Array.isArray(data.options) ? (data.options as Array<Record<string, unknown>>) : [];
  return opts.slice(0, 3).map((o) => ({
    id: uid('slot'),
    period: String(o.period || slot.period),
    title: String(o.title || ''),
    duration: o.duration ? String(o.duration) : undefined,
    bookingBadge: o.bookingBadge ? String(o.bookingBadge) : undefined,
    description: String(o.description || ''),
    mapsQuery: o.mapsQuery ? String(o.mapsQuery) : undefined,
    website: typeof o.website === 'string' && /^https?:\/\//i.test(o.website) ? o.website : undefined,
  }));
}

export function normalizeBudgetAssessment(
  ba: Record<string, unknown>,
  ctx: {
    daysCount: number;
    travelersCount: number;
    userBudget?: number;
    departureCity?: string;
    lang: 'fr' | 'en';
    previous?: BudgetAssessment;
  },
): BudgetAssessment {
  const nights = Math.max(1, ctx.daysCount - 1);
  const days = Math.max(1, ctx.daysCount);
  const pax = Math.max(1, ctx.travelersCount);

  const numOrPrev = (val: unknown, prev?: number): number | undefined => {
    if (val != null && val !== '' && Number.isFinite(Number(val)) && Number(val) >= 0) {
      return Math.round(Number(val));
    }
    return prev;
  };

  const departureCity =
    (typeof ba.departureCity === 'string' && ba.departureCity.trim()) ||
    ctx.departureCity?.trim() ||
    ctx.previous?.departureCity ||
    (ctx.lang === 'fr' ? 'Paris, France' : 'London, UK');
  const outboundTransportMode =
    (typeof ba.outboundTransportMode === 'string' && ba.outboundTransportMode.trim()) ||
    ctx.previous?.outboundTransportMode;
  const outboundTransportPerPerson = numOrPrev(
    ba.outboundTransportPerPerson,
    ctx.previous?.outboundTransportPerPerson,
  );
  const lodgingPerNight = numOrPrev(ba.lodgingPerNight, ctx.previous?.lodgingPerNight);
  const foodPerPersonDay = numOrPrev(ba.foodPerPersonDay, ctx.previous?.foodPerPersonDay);
  const localTransportTotal = numOrPrev(ba.localTransportTotal, ctx.previous?.localTransportTotal);
  const activitiesTotal = numOrPrev(ba.activitiesTotal, ctx.previous?.activitiesTotal);
  const miscTotal = numOrPrev(ba.miscTotal, ctx.previous?.miscTotal);

  const outboundSum = (outboundTransportPerPerson ?? 0) * pax;
  const lodgingSum = (lodgingPerNight ?? 0) * nights;
  const foodSum = (foodPerPersonDay ?? 0) * days * pax;
  const computedSum =
    outboundSum + lodgingSum + foodSum + (localTransportTotal ?? 0) + (activitiesTotal ?? 0) + (miscTotal ?? 0);
  const estimatedMinTotal =
    computedSum > 0
      ? computedSum
      : Math.max(0, Math.round(Number(ba.estimatedMinTotal) || ctx.previous?.estimatedMinTotal || 0));

  const excludesFlights =
    outboundTransportPerPerson != null && outboundTransportPerPerson > 0
      ? false
      : ba.excludesFlights === true;

  // Deterministic status: NEVER trust LLM alone when userBudget is below estimatedMinTotal!
  let status: BudgetAssessment['status'];
  if (ctx.userBudget && ctx.userBudget > 0 && estimatedMinTotal > 0) {
    if (ctx.userBudget < estimatedMinTotal * 0.9) {
      status = 'unrealistic';
    } else if (ctx.userBudget < estimatedMinTotal * 1.05) {
      status = 'tight';
    } else {
      status = 'realistic';
    }
  } else {
    const rawStatus = String(ba.status ?? ctx.previous?.status ?? 'realistic');
    status = rawStatus === 'unrealistic' || rawStatus === 'tight' ? rawStatus : 'realistic';
  }

  const currency = String(ba.currency || ctx.previous?.currency || '€');
  const computedBreakdown =
    computedSum > 0
      ? ctx.lang === 'fr'
        ? [
            outboundTransportPerPerson != null
              ? `${outboundTransportMode || `Transport A/R (${departureCity})`} : ${pax} pers. × ${outboundTransportPerPerson} ${currency} = ${outboundSum} ${currency}`
              : null,
            lodgingPerNight != null ? `Logement : ${nights} nuits × ${lodgingPerNight} ${currency} = ${lodgingSum} ${currency}` : null,
            foodPerPersonDay != null ? `Repas : ${days} j × ${pax} pers. × ${foodPerPersonDay} ${currency}/j = ${foodSum} ${currency}` : null,
            localTransportTotal != null ? `Transports sur place : ${localTransportTotal} ${currency}` : null,
            activitiesTotal != null ? `Activités : ${activitiesTotal} ${currency}` : null,
            miscTotal != null && miscTotal > 0 ? `Transferts / eSIM / imprévus : ${miscTotal} ${currency}` : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : [
            outboundTransportPerPerson != null
              ? `${outboundTransportMode || `Round-trip from ${departureCity}`}: ${pax} pax × ${currency}${outboundTransportPerPerson} = ${currency}${outboundSum}`
              : null,
            lodgingPerNight != null ? `Stay: ${nights} nights × ${currency}${lodgingPerNight} = ${currency}${lodgingSum}` : null,
            foodPerPersonDay != null ? `Food: ${days}d × ${pax} pax × ${currency}${foodPerPersonDay}/d = ${currency}${foodSum}` : null,
            localTransportTotal != null ? `Local transport: ${currency}${localTransportTotal}` : null,
            activitiesTotal != null ? `Activities: ${currency}${activitiesTotal}` : null,
            miscTotal != null && miscTotal > 0 ? `Transfers / eSIM / extras: ${currency}${miscTotal}` : null,
          ]
            .filter(Boolean)
            .join(' · ')
      : String(ba.breakdown || ctx.previous?.breakdown || '');

  // If the AI's advice contradicted the math (e.g. said OK when userBudget is short), prepend the real deficit!
  let advice = String(ba.advice || ctx.previous?.advice || '').trim();
  if (ctx.userBudget && ctx.userBudget > 0 && estimatedMinTotal > ctx.userBudget) {
    const deficit = estimatedMinTotal - ctx.userBudget;
    const warningPrefix =
      ctx.lang === 'fr'
        ? `Attention : tout compris depuis ${departureCity}, il manque environ ${deficit} ${currency} (budget minimum estimé : ${estimatedMinTotal} ${currency} contre ${ctx.userBudget} ${currency} visés).`
        : `Warning: all-in from ${departureCity}, this is short by about ${currency}${deficit} (estimated minimum: ${currency}${estimatedMinTotal} vs ${currency}${ctx.userBudget} target).`;
    if (status === 'unrealistic' && !advice.includes(String(deficit))) {
      advice = advice ? `${warningPrefix} ${advice}` : warningPrefix;
    }
  }

  return {
    status,
    userBudget: ctx.userBudget,
    currency,
    travelersCount: pax,
    estimatedMinTotal,
    excludesFlights,
    departureCity,
    outboundTransportMode,
    outboundTransportPerPerson,
    lodgingPerNight,
    foodPerPersonDay,
    localTransportTotal,
    activitiesTotal,
    miscTotal,
    breakdown: computedBreakdown,
    advice,
    alternatives: Array.isArray(ba.alternatives)
      ? (ba.alternatives as unknown[]).map((x) => String(x)).filter(Boolean)
      : ctx.previous?.alternatives,
  };
}

export async function enhanceTripWithAI(
  trip: Trip,
  instruction: string,
  settings: AISettings,
  lang: 'fr' | 'en',
): Promise<Trip> {
  const defaultDep = trip.departureCity || trip.budgetAssessment?.departureCity || (lang === 'fr' ? 'Paris, France' : 'London, UK');
  const sys = `You update an existing travel itinerary JSON according to the user's request (e.g., adding cities/heritage, widening driving radius up to 30-40 min, relaxing pace, recalculating COMPLETE A-to-Z budget INCLUDING round-trip flights/train from departureCity). Return ONLY valid JSON containing updated keys among: "days" (preserving ids/dates/baseId/baseName/imageUrl/weather), "restaurants", "culturalEvents", "checklist", "practicalTips", "budgetAssessment" ({ status, currency, excludesFlights: false, departureCity, outboundTransportMode, outboundTransportPerPerson, lodgingPerNight, foodPerPersonDay, localTransportTotal, activitiesTotal, miscTotal, estimatedMinTotal, breakdown, advice, alternatives }). Language: ${lang === 'fr' ? 'French' : 'English'}.`;
  const compact = {
    title: trip.title,
    destination: trip.destination,
    country: trip.country,
    departureCity: defaultDep,
    travelersCount: trip.travelersCount ?? 2,
    totalBudget: trip.totalBudget,
    bases: trip.bases.map((b) => ({ name: b.name, areaLabel: b.areaLabel, checkIn: b.checkIn, checkOut: b.checkOut })),
    budgetAssessment: trip.budgetAssessment,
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
  const enhanceTier: 'eco' | 'expert' =
    instruction.length > 90 || /budget|recalcul|réorgan|reorgan|audit|trajet|route|optimis|tous les jours|all days/i.test(instruction)
      ? 'expert'
      : 'eco';
  const raw = await callLLMJson(sys, `Current trip:\n${JSON.stringify(compact)}\n\nUser request:\n${instruction}`, settings, undefined, enhanceTier);
  const patch = parseJsonObject(raw);

  const next: Trip = { ...trip, updatedAt: new Date().toISOString() };
  if (patch.budgetAssessment && typeof patch.budgetAssessment === 'object') {
    const ba = patch.budgetAssessment as Record<string, unknown>;
    next.budgetAssessment = normalizeBudgetAssessment(ba, {
      daysCount: trip.days.length,
      travelersCount: trip.travelersCount ?? trip.budgetAssessment?.travelersCount ?? 2,
      userBudget: trip.totalBudget,
      departureCity: defaultDep,
      lang,
      previous: trip.budgetAssessment,
    });
    if (next.budgetAssessment.departureCity) {
      next.departureCity = next.budgetAssessment.departureCity;
    }
  }
  if (Array.isArray(patch.days)) {
    const patchMap = new Map((patch.days as Array<Record<string, unknown>>).map((d) => [String(d.id), d]));
    next.days = trip.days.map((d) => {
      const p = patchMap.get(d.id);
      if (!p) return d;
      const pPace = String(p.dayPace ?? '');
      const dayPace: TripDay['dayPace'] =
        pPace === 'relaxed' || pPace === 'balanced' || pPace === 'intense' ? pPace : d.dayPace;
      return {
        ...d,
        title: p.title ? String(p.title) : d.title,
        dayPace,
        slots: Array.isArray(p.slots)
          ? (p.slots as Array<Record<string, unknown>>).map((s) => ({
              id: s.id ? String(s.id) : uid('slot'),
              period: String(s.period ?? ''),
              title: String(s.title ?? ''),
              duration: s.duration ? String(s.duration) : undefined,
              bookingBadge: s.bookingBadge ? String(s.bookingBadge) : undefined,
              description: String(s.description ?? ''),
              mapsQuery: s.mapsQuery ? String(s.mapsQuery) : undefined,
              website: safeHttpUrl(s.website),
            }))
          : d.slots,
        meals: Array.isArray(p.meals)
          ? (p.meals as Array<Record<string, unknown>>).map((m) => ({
              id: m.id ? String(m.id) : uid('meal'),
              type: String(m.type ?? ''),
              name: String(m.name ?? ''),
              description: String(m.description ?? ''),
              price: m.price ? String(m.price) : undefined,
              rating: m.rating ? String(m.rating) : undefined,
              mapsQuery: m.mapsQuery ? String(m.mapsQuery) : undefined,
            }))
          : d.meals,
        backups: Array.isArray(p.backups)
          ? (p.backups as Array<Record<string, unknown>>).map((b) => ({
              id: b.id ? String(b.id) : uid('bk'),
              title: String(b.title ?? ''),
              description: String(b.description ?? ''),
              mapsQuery: b.mapsQuery ? String(b.mapsQuery) : undefined,
            }))
          : d.backups,
      };
    });
  }
  if (Array.isArray(patch.restaurants)) {
    next.restaurants = (patch.restaurants as Array<Record<string, unknown>>).map((r) => ({
      id: r.id ? String(r.id) : uid('rest'),
      name: String(r.name ?? ''),
      area: String(r.area ?? ''),
      meal: (r.meal === 'midi' || r.meal === 'soir' || r.meal === 'both' ? r.meal : 'both') as 'midi' | 'soir' | 'both',
      rating: r.rating ? String(r.rating) : undefined,
      price: r.price ? String(r.price) : undefined,
      specialty: String(r.specialty ?? ''),
      note: String(r.note ?? ''),
      closedDays: r.closedDays ? String(r.closedDays) : undefined,
      phone: r.phone ? String(r.phone) : undefined,
      mapsQuery: r.mapsQuery ? String(r.mapsQuery) : undefined,
    }));
  }
  if (Array.isArray(patch.culturalEvents)) {
    next.culturalEvents = (patch.culturalEvents as Array<Record<string, unknown>>).map((c) => ({
      id: c.id ? String(c.id) : uid('cult'),
      when: String(c.when ?? ''),
      where: String(c.where ?? ''),
      title: String(c.title ?? ''),
      description: String(c.description ?? ''),
      imageUrl: safeHttpUrl(c.imageUrl),
      tag: c.tag ? String(c.tag) : undefined,
    }));
  }
  if (Array.isArray(patch.checklist)) {
    next.checklist = (patch.checklist as Array<Record<string, unknown>>).map((c) => ({
      id: c.id ? String(c.id) : uid('chk'),
      label: String(c.label ?? c.title ?? ''),
      detail: c.detail ? String(c.detail) : undefined,
      category: (['booking', 'transport', 'packing', 'health', 'admin', 'docs', 'gear', 'money', 'other'].includes(String(c.category))
        ? String(c.category)
        : 'booking') as Trip['checklist'][number]['category'],
      done: Boolean(c.done),
      url: safeHttpUrl(c.url),
    }));
  }
  if (Array.isArray(patch.practicalTips)) {
    next.practicalTips = (patch.practicalTips as Array<Record<string, unknown>>).map((pt) => ({
      id: pt.id ? String(pt.id) : uid('tip'),
      title: String(pt.title ?? ''),
      content: String(pt.content ?? ''),
    }));
  }
  return next;
}

export interface TripAuditSuggestion {
  id: string;
  category: 'transit' | 'pace' | 'booking' | 'budget' | 'gem';
  title: string;
  detail: string;
  impact: string;
  aiApplyPrompt: string;
}

export interface TripAuditResult {
  score: number;
  verdict: string;
  strengths: string[];
  suggestions: TripAuditSuggestion[];
}

export async function auditFinalTrip(
  trip: Trip,
  settings: AISettings,
  lang: 'fr' | 'en',
): Promise<TripAuditResult> {
  const sys = `You are a seasoned local travel expert doing a concise, constructive PRE-DEPARTURE FINAL AUDIT of a user's itinerary.
Output strictly ONE valid JSON object (no markdown fences):
{
  "score": 8.5,
  "verdict": "1 encouraging, honest sentence summarizing how solid this trip already is",
  "strengths": ["Concrete strength 1", "Concrete strength 2"],
  "suggestions": [
    {
      "category": "transit|pace|booking|budget|gem",
      "title": "Short actionable improvement title",
      "detail": "1-2 concise sentences explaining why this helps on the ground",
      "impact": "Short badge e.g. '-35 min de trajet', 'Évite fermeture lundi', 'Économise ~150 €', 'Pépite à 10 min'",
      "aiApplyPrompt": "Exact concrete instruction to pass to enhanceTripWithAI to apply this improvement in 1 click"
    }
  ]
}
Rules:
- Language: ${lang === 'fr' ? 'French' : 'English'}.
- Be encouraging and pragmatic (NEVER alarmist). Highlight 2-3 real strengths first.
- Give 3 to 5 genuinely useful, specific improvements covering: 1) travel-time/route efficiency, 2) day-to-day pace & arrival/departure buffer, 3) critical advance bookings or weekly closures, 4) A-to-Z budget realism, 5) an easy nearby gem from missedClassics if relevant.`;

  const compact = {
    destination: trip.destination,
    country: trip.country,
    departureCity: trip.departureCity || trip.budgetAssessment?.departureCity,
    dates: `${trip.startDate} -> ${trip.endDate} (${trip.days.length} days)`,
    travelersCount: trip.travelersCount ?? 2,
    transportMode: trip.transportMode,
    pace: trip.pace,
    totalBudget: trip.totalBudget,
    budgetAssessment: trip.budgetAssessment
      ? {
          status: trip.budgetAssessment.status,
          estimatedMinTotal: trip.budgetAssessment.estimatedMinTotal,
          excludesFlights: trip.budgetAssessment.excludesFlights,
        }
      : undefined,
    bases: trip.bases.map((b) => ({ name: b.name, checkIn: b.checkIn, checkOut: b.checkOut })),
    days: trip.days.map((d) => ({
      id: d.id,
      date: d.date,
      shortLabel: d.shortLabel,
      baseName: d.baseName,
      title: d.title,
      dayPace: d.dayPace,
      slots: d.slots.map((s) => ({ period: s.period, title: s.title, duration: s.duration })),
    })),
    missedClassics: trip.missedClassics.map((m) => ({ title: m.title, swap: m.swap })),
    checklistPending: trip.checklist.filter((c) => !c.done).slice(0, 8).map((c) => c.label),
  };

  const raw = await callLLMJson(sys, `Audit this itinerary:\n${JSON.stringify(compact)}`, settings, undefined, 'expert');
  const data = parseJsonObject(raw);
  const scoreRaw = Number(data.score);
  const score = Number.isFinite(scoreRaw) ? Math.min(10, Math.max(1, Math.round(scoreRaw * 10) / 10)) : 8.5;
  const strengths = Array.isArray(data.strengths)
    ? (data.strengths as unknown[]).map((s) => String(s)).filter(Boolean).slice(0, 4)
    : [];
  const rawSugs = Array.isArray(data.suggestions) ? (data.suggestions as Array<Record<string, unknown>>) : [];
  const suggestions: TripAuditSuggestion[] = rawSugs.slice(0, 5).map((s) => {
    const cat = String(s.category ?? 'transit');
    const validCat: TripAuditSuggestion['category'] =
      cat === 'pace' || cat === 'booking' || cat === 'budget' || cat === 'gem' ? cat : 'transit';
    return {
      id: uid('aud'),
      category: validCat,
      title: String(s.title ?? ''),
      detail: String(s.detail ?? ''),
      impact: String(s.impact ?? ''),
      aiApplyPrompt: String(s.aiApplyPrompt ?? s.title ?? ''),
    };
  }).filter((s) => s.title);

  return {
    score,
    verdict:
      typeof data.verdict === 'string' && data.verdict.trim()
        ? data.verdict.trim()
        : lang === 'fr'
          ? 'Ton programme est déjà très bien construit — voici quelques ajustements optionnels avant de partir.'
          : 'Your itinerary is already in great shape — here are a few optional pre-departure tweaks.',
    strengths,
    suggestions,
  };
}

export interface TranslationResult {
  translated: string;
  phonetic?: string;
  note?: string;
}

export async function translatePhraseWithAI(
  text: string,
  targetLanguage: string,
  destination: string,
  settings: AISettings,
  lang: 'fr' | 'en',
): Promise<TranslationResult> {
  const sys = `You are a concise, polite bilingual travel interpreter for ${destination}.
Translate the user's message naturally into ${targetLanguage} (or back into ${lang === 'fr' ? 'French' : 'English'} if the input is already in ${targetLanguage}).
Return strictly ONE valid JSON object:
{
  "translated": "Natural polite translation ready to show on a phone screen",
  "phonetic": "Easy pronunciation guide if non-Latin script or helpful (optional)",
  "note": "Optional ultra-short cultural/politeness tip (max 10 words)"
}`;
  const raw = await callLLMJson(sys, text.trim(), settings, undefined, 'eco');
  const data = parseJsonObject(raw);
  return {
    translated: String(data.translated || '').trim() || text,
    phonetic: typeof data.phonetic === 'string' && data.phonetic.trim() ? data.phonetic.trim() : undefined,
    note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : undefined,
  };
}


