import { lazy, Suspense, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  ImagePlus,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Utensils,
  Wallet,
} from 'lucide-react';
import type { ActivitySlot, AISettings, BaseAccommodation, MissedClassic, Trip, TripDay } from '../types/trip';
import { uid } from '../types/trip';
import { fetchTripWeather } from '../services/weather';
import { computeDateRangeLabel, optimizeDayRoutes } from '../services/discoveryPlanner';
import { auditFinalTrip, enhanceTripWithAI, isAIConfigured, type TripAuditResult } from '../services/aiPlanner';
import { analyzeTripCoherence } from '../services/coherence';
import { photoCanonicalKey, searchWikimediaPhotos } from '../services/media';
import { estimateSegmentMinutes, formatDurationMinutes, mapsCoordsUrl, mapsSearchUrl, searchPlaces } from '../services/geocoding';
import { safeHttpUrl } from '../utils/urlSafety';
import { useI18n } from '../i18n/useI18n';
import { DayCard } from './DayCard';
import { DayReorderBar } from './DayReorderBar';
import { RestaurantsView } from './RestaurantsView';
import { CultureView } from './CultureView';

const MapView = lazy(() => import('./MapView').then((m) => ({ default: m.MapView })));
import { HighlightsView } from './HighlightsView';
import { MissedClassicsView } from './MissedClassicsView';
import { PracticalView } from './PracticalView';
import { PhotoPickerModal } from './PhotoPickerModal';
import { ShareModal } from './ShareModal';
import { SlotActionModal } from './SlotActionModal';
import { TodayCard } from './TodayCard';
import { Lightbox } from './Lightbox';

export type TripTab = 'programme' | 'carte' | 'restos' | 'culture' | 'highlights' | 'missed' | 'pratique';

interface TripViewProps {
  trip: Trip;
  isSharedPreview?: boolean;
  aiSettings: AISettings;
  onSaveShared?: () => void;
  onBack: () => void;
  onUpdateTrip: (updated: Trip) => void;
  onOpenSettings: () => void;
  onToast: (msg: string) => void;
}

const DEFAULT_BASE_COLORS = ['#e06236', '#14665c', '#2b6cb0', '#b7791f', '#805ad5'];

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T12:00:00Z`).getTime();
  const b = new Date(`${toIso}T12:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

function addDaysIso(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function formatDayLabels(iso: string, lang: 'fr' | 'en'): { shortLabel: string; fullLabel: string } {
  const dObj = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(dObj.getTime())) return { shortLabel: iso, fullLabel: iso };
  const locale = lang === 'fr' ? 'fr-FR' : 'en-US';
  const wdShort = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(dObj).replace('.', '');
  const fullRaw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(dObj);
  return {
    shortLabel: `${wdShort.charAt(0).toUpperCase()}${wdShort.slice(1)}. ${dObj.getUTCDate()}`,
    fullLabel: `${fullRaw.charAt(0).toUpperCase()}${fullRaw.slice(1)}`,
  };
}

export function TripView({
  trip,
  isSharedPreview,
  aiSettings,
  onSaveShared,
  onBack,
  onUpdateTrip,
  onOpenSettings,
  onToast,
}: TripViewProps) {
  const { t, lang } = useI18n();
  const todayIso = new Date().toLocaleDateString('en-CA');
  const todayIdx = trip.days.findIndex((d) => d.date === todayIso);
  const isDuringTrip = todayIdx >= 0;

  const [activeTab, setActiveTab] = useState<TripTab>('programme');
  const [baseFilter, setBaseFilter] = useState<string>('all');
  const [editMode, setEditMode] = useState(false);
  const [revealPrivate, setRevealPrivate] = useState(false);
  const [liveMode, setLiveMode] = useState(isDuringTrip);
  const [liveDayIdx, setLiveDayIdx] = useState(isDuringTrip ? todayIdx : 0);
  const [refreshingWeather, setRefreshingWeather] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [heroPickerOpen, setHeroPickerOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  const [slotAction, setSlotAction] = useState<{ day: TripDay; slot: ActivitySlot; mode: 'move' | 'replace' } | null>(null);
  const [budgetExpanded, setBudgetExpanded] = useState(trip.budgetAssessment?.status === 'unrealistic');
  const [editingBaseId, setEditingBaseId] = useState<string | null>(null);
  const [baseDraft, setBaseDraft] = useState<BaseAccommodation | null>(null);
  const [savingBase, setSavingBase] = useState(false);
  const [reschedulingDates, setReschedulingDates] = useState(false);
  const [newStartDraft, setNewStartDraft] = useState(trip.startDate);
  const [aiAdjustOpen, setAiAdjustOpen] = useState(false);
  const [aiAdjustPrompt, setAiAdjustPrompt] = useState('');
  const [aiAdjustBusy, setAiAdjustBusy] = useState(false);
  const [coherenceOpen, setCoherenceOpen] = useState(false);
  const [reorderDaysOpen, setReorderDaysOpen] = useState(false);
  const [fixingPhotos, setFixingPhotos] = useState(false);
  const [integratingMissedId, setIntegratingMissedId] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditResult, setAuditResult] = useState<TripAuditResult | null>(null);
  const [appliedAuditIds, setAppliedAuditIds] = useState<string[]>([]);
  const [applyingAuditId, setApplyingAuditId] = useState<string | null>(null);

  const aiReady = isAIConfigured(aiSettings);
  const coherenceIssues = useMemo(() => analyzeTripCoherence(trip, lang), [trip, lang]);
  const duplicatePhotoCount = useMemo(() => {
    const seen = new Set<string>();
    if (trip.heroImageUrl) seen.add(trip.heroImageUrl.split('?')[0]);
    let dupes = 0;
    for (const d of trip.days) {
      const u = (d.imageUrl || '').split('?')[0];
      if (!u || seen.has(u)) dupes += 1;
      else seen.add(u);
    }
    for (const mc of trip.missedClassics) {
      const u = (mc.imageUrl || '').split('?')[0];
      if (u && seen.has(u)) dupes += 1;
      else if (u) seen.add(u);
    }
    return dupes;
  }, [trip.heroImageUrl, trip.days, trip.missedClassics]);

  const handleFixDuplicatePhotos = async () => {
    if (fixingPhotos) return;
    setFixingPhotos(true);
    try {
      const used = new Set<string>();
      if (trip.heroImageUrl) used.add(trip.heroImageUrl.split('?')[0]);
      const [p1, p2, p3, p4] = await Promise.all([
        searchWikimediaPhotos(`${trip.destination} landscape`, 20),
        searchWikimediaPhotos(`${trip.destination} ${trip.country} coast architecture`.trim(), 20),
        searchWikimediaPhotos(`${trip.destination} village harbour view`, 16),
        trip.country ? searchWikimediaPhotos(`${trip.country} nature scenery`, 16) : Promise.resolve([]),
      ]);
      const pool = [...p1, ...p2, ...p3, ...p4];
      const takeNext = () => {
        const hit = pool.find((p) => !used.has(p.thumbUrl) && !used.has(photoCanonicalKey(p)));
        if (hit) {
          used.add(hit.thumbUrl);
          used.add(photoCanonicalKey(hit));
        }
        return hit ?? null;
      };

      const nextDays = trip.days.map((d) => {
        const u = (d.imageUrl || '').split('?')[0];
        if (u && !used.has(u)) {
          used.add(u);
          return d;
        }
        const fresh = takeNext();
        return fresh ? { ...d, imageUrl: fresh.thumbUrl, imageCaption: fresh.caption || d.title } : { ...d, imageUrl: '' };
      });
      const nextMissed = trip.missedClassics.map((mc) => {
        const u = (mc.imageUrl || '').split('?')[0];
        if (u && !used.has(u)) {
          used.add(u);
          return mc;
        }
        if (!u) return mc;
        const fresh = takeNext();
        return fresh ? { ...mc, imageUrl: fresh.thumbUrl } : { ...mc, imageUrl: undefined };
      });
      onUpdateTrip({ ...trip, days: nextDays, missedClassics: nextMissed, updatedAt: new Date().toISOString() });
      onToast(lang === 'fr' ? 'Photos uniques mises à jour !' : 'Unique photos updated!');
    } finally {
      setFixingPhotos(false);
    }
  };

  const handleQuickAiAdjust = async (instructionOverride?: string) => {
    const promptText = (instructionOverride ?? aiAdjustPrompt).trim();
    if (!promptText || aiAdjustBusy) return;
    if (!aiReady) {
      onOpenSettings();
      return;
    }
    setAiAdjustBusy(true);
    try {
      const updated = await enhanceTripWithAI(trip, promptText, aiSettings, lang);
      onUpdateTrip(updated);
      setAiAdjustPrompt('');
      setAiAdjustOpen(false);
      onToast(lang === 'fr' ? 'Voyage ajusté avec l’IA !' : 'Trip adjusted with AI!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI error');
    } finally {
      setAiAdjustBusy(false);
    }
  };

  const handleIntegrateMissedWithAI = async (item: MissedClassic) => {
    if (integratingMissedId) return;
    if (!aiReady) {
      onOpenSettings();
      return;
    }
    setIntegratingMissedId(item.id);
    try {
      const instruction =
        lang === 'fr'
          ? `Intègre le classique « ${item.title} » dans la journée la plus proche géographiquement (en minimisant le temps de trajet${item.swap ? ` — piste : ${item.swap}` : ''}). Ajoute-le comme activité concrète dans slots avec durée et mapsQuery, en remplaçant une étape secondaire si la journée devient trop chargée.`
          : `Integrate the classic "${item.title}" into the geographically closest day (minimizing travel time${item.swap ? ` — hint: ${item.swap}` : ''}). Add it as a concrete slot with duration and mapsQuery, swapping out a secondary stop if needed.`;
      const updated = await enhanceTripWithAI(trip, instruction, aiSettings, lang);
      onUpdateTrip({
        ...updated,
        missedClassics: updated.missedClassics.filter((m) => m.id !== item.id),
        updatedAt: new Date().toISOString(),
      });
      setActiveTab('programme');
      onToast(
        lang === 'fr'
          ? `« ${item.title} » intégré au programme !`
          : `"${item.title}" added to your itinerary!`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI error');
    } finally {
      setIntegratingMissedId(null);
    }
  };

  const handleAddMissedToDay = (item: MissedClassic, dayId: string) => {
    const targetDay = trip.days.find((d) => d.id === dayId);
    if (!targetDay) return;
    const newSlot: ActivitySlot = {
      id: uid('slot'),
      period: targetDay.slots.length === 0 ? (lang === 'fr' ? 'Matin' : 'Morning') : (lang === 'fr' ? 'Après-midi' : 'Afternoon'),
      title: item.title,
      duration: '2h',
      description: item.swap || item.why || item.title,
      mapsQuery: `${item.title} ${trip.destination}`.trim(),
    };
    const nextDays = trip.days.map((d) =>
      d.id === dayId ? { ...d, slots: [...d.slots, newSlot] } : d,
    );
    onUpdateTrip({
      ...trip,
      days: nextDays,
      missedClassics: trip.missedClassics.filter((m) => m.id !== item.id),
      updatedAt: new Date().toISOString(),
    });
    jumpToDay(dayId);
    onToast(
      lang === 'fr'
        ? `« ${item.title} » ajouté sur ${targetDay.shortLabel} !`
        : `"${item.title}" added to ${targetDay.shortLabel}!`,
    );
  };

  const handleOptimizeRoutes = () => {
    const ptMap = new Map(trip.mapPoints.map((p) => [p.id, p]));
    const calcTotalMins = (routes: Record<string, string[]>) => {
      let mins = 0;
      for (const ids of Object.values(routes)) {
        for (let i = 0; i < ids.length - 1; i++) {
          const a = ptMap.get(ids[i]);
          const b = ptMap.get(ids[i + 1]);
          if (a && b) mins += estimateSegmentMinutes(a.lat, a.lng, b.lat, b.lng, trip.transportMode);
        }
      }
      return mins;
    };
    const before = calcTotalMins(trip.dayRoutes);
    const nextRoutes = optimizeDayRoutes(trip.dayRoutes, trip.mapPoints);
    const after = calcTotalMins(nextRoutes);
    const saved = Math.max(0, before - after);
    onUpdateTrip({ ...trip, dayRoutes: nextRoutes, updatedAt: new Date().toISOString() });
    if (saved > 0) {
      onToast(
        lang === 'fr'
          ? `Trajets optimisés : ~${formatDurationMinutes(saved, lang)} gagnés !`
          : `Routes optimized: ~${formatDurationMinutes(saved, lang)} saved!`,
      );
    } else if (aiReady) {
      onToast(
        lang === 'fr'
          ? 'L’ordre des étapes est déjà optimal ! Tu peux aussi demander un regroupement géographique par IA dans « Ajuster (IA) ».'
          : 'Stop order is already optimal! You can also ask AI to cluster days further in "Adjust (AI)".',
      );
    } else {
      onToast(lang === 'fr' ? 'L’ordre des étapes est déjà optimal !' : 'Stop order is already optimal!');
    }
  };

  const handleRunFinalAudit = async () => {
    if (auditBusy) return;
    if (!aiReady) {
      onOpenSettings();
      return;
    }
    setAuditOpen(true);
    setAuditBusy(true);
    setAppliedAuditIds([]);
    try {
      const res = await auditFinalTrip(trip, aiSettings, lang);
      setAuditResult(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Audit error');
    } finally {
      setAuditBusy(false);
    }
  };

  const handleApplyAuditSuggestion = async (sugId: string, prompt: string) => {
    if (applyingAuditId) return;
    if (!aiReady) {
      onOpenSettings();
      return;
    }
    setApplyingAuditId(sugId);
    try {
      const updated = await enhanceTripWithAI(trip, prompt, aiSettings, lang);
      onUpdateTrip(updated);
      setAppliedAuditIds((prev) => [...prev, sugId]);
      onToast(lang === 'fr' ? 'Amélioration appliquée !' : 'Improvement applied!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI error');
    } finally {
      setApplyingAuditId(null);
    }
  };

  const handleUpdateBudgetAssumptions = (patch: {
    departureCity?: string;
    outboundTransportPerPerson?: number;
    lodgingPerNight?: number;
    foodPerPersonDay?: number;
    localTransportTotal?: number;
    activitiesTotal?: number;
    miscTotal?: number;
    userBudget?: number;
  }) => {
    if (!trip.budgetAssessment) return;
    const ba = trip.budgetAssessment;
    const nights = Math.max(1, trip.days.length - 1);
    const daysCount = Math.max(1, trip.days.length);
    const pax = Math.max(1, trip.travelersCount ?? ba.travelersCount ?? 2);
    const departureCity = patch.departureCity ?? ba.departureCity ?? trip.departureCity ?? (lang === 'fr' ? 'Paris, France' : 'London, UK');
    const outboundTransportPerPerson = Math.max(0, patch.outboundTransportPerPerson ?? ba.outboundTransportPerPerson ?? 0);
    const lodgingPerNight = Math.max(0, patch.lodgingPerNight ?? ba.lodgingPerNight ?? 80);
    const foodPerPersonDay = Math.max(0, patch.foodPerPersonDay ?? ba.foodPerPersonDay ?? 30);
    const localTransportTotal = Math.max(0, patch.localTransportTotal ?? ba.localTransportTotal ?? 100);
    const activitiesTotal = Math.max(0, patch.activitiesTotal ?? ba.activitiesTotal ?? 60);
    const miscTotal = Math.max(0, patch.miscTotal ?? ba.miscTotal ?? 0);
    const nextUserBudget = patch.userBudget !== undefined ? (patch.userBudget > 0 ? patch.userBudget : undefined) : trip.totalBudget;

    const outboundSum = pax * outboundTransportPerPerson;
    const lodgingSum = nights * lodgingPerNight;
    const foodSum = daysCount * pax * foodPerPersonDay;
    const total = outboundSum + lodgingSum + foodSum + localTransportTotal + activitiesTotal + miscTotal;

    const status: 'realistic' | 'tight' | 'unrealistic' =
      nextUserBudget && nextUserBudget > 0
        ? nextUserBudget < total * 0.9
          ? 'unrealistic'
          : nextUserBudget < total * 1.05
            ? 'tight'
            : 'realistic'
        : 'realistic';

    const excludesFlights = outboundTransportPerPerson <= 0 && ba.excludesFlights === true;
    const breakdown =
      lang === 'fr'
        ? `${ba.outboundTransportMode || `Transport A/R (${departureCity})`} : ${pax} pers. × ${outboundTransportPerPerson} € = ${outboundSum} € · Logement : ${nights} nuits × ${lodgingPerNight} € = ${lodgingSum} € · Repas : ${daysCount} j × ${pax} pers. × ${foodPerPersonDay} €/j = ${foodSum} € · Transports sur place : ${localTransportTotal} € · Activités : ${activitiesTotal} € · Transferts / eSIM / imprévus : ${miscTotal} €`
        : `${ba.outboundTransportMode || `Round-trip (${departureCity})`}: ${pax} pax × €${outboundTransportPerPerson} = €${outboundSum} · Stay: ${nights} nights × €${lodgingPerNight} = €${lodgingSum} · Food: ${daysCount}d × ${pax} pax × €${foodPerPersonDay}/d = €${foodSum} · Local transport: €${localTransportTotal} · Activities: €${activitiesTotal} · Extras: €${miscTotal}`;

    onUpdateTrip({
      ...trip,
      departureCity,
      totalBudget: nextUserBudget,
      budgetAssessment: {
        ...ba,
        status,
        userBudget: nextUserBudget,
        excludesFlights,
        departureCity,
        outboundTransportPerPerson,
        lodgingPerNight,
        foodPerPersonDay,
        localTransportTotal,
        activitiesTotal,
        miscTotal,
        estimatedMinTotal: total,
        breakdown,
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const visibleDays = baseFilter === 'all' ? trip.days : trip.days.filter((d) => d.baseId === baseFilter);
  const safeLiveIdx = Math.min(Math.max(0, liveDayIdx), Math.max(0, trip.days.length - 1));
  const liveDay = trip.days[safeLiveIdx];

  const applyTripDateShift = (sourceTrip: Trip, deltaDays: number): Trip => {
    if (deltaDays === 0) return sourceTrip;
    const nextStart = addDaysIso(sourceTrip.startDate, deltaDays);
    const nextEnd = addDaysIso(sourceTrip.endDate, deltaDays);
    const nextBases = sourceTrip.bases.map((b) => ({
      ...b,
      checkIn: addDaysIso(b.checkIn, deltaDays),
      checkOut: addDaysIso(b.checkOut, deltaDays),
    }));
    const nextDays = sourceTrip.days.map((d) => {
      const shiftedDate = addDaysIso(d.date, deltaDays);
      const { shortLabel, fullLabel } = formatDayLabels(shiftedDate, lang);
      return { ...d, date: shiftedDate, shortLabel, fullLabel };
    });
    const baseById = new Map(nextBases.map((b) => [b.id, b]));
    const nextMapPoints = sourceTrip.mapPoints.map((pt) => {
      const matchingBase = pt.type === 'base' ? baseById.get(pt.id) : undefined;
      return matchingBase
        ? { ...pt, description: `${matchingBase.areaLabel} (${matchingBase.checkIn} → ${matchingBase.checkOut})` }
        : pt;
    });
    return {
      ...sourceTrip,
      startDate: nextStart,
      endDate: nextEnd,
      dateRangeLabel: computeDateRangeLabel(nextStart, nextEnd, lang),
      bases: nextBases,
      days: nextDays,
      mapPoints: nextMapPoints,
      updatedAt: new Date().toISOString(),
    };
  };

  const handleConfirmReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStartDraft) return;
    const delta = diffDaysIso(trip.startDate, newStartDraft);
    if (delta === 0) {
      setReschedulingDates(false);
      return;
    }
    const shifted = applyTripDateShift(trip, delta);
    onUpdateTrip(shifted);
    setReschedulingDates(false);
    onToast(
      lang === 'fr'
        ? `Tout le voyage a été décalé (${shifted.startDate} → ${shifted.endDate})`
        : `Entire trip shifted (${shifted.startDate} → ${shifted.endDate})`,
    );
    // Refresh weather in background for the new dates
    try {
      const withWeather = await fetchTripWeather(shifted.bases, shifted.days, lang);
      onUpdateTrip({ ...shifted, days: withWeather, updatedAt: new Date().toISOString() });
    } catch {
      // ignore offline weather failure
    }
  };

  const handleSaveBase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseDraft || !baseDraft.name.trim()) return;
    const baseIdx = trip.bases.findIndex((b) => b.id === baseDraft.id);
    const oldBase = trip.bases[baseIdx];
    setSavingBase(true);
    try {
      let lat = baseDraft.lat;
      let lng = baseDraft.lng;
      const addrChanged =
        (baseDraft.privateAddress || '') !== (oldBase?.privateAddress || '') ||
        baseDraft.name !== oldBase?.name ||
        baseDraft.areaLabel !== oldBase?.areaLabel;

      if (addrChanged) {
        const query =
          baseDraft.privateAddress?.trim() ||
          `${baseDraft.name.trim()} ${baseDraft.areaLabel.trim()} ${trip.destination}`.trim();
        const hit = (await searchPlaces(query, lang))[0];
        if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lng)) {
          lat = hit.lat;
          lng = hit.lng;
        }
      }

      const updatedBase: BaseAccommodation = {
        ...baseDraft,
        name: baseDraft.name.trim(),
        areaLabel: baseDraft.areaLabel.trim() || trip.destination,
        privateAddress: baseDraft.privateAddress?.trim() || undefined,
        bookingRef: baseDraft.bookingRef?.trim() || undefined,
        mapsQuery: `${baseDraft.name.trim()} ${trip.destination}`.trim(),
        lat,
        lng,
      };

      const startDelta = baseIdx === 0 && oldBase ? diffDaysIso(oldBase.checkIn, updatedBase.checkIn) : 0;

      let nextTrip: Trip = {
        ...trip,
        bases: trip.bases.map((b) => (b.id === updatedBase.id ? updatedBase : b)),
        days: trip.days.map((d) =>
          d.baseId === updatedBase.id ? { ...d, baseName: updatedBase.name } : d,
        ),
        mapPoints: trip.mapPoints.map((pt) =>
          pt.type === 'base' && (pt.id === updatedBase.id || (oldBase && pt.name.includes(oldBase.name)))
            ? {
                ...pt,
                name: `Base: ${updatedBase.name}`,
                lat: updatedBase.lat,
                lng: updatedBase.lng,
                mapsQuery: updatedBase.mapsQuery,
                description: `${updatedBase.areaLabel} (${updatedBase.checkIn} → ${updatedBase.checkOut})`,
              }
            : pt,
        ),
        updatedAt: new Date().toISOString(),
      };

      // If the user shifted the very first base's check-in date, cascade the shift across the rest of the trip!
      if (startDelta !== 0) {
        const shiftedAll = applyTripDateShift(trip, startDelta);
        nextTrip = {
          ...shiftedAll,
          bases: shiftedAll.bases.map((b, i) => (i === 0 ? updatedBase : b)),
          days: shiftedAll.days.map((d) =>
            d.baseId === updatedBase.id ? { ...d, baseName: updatedBase.name } : d,
          ),
          mapPoints: nextTrip.mapPoints.map((pt) => {
            const match = shiftedAll.bases.find((b) => b.id === pt.id);
            if (pt.type === 'base' && match) {
              const target = match.id === updatedBase.id ? updatedBase : match;
              return {
                ...pt,
                name: `Base: ${target.name}`,
                lat: target.lat,
                lng: target.lng,
                mapsQuery: target.mapsQuery,
                description: `${target.areaLabel} (${target.checkIn} → ${target.checkOut})`,
              };
            }
            return pt;
          }),
        };
      }

      onUpdateTrip(nextTrip);
      if (updatedBase.bookingRef || updatedBase.privateAddress) {
        setRevealPrivate(true);
      }
      setEditingBaseId(null);
      setBaseDraft(null);
      onToast(
        startDelta !== 0
          ? lang === 'fr'
            ? `Logement et dates de tout le voyage mis à jour (${nextTrip.startDate} → ${nextTrip.endDate})`
            : `Stay & all trip dates updated (${nextTrip.startDate} → ${nextTrip.endDate})`
          : lang === 'fr'
            ? 'Logement mis à jour'
            : 'Stay updated',
      );
    } finally {
      setSavingBase(false);
    }
  };

  const periodRank = (period: string): number => {
    const p = period.toLowerCase();
    if (p.includes('matin') || p.includes('morning')) return 1;
    if (p.includes('midi') || p.includes('lunch') || p.includes('noon')) return 2;
    if (p.includes('après') || p.includes('apres') || p.includes('afternoon')) return 3;
    if (p.includes('fin') || p.includes('late') || p.includes('coucher') || p.includes('sunset')) return 4;
    if (p.includes('soir') || p.includes('evening') || p.includes('night')) return 5;
    return 3;
  };

  const handleRefreshWeather = async () => {
    setRefreshingWeather(true);
    try {
      const updatedDays = await fetchTripWeather(trip.bases, trip.days, lang);
      onUpdateTrip({ ...trip, days: updatedDays, updatedAt: new Date().toISOString() });
      onToast(t('weatherUpdated'));
    } catch {
      onToast(t('weatherError'));
    } finally {
      setRefreshingWeather(false);
    }
  };

  const handleUpdateDay = (updated: TripDay) => {
    onUpdateTrip({
      ...trip,
      days: trip.days.map((d) => (d.id === updated.id ? updated : d)),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleMoveSlot = (targetDayId: string, newPeriod: string) => {
    if (!slotAction) return;
    const { day: sourceDay, slot } = slotAction;
    const movedSlot: ActivitySlot = { ...slot, period: newPeriod };
    const sortByPeriod = (list: ActivitySlot[]) =>
      [...list].sort((a, b) => periodRank(a.period) - periodRank(b.period));

    const nextDays = trip.days.map((d) => {
      if (sourceDay.id === targetDayId && d.id === sourceDay.id) {
        return { ...d, slots: sortByPeriod(d.slots.map((s) => (s.id === slot.id ? movedSlot : s))) };
      }
      if (d.id === sourceDay.id) {
        return { ...d, slots: d.slots.filter((s) => s.id !== slot.id) };
      }
      if (d.id === targetDayId) {
        return { ...d, slots: sortByPeriod([...d.slots, movedSlot]) };
      }
      return d;
    });
    onUpdateTrip({ ...trip, days: nextDays, updatedAt: new Date().toISOString() });
    const targetDay = trip.days.find((d) => d.id === targetDayId);
    onToast(
      lang === 'fr'
        ? `Activité déplacée vers ${targetDay?.shortLabel ?? ''} (${newPeriod})`
        : `Activity moved to ${targetDay?.shortLabel ?? ''} (${newPeriod})`,
    );
    setSlotAction(null);
  };

  const handleSwapDays = (dayIdA: string, dayIdB: string) => {
    const idxA = trip.days.findIndex((d) => d.id === dayIdA);
    const idxB = trip.days.findIndex((d) => d.id === dayIdB);
    if (idxA < 0 || idxB < 0 || idxA === idxB) return;
    const dayA = trip.days[idxA];
    const dayB = trip.days[idxB];
    // Swap itinerary contents while keeping calendar dates & labels in chronological order
    const nextDays = [...trip.days];
    nextDays[idxA] = {
      ...dayB,
      id: dayA.id,
      date: dayA.date,
      shortLabel: dayA.shortLabel,
      fullLabel: dayA.fullLabel,
      weather: dayA.weather,
    };
    nextDays[idxB] = {
      ...dayA,
      id: dayB.id,
      date: dayB.date,
      shortLabel: dayB.shortLabel,
      fullLabel: dayB.fullLabel,
      weather: dayB.weather,
    };
    onUpdateTrip({ ...trip, days: nextDays, updatedAt: new Date().toISOString() });
    onToast(
      lang === 'fr'
        ? `Jours ${dayA.shortLabel} et ${dayB.shortLabel} intervertis !`
        : `Swapped ${dayA.shortLabel} and ${dayB.shortLabel}!`,
    );
  };

  const handleDragMoveSlotToDay = (sourceDayId: string, slot: ActivitySlot, targetDayId: string) => {
    if (sourceDayId === targetDayId) return;
    const sortByPeriod = (list: ActivitySlot[]) =>
      [...list].sort((a, b) => periodRank(a.period) - periodRank(b.period));
    const nextDays = trip.days.map((d) => {
      if (d.id === sourceDayId) return { ...d, slots: d.slots.filter((s) => s.id !== slot.id) };
      if (d.id === targetDayId) return { ...d, slots: sortByPeriod([...d.slots, slot]) };
      return d;
    });
    onUpdateTrip({ ...trip, days: nextDays, updatedAt: new Date().toISOString() });
    const targetDay = trip.days.find((d) => d.id === targetDayId);
    onToast(
      lang === 'fr'
        ? `« ${slot.title} » déplacée vers ${targetDay?.shortLabel ?? ''}`
        : `Moved "${slot.title}" to ${targetDay?.shortLabel ?? ''}`,
    );
  };

  const handleReplaceSlot = (replacement: ActivitySlot) => {
    if (!slotAction) return;
    const { day: sourceDay, slot } = slotAction;
    const sortByPeriod = (list: ActivitySlot[]) =>
      [...list].sort((a, b) => periodRank(a.period) - periodRank(b.period));
    const nextDays = trip.days.map((d) => {
      if (d.id !== sourceDay.id) return d;
      const exists = d.slots.some((s) => s.id === slot.id);
      return {
        ...d,
        slots: exists
          ? d.slots.map((s) => (s.id === slot.id ? replacement : s))
          : sortByPeriod([...d.slots, replacement]),
      };
    });
    onUpdateTrip({ ...trip, days: nextDays, updatedAt: new Date().toISOString() });
    onToast(lang === 'fr' ? `Activité remplacée par « ${replacement.title} »` : `Replaced with "${replacement.title}"`);
    setSlotAction(null);
  };

  const handleAddDay = () => {
    const last = trip.days[trip.days.length - 1];
    const base = trip.bases[trip.bases.length - 1] ?? { id: 'base-1', name: trip.destination };
    let nextDate = trip.endDate;
    if (last?.date) {
      const d = new Date(`${last.date}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      nextDate = d.toISOString().slice(0, 10);
    }
    const newDay: TripDay = {
      id: uid('day'),
      date: nextDate,
      shortLabel: `J${trip.days.length + 1}`,
      fullLabel: nextDate,
      baseId: base.id,
      baseName: base.name,
      title: lang === 'fr' ? `Nouvelle journée à ${base.name}` : `New day in ${base.name}`,
      imageUrl: '',
      slots: [],
      meals: [],
      backups: [],
    };
    onUpdateTrip({
      ...trip,
      days: [...trip.days, newDay],
      updatedAt: new Date().toISOString(),
    });
  };

  const jumpToDay = (dayId: string) => {
    setActiveTab('programme');
    setBaseFilter('all');
    window.setTimeout(() => {
      document.getElementById(`day-${dayId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const baseColor = (baseId: string) => {
    const idx = trip.bases.findIndex((b) => b.id === baseId);
    const explicit = trip.bases[idx]?.color;
    return explicit || DEFAULT_BASE_COLORS[Math.max(0, idx) % DEFAULT_BASE_COLORS.length];
  };

  const hasPrivateData = trip.bases.some((b) => b.privateAddress || b.bookingRef);

  return (
    <div className="stack-lg animate-in">
      {isSharedPreview && onSaveShared && (
        <div className="callout callout-accent flex-between flex-wrap">
          <div>
            <strong>{t('sharedBannerTitle')}</strong>
            <div className="text-xs text-secondary">{t('sharedBannerDesc')}</div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onSaveShared}>
            {t('saveSharedTrip')}
          </button>
        </div>
      )}

      {/* Hero Header Card */}
      <section className="trip-header-card">
        <div className="trip-hero">
          {trip.heroImageUrl && <img src={trip.heroImageUrl} alt={trip.title} referrerPolicy="no-referrer" />}
          <div className="trip-hero-scrim" />

          <div className="trip-hero-top no-print">
            <button type="button" className="hero-glass-btn" onClick={onBack} aria-label={t('myTrips')}>
              <ArrowLeft size={14} />
              <span className="hide-xs">{t('myTrips')}</span>
            </button>
            <div className="flex-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              {editMode && (
                <button type="button" className="hero-glass-btn" onClick={() => setHeroPickerOpen(true)} aria-label={t('changePhoto')}>
                  <ImagePlus size={14} />
                </button>
              )}
              <button
                type="button"
                id="trip-edit-toggle"
                className={`hero-glass-btn ${editMode ? 'active' : ''}`}
                onClick={() => setEditMode((v) => !v)}
                aria-label={editMode ? t('editingActive') : t('editMode')}
              >
                <Pencil size={13} />
                <span className="hide-xs">{editMode ? t('editingActive') : t('editMode')}</span>
              </button>
              <button
                type="button"
                className="hero-glass-btn"
                onClick={() => void handleRefreshWeather()}
                disabled={refreshingWeather}
                title={t('refreshWeather')}
                aria-label={t('refreshWeather')}
              >
                <RefreshCw size={13} className={refreshingWeather ? 'spin' : undefined} />
              </button>
              <button type="button" id="trip-share-btn" className="hero-glass-btn" onClick={() => setShareOpen(true)}>
                <Share2 size={13} />
                <span>{t('share')}</span>
              </button>
            </div>
          </div>

          <div className="trip-hero-content">
            <div className="flex-row flex-wrap">
              {!isSharedPreview ? (
                <button
                  type="button"
                  className="hero-tag"
                  style={{ cursor: 'pointer', border: '1px solid rgba(255,255,255,0.28)' }}
                  title={lang === 'fr' ? 'Cliquer pour décaler les dates de tout le voyage' : 'Click to shift all trip dates'}
                  onClick={() => {
                    setNewStartDraft(trip.startDate);
                    setReschedulingDates((v) => !v);
                  }}
                >
                  📅 {trip.dateRangeLabel} ✎
                </button>
              ) : (
                <span className="hero-tag">{trip.dateRangeLabel}</span>
              )}
              {!trip.dateRangeLabel.toLowerCase().includes(`${trip.days.length} `) && (
                <span className="hero-tag">
                  {lang === 'fr'
                    ? `${trip.days.length} ${trip.days.length > 1 ? 'jours' : 'jour'}`
                    : `${trip.days.length} ${trip.days.length > 1 ? 'days' : 'day'}`}
                </span>
              )}
              <span className="hero-tag">
                {trip.bases.length} {trip.bases.length > 1 ? 'bases' : 'base'}
              </span>
              {trip.templateBadge && <span className="hero-tag" style={{ background: 'var(--accent)' }}>{trip.templateBadge}</span>}
            </div>
            <h1 className="trip-hero-title">{trip.title}</h1>
            <p className="trip-hero-sub">{trip.subtitle}</p>
          </div>
        </div>

        {/* Inline Full-Trip Date Reschedule Bar */}
        {reschedulingDates && !isSharedPreview && (
          <form
            className="flex-between flex-wrap no-print"
            style={{
              padding: '12px 18px',
              background: 'var(--primary-soft)',
              borderBottom: '1px solid var(--border)',
              gap: 10,
            }}
            onSubmit={(e) => void handleConfirmReschedule(e)}
          >
            <div className="flex-row flex-wrap" style={{ gap: 8 }}>
              <label className="text-xs font-bold text-primary" htmlFor="trip-reschedule-start">
                {lang === 'fr'
                  ? 'Nouvelle date de départ (décale tous les jours & logements) :'
                  : 'New start date (shifts all days & stays):'}
              </label>
              <input
                id="trip-reschedule-start"
                type="date"
                className="input"
                style={{ width: 'auto', padding: '5px 10px' }}
                value={newStartDraft}
                onChange={(e) => setNewStartDraft(e.target.value)}
                required
              />
            </div>
            <div className="flex-row" style={{ gap: 6 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReschedulingDates(false)}>
                {t('cancel')}
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                {lang === 'fr' ? 'Décaler le voyage' : 'Shift trip'}
              </button>
            </div>
          </form>
        )}

        {/* Multi-base Strip */}
        {trip.bases.length > 0 && (
          <div className="bases-strip">
            {trip.bases.map((b, i) => {
              const query = encodeURIComponent(`${b.name} ${trip.destination}`.trim());
              const adults = trip.travelersCount || 2;
              const bookingUrl = `https://www.booking.com/searchresults.html?ss=${query}&checkin=${encodeURIComponent(b.checkIn)}&checkout=${encodeURIComponent(b.checkOut)}&group_adults=${adults}`;
              const airbnbUrl = `https://www.airbnb.com/s/${query}/homes?checkin=${encodeURIComponent(b.checkIn)}&checkout=${encodeURIComponent(b.checkOut)}&adults=${adults}`;
              const isBooked = Boolean(b.bookingRef || b.privateAddress);

              if (editingBaseId === b.id && baseDraft) {
                return (
                  <form key={b.id} className="base-item stack-xs" style={{ gridColumn: '1 / -1' }} onSubmit={(e) => void handleSaveBase(e)}>
                    <div className="form-grid form-grid-2">
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Nom du logement / ville *' : 'Stay / town name *'}
                        value={baseDraft.name}
                        onChange={(e) => setBaseDraft({ ...baseDraft, name: e.target.value })}
                        required
                      />
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Zone / quartier' : 'Area / region'}
                        value={baseDraft.areaLabel}
                        onChange={(e) => setBaseDraft({ ...baseDraft, areaLabel: e.target.value })}
                      />
                      <input
                        type="date"
                        className="input"
                        value={baseDraft.checkIn}
                        onChange={(e) => {
                          const nextIn = e.target.value;
                          const prevLen = Math.max(0, diffDaysIso(baseDraft.checkIn, baseDraft.checkOut));
                          const nextOut = nextIn ? addDaysIso(nextIn, prevLen) : baseDraft.checkOut;
                          setBaseDraft({ ...baseDraft, checkIn: nextIn, checkOut: nextOut });
                        }}
                      />
                      <input
                        type="date"
                        className="input"
                        min={baseDraft.checkIn}
                        value={baseDraft.checkOut}
                        onChange={(e) => setBaseDraft({ ...baseDraft, checkOut: e.target.value })}
                      />
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Code résa / réf. (privé)' : 'Booking ref (private)'}
                        value={baseDraft.bookingRef || ''}
                        onChange={(e) => setBaseDraft({ ...baseDraft, bookingRef: e.target.value })}
                      />
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Adresse exacte (privé, géocodé)' : 'Exact address (private, geocoded)'}
                        value={baseDraft.privateAddress || ''}
                        onChange={(e) => setBaseDraft({ ...baseDraft, privateAddress: e.target.value })}
                      />
                    </div>
                    <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={savingBase}
                        onClick={() => {
                          setEditingBaseId(null);
                          setBaseDraft(null);
                        }}
                      >
                        {t('cancel')}
                      </button>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={savingBase}>
                        {savingBase ? (lang === 'fr' ? 'Enregistrement…' : 'Saving…') : t('save')}
                      </button>
                    </div>
                  </form>
                );
              }

              return (
                <div key={b.id} className="base-item">
                  <div className="flex-row" style={{ alignItems: 'flex-start', minWidth: 0 }}>
                    <span className="base-dot" style={{ background: b.color || DEFAULT_BASE_COLORS[i % DEFAULT_BASE_COLORS.length] }} />
                    <div className="stack-xs" style={{ minWidth: 0 }}>
                      <div className="text-sm font-bold truncate">{b.name}</div>
                      <div className="text-xs text-muted">
                        <span>{b.areaLabel}</span>{' · '}
                        <span style={{ whiteSpace: 'nowrap' }}>{b.checkIn} → {b.checkOut}</span>
                      </div>
                      {!isBooked && (
                        <div className="flex-row flex-wrap no-print" style={{ gap: 6, marginTop: 2 }}>
                          <a
                            href={bookingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="badge badge-info"
                            style={{ textDecoration: 'none' }}
                          >
                            Booking ↗
                          </a>
                          <a
                            href={airbnbUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="badge badge-accent"
                            style={{ textDecoration: 'none' }}
                          >
                            Airbnb ↗
                          </a>
                        </div>
                      )}
                      {revealPrivate && (b.bookingRef || b.privateAddress) && (
                        <div className="text-xs text-primary font-medium stack-xs" style={{ gap: 2 }}>
                          {b.bookingRef && (
                            <div className="flex-row" style={{ gap: 4 }}>
                              <span>Ref: {b.bookingRef}</span>
                              <button
                                type="button"
                                className="btn-icon btn-icon-sm"
                                style={{ width: 22, height: 22 }}
                                aria-label={lang === 'fr' ? 'Copier la référence' : 'Copy ref'}
                                onClick={() => {
                                  void navigator.clipboard?.writeText(b.bookingRef!).then(() => {
                                    onToast(lang === 'fr' ? 'Référence copiée' : 'Reference copied');
                                  });
                                }}
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          )}
                          {b.privateAddress && (
                            <div className="flex-row" style={{ gap: 4 }}>
                              <span>{b.privateAddress}</span>
                              <button
                                type="button"
                                className="btn-icon btn-icon-sm"
                                style={{ width: 22, height: 22 }}
                                aria-label={lang === 'fr' ? 'Copier l’adresse' : 'Copy address'}
                                onClick={() => {
                                  void navigator.clipboard?.writeText(b.privateAddress!).then(() => {
                                    onToast(lang === 'fr' ? 'Adresse copiée' : 'Address copied');
                                  });
                                }}
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex-row" style={{ gap: 2, flexShrink: 0 }}>
                    {!isSharedPreview && (
                      <button
                        type="button"
                        className="btn-icon btn-icon-sm no-print"
                        title={lang === 'fr' ? 'Modifier le logement / réf.' : 'Edit stay / booking ref'}
                        aria-label={lang === 'fr' ? `Modifier ${b.name}` : `Edit ${b.name}`}
                        onClick={() => {
                          setEditingBaseId(b.id);
                          setBaseDraft({ ...b });
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                    )}
                    <a
                      href={b.privateAddress ? mapsSearchUrl(b.privateAddress) : b.mapsQuery ? mapsSearchUrl(b.mapsQuery) : mapsCoordsUrl(b.lat, b.lng, b.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-icon btn-icon-sm"
                      title="GPS"
                      aria-label={`GPS ${b.name}`}
                    >
                      <MapPin size={15} />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Quick Links, Sur place toggle & Private Toggle */}
        {(trip.days.length > 0 || trip.quickLinks.length > 0 || hasPrivateData) && (
          <div className="quick-links-bar hide-scrollbar no-print">
            {trip.days.length > 0 && (
              <button
                type="button"
                id="trip-live-mode-btn"
                className={`quick-link-pill ${liveMode ? 'primary' : ''}`}
                onClick={() => setLiveMode((v) => !v)}
              >
                <Navigation size={12} />
                {lang === 'fr' ? 'Sur place' : 'On the road'}
              </button>
            )}
            {!isSharedPreview && (
              <button
                type="button"
                id="trip-ai-adjust-btn"
                className={`quick-link-pill ${aiAdjustOpen ? 'primary' : ''}`}
                onClick={() => setAiAdjustOpen((v) => !v)}
              >
                <Sparkles size={12} />
                {lang === 'fr' ? 'Ajuster (IA)' : 'Adjust (AI)'}
              </button>
            )}
            {!isSharedPreview && trip.days.length > 0 && (
              <button
                type="button"
                id="trip-final-audit-btn"
                className={`quick-link-pill ${auditOpen ? 'primary' : ''}`}
                disabled={auditBusy}
                onClick={() => {
                  if (auditOpen) {
                    setAuditOpen(false);
                  } else if (auditResult) {
                    setAuditOpen(true);
                  } else {
                    void handleRunFinalAudit();
                  }
                }}
              >
                {auditBusy ? <Loader2 size={12} className="spin" /> : <CheckCircle2 size={12} />}
                {lang === 'fr' ? 'Audit final' : 'Final audit'}
              </button>
            )}
            {trip.quickLinks.length > 0 && (
              <span
                aria-hidden="true"
                style={{ width: 1, height: 18, background: 'var(--border-strong)', margin: '0 2px', flexShrink: 0 }}
              />
            )}
            {trip.quickLinks.map((ql) => {
              const safeUrl = safeHttpUrl(ql.url);
              if (!safeUrl) return null;
              return (
                <a
                  key={ql.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="quick-link-pill"
                >
                  <span>{ql.label}</span>
                  <ExternalLink size={11} style={{ opacity: 0.65 }} />
                </a>
              );
            })}
            {hasPrivateData && (
              <button
                type="button"
                className="quick-link-pill"
                style={{ marginLeft: 'auto' }}
                onClick={() => setRevealPrivate((v) => !v)}
              >
                {revealPrivate ? <EyeOff size={13} /> : <Eye size={13} />}
                {revealPrivate ? t('hidePrivate') : t('showPrivate')}
              </button>
            )}
          </div>
        )}
      </section>

      {/* 1-Click Duplicate/Missing Photo Auto-Repair Banner (for existing trips) */}
      {duplicatePhotoCount > 0 && !isSharedPreview && (
        <section className="callout callout-info flex-between flex-wrap no-print" style={{ gap: 10 }}>
          <span className="text-xs font-medium">
            {lang === 'fr'
              ? `${duplicatePhotoCount} ${duplicatePhotoCount > 1 ? 'photos en double ou manquantes détectées' : 'photo en double ou manquante détectée'} sur ce voyage.`
              : `${duplicatePhotoCount} duplicate or missing ${duplicatePhotoCount > 1 ? 'photos' : 'photo'} detected on this trip.`}
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={fixingPhotos}
            onClick={() => void handleFixDuplicatePhotos()}
          >
            {fixingPhotos ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
            {lang === 'fr' ? 'Remplacer par des photos uniques' : 'Replace with unique photos'}
          </button>
        </section>
      )}

      {/* Proactive Coherence Check Banner */}
      {coherenceIssues.length > 0 && !isSharedPreview && (
        <section className="callout callout-warning no-print" style={{ alignItems: 'flex-start' }}>
          <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="stack-xs" style={{ flex: 1 }}>
            <div className="flex-between flex-wrap" style={{ gap: 8 }}>
              <strong className="text-sm">
                {lang === 'fr'
                  ? `Contrôle cohérence : ${coherenceIssues.length} ${coherenceIssues.length > 1 ? 'points à vérifier' : 'point à vérifier'}`
                  : `Itinerary check: ${coherenceIssues.length} ${coherenceIssues.length > 1 ? 'items to review' : 'item to review'}`}
              </strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                onClick={() => setCoherenceOpen((v) => !v)}
              >
                {coherenceOpen
                  ? lang === 'fr' ? 'Masquer' : 'Hide'
                  : lang === 'fr' ? 'Voir & corriger' : 'Review & fix'}
              </button>
            </div>
            {coherenceOpen && (
              <div className="stack-xs" style={{ paddingTop: 4 }}>
                {coherenceIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="flex-between flex-wrap"
                    style={{
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div className="text-xs font-bold">{issue.title}</div>
                      <div className="text-xs text-secondary">{issue.detail}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={aiAdjustBusy}
                      onClick={() => void handleQuickAiAdjust(issue.aiFixPrompt)}
                    >
                      {aiAdjustBusy ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
                      {lang === 'fr' ? 'Corriger (IA)' : 'Fix (AI)'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Always-Accessible Inline AI Adjustment Panel */}
      {aiAdjustOpen && !isSharedPreview && (
        <section className="card card-pad stack-sm no-print" style={{ borderColor: 'var(--primary)' }}>
          <div className="flex-between flex-wrap" style={{ gap: 8 }}>
            <div className="flex-row">
              <Sparkles size={16} className="text-primary" />
              <strong className="text-sm">
                {lang === 'fr'
                  ? 'Modifier tes choix ou le programme avec l’IA'
                  : 'Adjust your preferences or itinerary with AI'}
              </strong>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAiAdjustOpen(false)}>
              {t('close')}
            </button>
          </div>
          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
            {(lang === 'fr'
              ? [
                  'Ajoute un peu de ville et de patrimoine dans le programme',
                  'Élargis le rayon de trajet jusqu’à 30 min par étape',
                  'Recalcule le budget complet A à Z (vols/train depuis chez moi inclus)',
                  'Rends le programme globalement plus tranquille',
                ]
              : [
                  'Include some city and historic heritage stops',
                  'Widen driving radius up to 30 min per leg',
                  'Recalculate full A-to-Z budget (incl. flights/train from home)',
                  'Make the overall pace more relaxed',
                ]
            ).map((preset) => (
              <button
                key={preset}
                type="button"
                className="chip"
                disabled={aiAdjustBusy}
                onClick={() => void handleQuickAiAdjust(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <form
            className="flex-row"
            style={{ gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              void handleQuickAiAdjust();
            }}
          >
            <input
              className="input"
              style={{ flex: 1 }}
              value={aiAdjustPrompt}
              onChange={(e) => setAiAdjustPrompt(e.target.value)}
              disabled={aiAdjustBusy}
              placeholder={
                lang === 'fr'
                  ? 'Ex : « Ajoute La Valette le jour 2 », « Départ depuis Lyon », « Baisse le budget repas »…'
                  : 'E.g. “Add Valletta on day 2”, “Departing from Lyon”, “Lower food budget”…'
              }
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={aiAdjustBusy || !aiAdjustPrompt.trim()}>
              {aiAdjustBusy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              {lang === 'fr' ? 'Appliquer' : 'Apply'}
            </button>
          </form>
        </section>
      )}

      {/* Optional Final Pre-Departure Audit Panel */}
      {auditOpen && !isSharedPreview && (
        <section className="card card-pad stack-sm no-print" style={{ borderColor: 'var(--primary)' }}>
          <div className="flex-between flex-wrap" style={{ gap: 8 }}>
            <div className="flex-row" style={{ gap: 6 }}>
              <CheckCircle2 size={17} className="text-primary" />
              <strong className="text-sm">
                {lang === 'fr' ? 'Audit final avant départ (IA Expert)' : 'Pre-departure Final Audit (AI Expert)'}
              </strong>
              {auditResult && !auditBusy && (
                <span className="badge badge-primary">{auditResult.score}/10</span>
              )}
            </div>
            <div className="flex-row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={auditBusy}
                onClick={() => void handleRunFinalAudit()}
              >
                <RefreshCw size={12} className={auditBusy ? 'spin' : ''} />
                {lang === 'fr' ? 'Relancer' : 'Re-run'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAuditOpen(false)}>
                {t('close')}
              </button>
            </div>
          </div>

          {auditBusy ? (
            <div className="flex-row text-sm text-secondary" style={{ padding: '10px 0', gap: 8 }}>
              <Loader2 size={16} className="spin text-primary" />
              <span>
                {lang === 'fr'
                  ? 'Analyse complète en cours (trajets, rythme, réservations, budget, pépites proches)…'
                  : 'Running full pre-departure check (routes, pace, bookings, budget, nearby gems)…'}
              </span>
            </div>
          ) : auditResult ? (
            <div className="stack-sm">
              <p className="text-sm font-medium">{auditResult.verdict}</p>

              {auditResult.strengths.length > 0 && (
                <div
                  className="stack-xs"
                  style={{
                    background: 'var(--surface-2)',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-md)',
                  }}
                >
                  <span className="text-xs font-bold text-primary" style={{ textTransform: 'uppercase' }}>
                    {lang === 'fr' ? 'Points forts déjà validés' : 'What already works great'}
                  </span>
                  {auditResult.strengths.map((st, idx) => (
                    <div key={idx} className="text-xs text-secondary">
                      ✓ {st}
                    </div>
                  ))}
                </div>
              )}

              {auditResult.suggestions.length > 0 && (
                <div className="stack-xs">
                  <span className="text-xs font-bold text-muted" style={{ textTransform: 'uppercase' }}>
                    {lang === 'fr' ? 'Pistes d’amélioration optionnelles (1 clic)' : 'Optional improvements (1-click)'}
                  </span>
                  {auditResult.suggestions.map((sug) => {
                    const done = appliedAuditIds.includes(sug.id);
                    const busy = applyingAuditId === sug.id;
                    return (
                      <div
                        key={sug.id}
                        className="flex-between flex-wrap"
                        style={{
                          gap: 8,
                          padding: '8px 10px',
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--surface)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 200 }} className="stack-xs">
                          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                            <strong className="text-xs">{sug.title}</strong>
                            {sug.impact && <span className="badge badge-info">{sug.impact}</span>}
                          </div>
                          <div className="text-xs text-secondary">{sug.detail}</div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-sm ${done ? 'btn-ghost' : 'btn-primary'}`}
                          disabled={done || Boolean(applyingAuditId)}
                          onClick={() => void handleApplyAuditSuggestion(sug.id, sug.aiApplyPrompt)}
                        >
                          {busy ? (
                            <Loader2 size={12} className="spin" />
                          ) : done ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <Sparkles size={12} />
                          )}
                          {done
                            ? lang === 'fr' ? 'Appliqué' : 'Applied'
                            : lang === 'fr' ? 'Appliquer' : 'Apply'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex-row" style={{ justifyContent: 'flex-end', paddingTop: 2 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setAuditOpen(false);
                    onToast(lang === 'fr' ? 'Voyage validé — bon départ !' : 'Trip validated — have a great trip!');
                  }}
                >
                  <CheckCircle2 size={13} />
                  {lang === 'fr' ? 'Parfait, je valide mon voyage' : 'Looks great, finalize trip'}
                </button>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* On-the-Road Live Today Card */}
      {liveMode && liveDay && (
        <TodayCard
          trip={trip}
          day={liveDay}
          dayIndex={safeLiveIdx}
          isLiveToday={isDuringTrip && safeLiveIdx === todayIdx}
          isDuringTrip={isDuringTrip}
          aiSettings={aiSettings}
          aiBusy={aiAdjustBusy}
          onStepDay={(delta) => setLiveDayIdx((i) => Math.min(trip.days.length - 1, Math.max(0, i + delta)))}
          onJumpToday={isDuringTrip ? () => setLiveDayIdx(todayIdx) : undefined}
          onClose={() => setLiveMode(false)}
          onJumpToDay={jumpToDay}
          onReplaceSlot={(day, slot) => setSlotAction({ day, slot, mode: 'replace' })}
          onQuickAiSos={!isSharedPreview ? (prompt) => void handleQuickAiAdjust(prompt) : undefined}
          onAddExpense={
            !isSharedPreview
              ? (expense) =>
                  onUpdateTrip({
                    ...trip,
                    expenses: [...(trip.expenses ?? []), expense],
                    updatedAt: new Date().toISOString(),
                  })
              : undefined
          }
          onDeleteExpense={
            !isSharedPreview
              ? (expenseId) =>
                  onUpdateTrip({
                    ...trip,
                    expenses: (trip.expenses ?? []).filter((e) => e.id !== expenseId),
                    updatedAt: new Date().toISOString(),
                  })
              : undefined
          }
          onToast={onToast}
        />
      )}

      {/* Collapsible Full A-to-Z Budget & Realism Assessment Banner + Detailed Simulator */}
      {trip.budgetAssessment && (() => {
        const ba = trip.budgetAssessment;
        const nights = Math.max(1, trip.days.length - 1);
        const daysCount = Math.max(1, trip.days.length);
        const pax = Math.max(1, trip.travelersCount ?? ba.travelersCount ?? 2);
        const depCity = ba.departureCity || trip.departureCity || (lang === 'fr' ? 'Paris, France' : 'London, UK');
        const isLegacyNoFlights = ba.excludesFlights === true && !(ba.outboundTransportPerPerson && ba.outboundTransportPerPerson > 0);
        const outboundTotal = (ba.outboundTransportPerPerson ?? 0) * pax;
        const lodgingTotal = (ba.lodgingPerNight ?? 0) * nights;
        const foodTotal = (ba.foodPerPersonDay ?? 0) * daysCount * pax;
        const localTotal = ba.localTransportTotal ?? 0;
        const actTotal = ba.activitiesTotal ?? 0;
        const miscTotal = ba.miscTotal ?? 0;
        const delta = trip.totalBudget && trip.totalBudget > 0 ? trip.totalBudget - ba.estimatedMinTotal : null;
        const perPerson = Math.round(ba.estimatedMinTotal / pax);

        const itemizedRows = [
          {
            label: ba.outboundTransportMode || (lang === 'fr' ? `Transport A/R depuis ${depCity}` : `Round-trip from ${depCity}`),
            formula: `${pax} ${lang === 'fr' ? 'pers.' : 'pax'} × ${ba.outboundTransportPerPerson ?? 0} €`,
            amount: outboundTotal,
            show: !isLegacyNoFlights || outboundTotal > 0,
          },
          {
            label: lang === 'fr' ? 'Hébergement' : 'Accommodation',
            formula: `${nights} ${lang === 'fr' ? (nights > 1 ? 'nuits' : 'nuit') : (nights > 1 ? 'nights' : 'night')} × ${ba.lodgingPerNight ?? 0} €`,
            amount: lodgingTotal,
            show: ba.lodgingPerNight != null,
          },
          {
            label: lang === 'fr' ? 'Repas' : 'Meals',
            formula: `${daysCount} j × ${pax} ${lang === 'fr' ? 'pers.' : 'pax'} × ${ba.foodPerPersonDay ?? 0} €`,
            amount: foodTotal,
            show: ba.foodPerPersonDay != null,
          },
          {
            label: lang === 'fr' ? 'Transports sur place' : 'Local transport',
            formula: lang === 'fr' ? 'Trains / location / essence / bus' : 'Trains / rental / fuel / transit',
            amount: localTotal,
            show: ba.localTransportTotal != null,
          },
          {
            label: lang === 'fr' ? 'Activités & entrées' : 'Activities & tickets',
            formula: lang === 'fr' ? 'Musées, parcs, excursions' : 'Museums, parks, excursions',
            amount: actTotal,
            show: ba.activitiesTotal != null,
          },
          {
            label: lang === 'fr' ? 'Transferts aéroport, eSIM & imprévus' : 'Airport transfers, eSIM & extras',
            formula: lang === 'fr' ? 'Assurance, taxes, data' : 'Insurance, taxes, data',
            amount: miscTotal,
            show: miscTotal > 0 || !isLegacyNoFlights,
          },
        ].filter((r) => r.show);

        return (
          <section
            className={`callout ${
              ba.status === 'unrealistic' || ba.status === 'tight' || isLegacyNoFlights
                ? 'callout-warning'
                : 'callout-primary'
            }`}
            style={{ alignItems: 'flex-start' }}
          >
            <Wallet size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="stack-xs" style={{ flex: 1 }}>
              <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                <strong className="text-sm">
                  {ba.status === 'unrealistic'
                    ? lang === 'fr'
                      ? 'Budget tout compris insuffisant pour ce voyage'
                      : 'All-in budget too low for this trip'
                    : ba.status === 'tight'
                      ? lang === 'fr'
                        ? 'Budget tout compris serré — faisable avec arbitrages'
                        : 'Tight all-in budget — feasible with adjustments'
                      : lang === 'fr'
                        ? 'Budget complet (A à Z) réaliste'
                        : 'Realistic all-in (A-to-Z) budget'}
                </strong>
                <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                  <span className="badge badge-neutral">
                    {isLegacyNoFlights
                      ? lang === 'fr' ? 'Ancien calcul (hors vols)' : 'Legacy (excl. flights)'
                      : lang === 'fr' ? `Tout compris · départ ${depCity}` : `All-in · from ${depCity}`}
                  </span>
                  {trip.totalBudget && (
                    <span className="badge badge-neutral">
                      {lang === 'fr' ? `Visé : ${trip.totalBudget} €` : `Target: €${trip.totalBudget}`}
                    </span>
                  )}
                  <span className="badge badge-primary">
                    {lang === 'fr'
                      ? `Estimé : ${ba.estimatedMinTotal} € (~${perPerson} €/pers.)`
                      : `Est.: €${ba.estimatedMinTotal} (~€${perPerson}/pax)`}
                  </span>
                  {delta !== null && delta < 0 && (
                    <span className="badge badge-accent">
                      {lang === 'fr' ? `Manque ~${Math.abs(delta)} €` : `Short ~€${Math.abs(delta)}`}
                    </span>
                  )}
                  {delta !== null && delta >= 0 && !isLegacyNoFlights && (
                    <span className="badge badge-info">
                      {lang === 'fr' ? `Marge +${delta} €` : `Margin +€${delta}`}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                    onClick={() => setBudgetExpanded((v) => !v)}
                  >
                    {budgetExpanded
                      ? lang === 'fr' ? 'Réduire' : 'Hide'
                      : lang === 'fr' ? 'Détail A à Z & simulateur' : 'A-to-Z details & simulator'}
                  </button>
                </div>
              </div>

              {isLegacyNoFlights && !isSharedPreview && (
                <div className="flex-between flex-wrap no-print" style={{ gap: 8, paddingTop: 4 }}>
                  <span className="text-xs text-secondary">
                    {lang === 'fr'
                      ? 'Ce voyage a été estimé sans le transport depuis chez vous. Recalcule-le de A à Z en 1 clic :'
                      : 'This trip was estimated without round-trip transport from home. Recalculate A-to-Z in 1 click:'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={aiAdjustBusy}
                    onClick={() =>
                      void handleQuickAiAdjust(
                        lang === 'fr'
                          ? `Recalcule le budget complet de A à Z en incluant obligatoirement le transport aller-retour depuis ${depCity} (vols/train + bagages), les logements, repas, transports sur place, activités et transferts/eSIM/imprévus. Sois 100 % honnête si le budget visé est insuffisant.`
                          : `Recalculate the complete A-to-Z budget including round-trip transport from ${depCity} (flights/train + baggage), lodging, meals, local transit, activities, and transfers/eSIM/extras. Be 100% honest if target budget is too low.`,
                      )
                    }
                  >
                    {aiAdjustBusy ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
                    {lang === 'fr' ? 'Recalculer A à Z (vols/train inclus)' : 'Recalculate A-to-Z (incl. flights)'}
                  </button>
                </div>
              )}

              {budgetExpanded && (
                <div className="stack-sm" style={{ paddingTop: 6 }}>
                  {/* Itemized A-to-Z Table */}
                  {itemizedRows.length > 0 && (
                    <div
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        padding: '8px 10px',
                      }}
                      className="stack-xs"
                    >
                      {itemizedRows.map((row) => (
                        <div
                          key={row.label}
                          className="flex-between"
                          style={{ gap: 8, fontSize: '0.78rem', paddingBottom: 4, borderBottom: '1px dashed var(--border)' }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="font-semibold">{row.label}</div>
                            <div className="text-xs text-muted">{row.formula}</div>
                          </div>
                          <strong style={{ whiteSpace: 'nowrap' }}>{row.amount} €</strong>
                        </div>
                      ))}
                      <div className="flex-between" style={{ gap: 8, fontSize: '0.82rem', paddingTop: 2 }}>
                        <strong>
                          {lang === 'fr'
                            ? `Total estimé (${pax} pers. · ${daysCount} j)`
                            : `Estimated total (${pax} pax · ${daysCount}d)`}
                        </strong>
                        <strong>
                          {ba.estimatedMinTotal} € ({perPerson} €/pers.)
                        </strong>
                      </div>
                    </div>
                  )}

                  {!isSharedPreview && (
                    <div className="form-grid form-grid-2 no-print" style={{ gap: 8, paddingTop: 2 }}>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr' ? 'Ville de départ' : 'Departure city'}
                        </span>
                        <input
                          type="text"
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={depCity}
                          onChange={(e) => handleUpdateBudgetAssumptions({ departureCity: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr'
                            ? `Transport A/R depuis chez vous (€ / pers. · ${pax} pers.)`
                            : `Round-trip from home (€ / pax · ${pax} pax)`}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={20}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={ba.outboundTransportPerPerson ?? 0}
                          onChange={(e) => handleUpdateBudgetAssumptions({ outboundTransportPerPerson: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr'
                            ? `Logement (€ / nuit · ${nights} nuits)`
                            : `Stay (€ / night · ${nights} nights)`}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={5}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={ba.lodgingPerNight ?? 80}
                          onChange={(e) => handleUpdateBudgetAssumptions({ lodgingPerNight: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr'
                            ? `Repas (€ / pers. / jour · ${pax} pers.)`
                            : `Food (€ / person / day · ${pax} pax)`}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={5}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={ba.foodPerPersonDay ?? 30}
                          onChange={(e) => handleUpdateBudgetAssumptions({ foodPerPersonDay: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr' ? 'Transports sur place + essence (€)' : 'Local transport + fuel (€)'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={10}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={ba.localTransportTotal ?? 100}
                          onChange={(e) => handleUpdateBudgetAssumptions({ localTransportTotal: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr' ? 'Activités & entrées (€)' : 'Activities & tickets (€)'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={10}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={ba.activitiesTotal ?? 60}
                          onChange={(e) => handleUpdateBudgetAssumptions({ activitiesTotal: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr' ? 'Transferts aéroport / eSIM / imprévus (€)' : 'Transfers / eSIM / extras (€)'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={10}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={ba.miscTotal ?? 0}
                          onChange={(e) => handleUpdateBudgetAssumptions({ miscTotal: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label" style={{ fontSize: '0.72rem' }}>
                          {lang === 'fr' ? 'Ton budget visé total (€)' : 'Your total target budget (€)'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={100}
                          className="input"
                          style={{ padding: '5px 9px' }}
                          value={trip.totalBudget ?? ''}
                          placeholder={lang === 'fr' ? 'Non défini' : 'Not set'}
                          onChange={(e) => handleUpdateBudgetAssumptions({ userBudget: Number(e.target.value) || 0 })}
                        />
                      </label>
                    </div>
                  )}
                  {ba.advice && (
                    <div className="text-xs font-medium">{ba.advice}</div>
                  )}
                  {ba.alternatives && ba.alternatives.length > 0 && (
                    <ul style={{ margin: '2px 0 0 18px', padding: 0 }} className="stack-xs text-xs text-secondary">
                      {ba.alternatives.map((alt, idx) => (
                        <li key={idx}>{alt}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* Interactive Weather Strip (scoped to Itinerary tab for cleaner mobile navigation) */}
      {activeTab === 'programme' && (
        <section className="stack-xs no-print">
          <div className="flex-between">
            <span className="text-xs font-bold text-muted" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {t('weatherStripTitle')}
            </span>
            {trip.days[0]?.weather?.isSeasonalAverage && (
              <span className="badge badge-info">{t('seasonalBadge')}</span>
            )}
          </div>
          <div className="weather-strip hide-scrollbar">
            {trip.days.map((d) => (
              <button key={d.id} type="button" className="weather-tile" onClick={() => jumpToDay(d.id)}>
                <span className="text-xs font-bold text-muted">{d.shortLabel}</span>
                <span className="text-sm font-bold">
                  {d.weather ? `${d.weather.icon} ${d.weather.tempMax}°` : '·'}
                </span>
                <span className="text-xs text-muted truncate" style={{ maxWidth: '100%' }}>
                  {d.weather ? `${d.weather.precipProb}% · ` : ''}{d.baseName}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Desktop Tabs */}
      <nav className="desktop-tabs no-print" aria-label="Sections">
        {(
          [
            ['programme', 'tabItinerary'],
            ['carte', 'tabMap'],
            ['restos', 'tabRestaurants'],
            ['culture', 'tabCulture'],
            ['highlights', 'tabHighlights'],
            ['missed', 'tabMissed'],
            ['pratique', 'tabPractical'],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            id={`tab-btn-${id}`}
            className={`tab-btn ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            {t(key)}
          </button>
        ))}
      </nav>

      {/* Mobile Sub-pills for Highlights / Missed */}
      {(activeTab === 'programme' || activeTab === 'highlights' || activeTab === 'missed') && (
        <div className="mobile-subtabs hide-scrollbar no-print">
          <button type="button" className={`chip ${activeTab === 'programme' ? 'active' : ''}`} onClick={() => setActiveTab('programme')}>
            {t('tabItinerary')}
          </button>
          <button type="button" className={`chip ${activeTab === 'highlights' ? 'active' : ''}`} onClick={() => setActiveTab('highlights')}>
            {t('tabHighlights')}
          </button>
          <button type="button" className={`chip ${activeTab === 'missed' ? 'active' : ''}`} onClick={() => setActiveTab('missed')}>
            {t('tabMissed')}
          </button>
        </div>
      )}

      {/* Active Tab Content */}
      {activeTab === 'programme' && (
        <section className="stack-md animate-in">
          <div className="flex-between flex-wrap">
            {trip.bases.length > 1 ? (
              <div className="flex-row flex-wrap">
                <button
                  type="button"
                  className={`chip ${baseFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setBaseFilter('all')}
                >
                  {t('allBases')}
                </button>
                {trip.bases.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`chip ${baseFilter === b.id ? 'active' : ''}`}
                    onClick={() => setBaseFilter(b.id)}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            ) : <div />}

            <div className="flex-row flex-wrap" style={{ gap: 6 }}>
              {Object.keys(trip.dayRoutes).length > 0 && !isSharedPreview && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm no-print"
                  onClick={handleOptimizeRoutes}
                  title={lang === 'fr' ? 'Réordonne les étapes de chaque jour pour minimiser les km/minutes' : 'Reorders stops within each day to minimize travel time'}
                >
                  <Navigation size={14} />
                  {lang === 'fr' ? 'Optimiser les trajets' : 'Optimize routes'}
                </button>
              )}
              {trip.days.length > 1 && !isSharedPreview && (
                <button
                  type="button"
                  className={`btn btn-sm ${reorderDaysOpen ? 'btn-primary' : 'btn-secondary'} no-print`}
                  onClick={() => setReorderDaysOpen((v) => !v)}
                >
                  <GripVertical size={14} />
                  {lang === 'fr' ? 'Intervertir les jours' : 'Swap days'}
                </button>
              )}
              {editMode && (
                <button type="button" className="btn btn-primary btn-sm" onClick={handleAddDay}>
                  <Plus size={14} />
                  {t('addDay')}
                </button>
              )}
            </div>
          </div>

          {reorderDaysOpen && trip.days.length > 1 && !isSharedPreview && (
            <DayReorderBar
              days={trip.days}
              onSwapDays={handleSwapDays}
              onClose={() => setReorderDaysOpen(false)}
            />
          )}

          <div className="stack-md">
            {visibleDays.map((day) => {
              const routeIds = trip.dayRoutes[day.id] ?? [];
              let totalMins = 0;
              if (routeIds.length >= 2) {
                const ptMap = new Map(trip.mapPoints.map((p) => [p.id, p]));
                for (let i = 0; i < routeIds.length - 1; i++) {
                  const a = ptMap.get(routeIds[i]);
                  const b = ptMap.get(routeIds[i + 1]);
                  if (a && b) {
                    totalMins += estimateSegmentMinutes(a.lat, a.lng, b.lat, b.lng, trip.transportMode);
                  }
                }
              }
              const dailyTravelLabel =
                totalMins > 0
                  ? `~${formatDurationMinutes(totalMins, lang)} ${lang === 'fr' ? 'de trajet' : 'travel'}`
                  : undefined;

              return (
                <DayCard
                  key={day.id}
                  day={day}
                  baseColor={baseColor(day.baseId)}
                  dailyTravelLabel={dailyTravelLabel}
                  destination={trip.destination}
                  editMode={editMode}
                  onUpdate={handleUpdateDay}
                  onDeleteDay={() =>
                    onUpdateTrip({
                      ...trip,
                      days: trip.days.filter((d) => d.id !== day.id),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  onLightbox={(src, caption) => setLightbox({ src, caption })}
                  onSlotAction={(slot, mode) => setSlotAction({ day, slot, mode })}
                  onMoveSlotToDay={(slot, targetDayId) => handleDragMoveSlotToDay(day.id, slot, targetDayId)}
                />
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'carte' && (
        <Suspense
          fallback={
            <div className="card card-pad flex-row text-sm text-secondary" style={{ justifyContent: 'center', padding: 32 }}>
              <Loader2 size={16} className="spin text-primary" />
              <span>{lang === 'fr' ? 'Chargement de la carte…' : 'Loading map…'}</span>
            </div>
          }
        >
          <MapView
            trip={trip}
            editMode={editMode}
            onUpdatePoints={(mapPoints) =>
              onUpdateTrip({ ...trip, mapPoints, updatedAt: new Date().toISOString() })
            }
          />
        </Suspense>
      )}

      {activeTab === 'restos' && (
        <RestaurantsView
          items={trip.restaurants}
          destination={trip.destination}
          editMode={editMode}
          onChange={(restaurants) =>
            onUpdateTrip({ ...trip, restaurants, updatedAt: new Date().toISOString() })
          }
        />
      )}

      {activeTab === 'culture' && (
        <CultureView
          items={trip.culturalEvents}
          editMode={editMode}
          onChange={(culturalEvents) =>
            onUpdateTrip({ ...trip, culturalEvents, updatedAt: new Date().toISOString() })
          }
          onLightbox={(src, caption) => setLightbox({ src, caption })}
        />
      )}

      {activeTab === 'highlights' && (
        <HighlightsView
          items={trip.highlights}
          destination={trip.destination}
          editMode={editMode}
          onChange={(highlights) =>
            onUpdateTrip({ ...trip, highlights, updatedAt: new Date().toISOString() })
          }
          onLightbox={(src, caption) => setLightbox({ src, caption })}
        />
      )}

      {activeTab === 'missed' && (
        <MissedClassicsView
          items={trip.missedClassics}
          days={trip.days}
          destination={trip.destination}
          editMode={editMode}
          readOnly={isSharedPreview}
          integratingId={integratingMissedId}
          onChange={(missedClassics) =>
            onUpdateTrip({ ...trip, missedClassics, updatedAt: new Date().toISOString() })
          }
          onIntegrateWithAI={(item) => void handleIntegrateMissedWithAI(item)}
          onAddToDay={handleAddMissedToDay}
          onLightbox={(src, caption) => setLightbox({ src, caption })}
        />
      )}

      {activeTab === 'pratique' && (
        <PracticalView
          trip={trip}
          editMode={editMode}
          aiSettings={aiSettings}
          refreshingWeather={refreshingWeather}
          onRefreshWeather={() => void handleRefreshWeather()}
          onUpdateTrip={onUpdateTrip}
          onOpenSettings={onOpenSettings}
          onToast={onToast}
        />
      )}

      {/* Sticky Mobile Bottom Navigation Bar (portaled to body to guarantee viewport-fixed positioning) */}
      {createPortal(
        <nav className="mobile-bottom-nav" aria-label="Navigation mobile">
          <div className="mobile-bottom-nav-grid">
            <button
              type="button"
              className={`mob-nav-btn ${activeTab === 'programme' || activeTab === 'highlights' || activeTab === 'missed' ? 'active' : ''}`}
              onClick={() => setActiveTab('programme')}
            >
              <Calendar size={19} />
              <span>{t('mobTabProg')}</span>
            </button>
            <button type="button" className={`mob-nav-btn ${activeTab === 'carte' ? 'active' : ''}`} onClick={() => setActiveTab('carte')}>
              <MapIcon size={19} />
              <span>{t('mobTabMap')}</span>
            </button>
            <button type="button" className={`mob-nav-btn ${activeTab === 'restos' ? 'active' : ''}`} onClick={() => setActiveTab('restos')}>
              <Utensils size={19} />
              <span>{t('mobTabFood')}</span>
            </button>
            <button type="button" className={`mob-nav-btn ${activeTab === 'culture' ? 'active' : ''}`} onClick={() => setActiveTab('culture')}>
              <Sparkles size={19} />
              <span>{t('mobTabCulture')}</span>
            </button>
            <button type="button" className={`mob-nav-btn ${activeTab === 'pratique' ? 'active' : ''}`} onClick={() => setActiveTab('pratique')}>
              <CheckCircle2 size={19} />
              <span>{t('mobTabInfo')}</span>
            </button>
          </div>
        </nav>,
        document.body,
      )}

      {/* Subtle hint icon import guard */}
      <span className="sr-only"><Compass size={1} /></span>

      {shareOpen && (
        <ShareModal trip={trip} onClose={() => setShareOpen(false)} onToast={onToast} />
      )}
      {heroPickerOpen && (
        <PhotoPickerModal
          initialQuery={`${trip.destination} landscape`}
          onClose={() => setHeroPickerOpen(false)}
          onSelect={(url, caption) =>
            onUpdateTrip({ ...trip, heroImageUrl: url, heroImageCaption: caption, updatedAt: new Date().toISOString() })
          }
        />
      )}
      {lightbox && (
        <Lightbox src={lightbox.src} caption={lightbox.caption} onClose={() => setLightbox(null)} />
      )}
      {slotAction && (
        <SlotActionModal
          trip={trip}
          day={slotAction.day}
          slot={slotAction.slot}
          initialMode={slotAction.mode}
          aiSettings={aiSettings}
          onMoveSlot={handleMoveSlot}
          onReplaceSlot={handleReplaceSlot}
          onClose={() => setSlotAction(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
}
