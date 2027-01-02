import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  CloudRain,
  Copy,
  Crosshair,
  Home,
  ImagePlus,
  Languages,
  Loader2,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Navigation,
  NotebookPen,
  Phone,
  Plus,
  RotateCcw,
  Route,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Ticket,
  Trash2,
  Umbrella,
  Utensils,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import type { ActivitySlot, AISettings, BaseAccommodation, ExpenseCategory, Trip, TripDay, TripExpense } from '../types/trip';
import { uid } from '../types/trip';
import { estimateTravelTime, haversineKm, mapsCoordsUrl, mapsSearchUrl } from '../services/geocoding';
import { fetchEurRate, getLocalSurvivalInfo } from '../services/localSurvival';
import { isAIConfigured, translatePhraseWithAI, type TranslationResult } from '../services/aiPlanner';
import {
  compressTicketImage,
  deleteVaultItem,
  listVaultItems,
  saveVaultItem,
  type OfflineVaultItem,
} from '../services/offlineVault';
import { safeImageUrl, safeTelHref } from '../utils/urlSafety';
import { useI18n } from '../i18n/useI18n';

interface TodayCardProps {
  trip: Trip;
  day: TripDay;
  dayIndex: number;
  isLiveToday: boolean;
  isDuringTrip?: boolean;
  aiSettings?: AISettings;
  aiBusy?: boolean;
  onStepDay?: (delta: -1 | 1) => void;
  onJumpToday?: () => void;
  onClose?: () => void;
  onJumpToDay: (dayId: string) => void;
  onReplaceSlot: (day: TripDay, slot: ActivitySlot) => void;
  onQuickAiSos?: (instruction: string) => void;
  onAddExpense?: (expense: TripExpense) => void;
  onDeleteExpense?: (expenseId: string) => void;
  onToast: (msg: string) => void;
}

type LivePanelTab = 'steps' | 'eat' | 'planb' | 'spend' | 'infos';

interface ParkingPin {
  lat: number;
  lng: number;
  note?: string;
  savedAt: string;
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechCtor(): (new () => SpeechRecLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function storageKeyForDone(tripId: string): string {
  return `kora_live_done_${tripId}`;
}

function storageKeyForParking(tripId: string): string {
  return `kora_live_parking_${tripId}`;
}

function storageKeyForDayNote(tripId: string, dayId: string): string {
  return `kora_live_note_${tripId}_${dayId}`;
}

function loadDoneSlotIds(tripId: string): string[] {
  try {
    const raw = localStorage.getItem(storageKeyForDone(tripId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function loadParkingPin(tripId: string): ParkingPin | null {
  try {
    const raw = localStorage.getItem(storageKeyForParking(tripId));
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<ParkingPin>;
    if (typeof p.lat === 'number' && typeof p.lng === 'number') {
      return { lat: p.lat, lng: p.lng, note: p.note, savedAt: p.savedAt || '' };
    }
    return null;
  } catch {
    return null;
  }
}

function loadDayNote(tripId: string, dayId: string): string {
  try {
    return localStorage.getItem(storageKeyForDayNote(tripId, dayId)) || '';
  } catch {
    return '';
  }
}

function buildMultiStopMapsUrl(day: TripDay, destination: string, mode: Trip['transportMode']): string {
  const stops = day.slots
    .map((s) => (s.mapsQuery || `${s.title} ${destination}`).trim())
    .filter(Boolean);
  if (stops.length === 0) {
    return mapsSearchUrl(destination);
  }
  const travelmode = mode === 'walking' ? 'walking' : mode === 'transit' ? 'transit' : 'driving';
  const dest = stops[stops.length - 1];
  const waypoints = stops.slice(0, -1);
  const params = new URLSearchParams({
    api: '1',
    destination: dest,
    travelmode,
  });
  if (waypoints.length > 0) {
    params.set('waypoints', waypoints.join('|'));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function TodayCard({
  trip,
  day,
  dayIndex,
  isLiveToday,
  isDuringTrip,
  aiSettings,
  aiBusy,
  onStepDay,
  onJumpToday,
  onClose,
  onJumpToDay,
  onReplaceSlot,
  onQuickAiSos,
  onAddExpense,
  onDeleteExpense,
  onToast,
}: TodayCardProps) {
  const { lang } = useI18n();
  const [panel, setPanel] = useState<LivePanelTab>('steps');
  const [doneIds, setDoneIds] = useState<string[]>(() => loadDoneSlotIds(trip.id));

  // Live GPS & Parking Pin
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [parkingPin, setParkingPin] = useState<ParkingPin | null>(() => loadParkingPin(trip.id));
  const [savingParking, setSavingParking] = useState(false);

  // Per-day field notes ("Mini carnet de bord")
  const [dayNote, setDayNote] = useState<string>(() => loadDayNote(trip.id, day.id));
  const [noteOpen, setNoteOpen] = useState(false);

  // Voice & custom SOS state
  const [sosInput, setSosInput] = useState('');
  const [listeningSos, setListeningSos] = useState(false);
  const recRef = useRef<SpeechRecLike | null>(null);
  const speechSupported = Boolean(getSpeechCtor());

  // Quick Expense + Group Split state
  const [expAmount, setExpAmount] = useState('');
  const [expLabel, setExpLabel] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('food');
  const [expPaidBy, setExpPaidBy] = useState(lang === 'fr' ? 'Moi' : 'Me');

  // Offline QR/Ticket Vault (IndexedDB)
  const [vaultItems, setVaultItems] = useState<OfflineVaultItem[]>([]);
  const [vaultLabel, setVaultLabel] = useState('');
  const [vaultCode, setVaultCode] = useState('');
  const [uploadingQr, setUploadingQr] = useState(false);
  const [fullscreenQr, setFullscreenQr] = useState<{ label: string; imageDataUrl: string } | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);

  // Local Survival, Currency Converter & Bilingual AI Translator
  const survival = useMemo(() => getLocalSurvivalInfo(trip.destination, trip.country), [trip.destination, trip.country]);
  const [fxRate, setFxRate] = useState<number>(survival.fallbackRateFromEur);
  const [fxEurInput, setFxEurInput] = useState('50');
  const [translateInput, setTranslateInput] = useState('');
  const [translating, setTranslating] = useState(false);
  const [translationRes, setTranslationRes] = useState<TranslationResult | null>(null);
  const [bigPhraseModal, setBigPhraseModal] = useState<{ local: string; phonetic?: string; meaning: string } | null>(null);

  const aiReady = Boolean(aiSettings && isAIConfigured(aiSettings));

  useEffect(() => {
    setDoneIds(loadDoneSlotIds(trip.id));
    setParkingPin(loadParkingPin(trip.id));
    void listVaultItems(trip.id).then(setVaultItems);
  }, [trip.id]);

  useEffect(() => {
    setDayNote(loadDayNote(trip.id, day.id));
  }, [trip.id, day.id]);

  useEffect(() => {
    let active = true;
    setFxRate(survival.fallbackRateFromEur);
    if (survival.currencyCode !== 'EUR') {
      void fetchEurRate(survival.currencyCode, survival.fallbackRateFromEur).then((r) => {
        if (active) setFxRate(r);
      });
    }
    return () => {
      active = false;
    };
  }, [survival]);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const toggleDone = (slotId: string) => {
    setDoneIds((prev) => {
      const next = prev.includes(slotId) ? prev.filter((id) => id !== slotId) : [...prev, slotId];
      try {
        localStorage.setItem(storageKeyForDone(trip.id), JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleSaveDayNote = (val: string) => {
    setDayNote(val);
    try {
      localStorage.setItem(storageKeyForDayNote(trip.id, day.id), val);
    } catch {
      // ignore
    }
  };

  const handleLocateMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onToast(lang === 'fr' ? 'Géolocalisation non disponible sur cet appareil.' : 'Geolocation unavailable on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
        onToast(lang === 'fr' ? 'Position GPS détectée — distances mises à jour !' : 'GPS locked — live distances updated!');
      },
      () => {
        setLocating(false);
        onToast(lang === 'fr' ? 'Autorise la géolocalisation dans ton navigateur.' : 'Allow location access in your browser.');
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const handlePinParking = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onToast(lang === 'fr' ? 'GPS indisponible sur cet appareil.' : 'GPS unavailable on this device.');
      return;
    }
    setSavingParking(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pin: ParkingPin = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          savedAt: new Date().toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' }),
        };
        setParkingPin(pin);
        setUserPos({ lat: pin.lat, lng: pin.lng });
        try {
          localStorage.setItem(storageKeyForParking(trip.id), JSON.stringify(pin));
        } catch {
          // ignore
        }
        setSavingParking(false);
        onToast(lang === 'fr' ? 'Position de ta voiture enregistrée hors-ligne !' : 'Parked car GPS saved offline!');
      },
      () => {
        setSavingParking(false);
        onToast(lang === 'fr' ? 'Impossible d’obtenir le GPS — autorise la localisation.' : 'Could not get GPS — allow location access.');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const handleClearParking = () => {
    setParkingPin(null);
    try {
      localStorage.removeItem(storageKeyForParking(trip.id));
    } catch {
      // ignore
    }
    onToast(lang === 'fr' ? 'Pin parking effacé.' : 'Parking pin cleared.');
  };

  const handleShareDayOrLocation = async () => {
    const lines = [
      `📍 ${trip.title} — ${day.shortLabel} (${day.title})`,
      ...day.slots.map((s) => `• ${s.period} : ${s.title}`),
      userPos
        ? `\n${lang === 'fr' ? 'Ma position actuelle' : 'My live location'} : https://maps.google.com/?q=${userPos.lat.toFixed(5)},${userPos.lng.toFixed(5)}`
        : '',
    ].filter(Boolean);
    const text = lines.join('\n');
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: `${trip.title} · ${day.shortLabel}`, text });
        return;
      } catch {
        // user cancelled or unavailable -> clipboard fallback
      }
    }
    try {
      await navigator.clipboard?.writeText(text);
      onToast(lang === 'fr' ? 'Programme du jour copié (prêt pour WhatsApp/SMS) !' : 'Today’s plan copied (ready for WhatsApp/SMS)!');
    } catch {
      onToast(lang === 'fr' ? 'Impossible de copier le programme.' : 'Could not copy today’s plan.');
    }
  };

  const toggleVoiceSos = () => {
    if (listeningSos) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      setListeningSos(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = lang === 'fr' ? 'fr-FR' : 'en-US';
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += ev.results[i][0].transcript;
      }
      setSosInput(text.trim());
    };
    rec.onerror = () => setListeningSos(false);
    rec.onend = () => setListeningSos(false);
    recRef.current = rec;
    setListeningSos(true);
    try {
      rec.start();
    } catch {
      setListeningSos(false);
    }
  };

  const handleSendCustomSos = (e: React.FormEvent) => {
    e.preventDefault();
    const msg = sosInput.trim();
    if (!msg || !onQuickAiSos || aiBusy) return;
    if (listeningSos) toggleVoiceSos();
    const gpsHint = userPos
      ? ` (Position GPS actuelle : ${userPos.lat.toFixed(4)}, ${userPos.lng.toFixed(4)})`
      : '';
    const prompt =
      lang === 'fr'
        ? `Demande terrain en direct sur ${day.shortLabel} (${day.title}, base ${day.baseName})${gpsHint} : « ${msg} ». Adapte uniquement cette journée concrètement avec des lieux proches et réalistes.`
        : `Live on-the-road request for ${day.shortLabel} (${day.title}, base ${day.baseName})${gpsHint}: "${msg}". Adapt only this day with realistic nearby spots.`;
    onQuickAiSos(prompt);
    setSosInput('');
  };

  const speakPhrase = (text: string, speechLang: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onToast(lang === 'fr' ? 'Lecture audio indisponible sur ce navigateur.' : 'Audio playback unavailable on this browser.');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = speechLang;
      utter.rate = 0.92;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const handleTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = translateInput.trim();
    if (!q || !aiSettings || !aiReady || translating) return;
    setTranslating(true);
    try {
      const targetLang = lang === 'fr' ? survival.localLangNameFr : survival.localLangNameEn;
      const res = await translatePhraseWithAI(q, targetLang, trip.destination, aiSettings, lang);
      setTranslationRes(res);
    } catch {
      onToast(lang === 'fr' ? 'Hors-ligne ? Utilise les phrases de survie ci-dessous.' : 'Offline? Use the offline survival phrases below.');
    } finally {
      setTranslating(false);
    }
  };

  const handleAddVaultText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultLabel.trim() || !vaultCode.trim()) return;
    const item: OfflineVaultItem = {
      id: uid('vlt'),
      tripId: trip.id,
      label: vaultLabel.trim(),
      code: vaultCode.trim(),
      createdAt: Date.now(),
    };
    try {
      await saveVaultItem(item);
      setVaultItems((prev) => [...prev, item]);
      setVaultLabel('');
      setVaultCode('');
      onToast(lang === 'fr' ? 'Code enregistré hors-ligne !' : 'Code saved offline!');
    } catch {
      onToast(lang === 'fr' ? 'Erreur de stockage hors-ligne.' : 'Offline storage error.');
    }
  };

  const handleUploadQrImage = async (file: File | null) => {
    if (!file) return;
    setUploadingQr(true);
    try {
      const dataUrl = await compressTicketImage(file);
      const label = vaultLabel.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Billet QR';
      const item: OfflineVaultItem = {
        id: uid('vlt'),
        tripId: trip.id,
        label,
        imageDataUrl: dataUrl,
        createdAt: Date.now(),
      };
      await saveVaultItem(item);
      setVaultItems((prev) => [...prev, item]);
      setVaultLabel('');
      onToast(lang === 'fr' ? 'Capture / QR code enregistré hors-ligne !' : 'Ticket / QR image saved offline!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Image error');
    } finally {
      setUploadingQr(false);
      if (qrInputRef.current) qrInputRef.current.value = '';
    }
  };

  const handleRemoveVaultItem = async (id: string) => {
    try {
      await deleteVaultItem(id);
      setVaultItems((prev) => prev.filter((x) => x.id !== id));
    } catch {
      // ignore
    }
  };

  const base: BaseAccommodation | undefined =
    trip.bases.find((b) => b.id === day.baseId) ?? trip.bases[0];

  const completedCount = day.slots.filter((s) => doneIds.includes(s.id)).length;
  const nextSlot = day.slots.find((s) => !doneIds.includes(s.id)) ?? day.slots[0] ?? null;

  const homeUrl = base
    ? base.privateAddress
      ? mapsSearchUrl(base.privateAddress)
      : base.mapsQuery
        ? mapsSearchUrl(base.mapsQuery)
        : mapsCoordsUrl(base.lat, base.lng, base.name)
    : undefined;

  const dayRouteUrl = buildMultiStopMapsUrl(day, trip.destination, trip.transportMode);

  const getLiveDistanceForSlot = (slot: ActivitySlot): string | null => {
    if (!userPos) return null;
    const norm = slot.title.toLowerCase().slice(0, 14);
    const pt = trip.mapPoints.find(
      (p) => p.dayId === day.id && (p.name.toLowerCase().includes(norm) || norm.includes(p.name.toLowerCase().slice(0, 10))),
    );
    if (!pt) return null;
    const km = haversineKm(userPos.lat, userPos.lng, pt.lat, pt.lng);
    if (km > 250) return null;
    const eta = estimateTravelTime(userPos.lat, userPos.lng, pt.lat, pt.lng, trip.transportMode, lang);
    return `${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} · ${eta}`;
  };

  const liveDistanceToBase = useMemo(() => {
    if (!userPos || !base) return null;
    const km = haversineKm(userPos.lat, userPos.lng, base.lat, base.lng);
    if (km > 250) return null;
    return `${km.toFixed(1)} km · ${estimateTravelTime(userPos.lat, userPos.lng, base.lat, base.lng, trip.transportMode, lang)}`;
  }, [userPos, base, trip.transportMode, lang]);

  const todayExpenses = (trip.expenses ?? []).filter((e) => e.date === day.date);
  const todaySpent = todayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalSpent = (trip.expenses ?? []).reduce((sum, e) => sum + e.amount, 0);
  const pax = Math.max(1, trip.travelersCount ?? 2);
  const highRainRisk = (day.weather?.precipProb ?? 0) >= 45;

  const payerTotals = useMemo(() => {
    const map = new Map<string, number>();
    const defaultMe = lang === 'fr' ? 'Moi' : 'Me';
    for (const exp of trip.expenses ?? []) {
      const who = (exp.paidBy || defaultMe).trim() || defaultMe;
      map.set(who, (map.get(who) ?? 0) + exp.amount);
    }
    return Array.from(map.entries());
  }, [trip.expenses, lang]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      onToast(lang === 'fr' ? `${label} copié` : `${label} copied`);
    });
  };

  const handleLogQuickExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount.replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0 || !onAddExpense) return;
    onAddExpense({
      id: uid('exp'),
      amount: Math.round(amt * 100) / 100,
      label: expLabel.trim() || (lang === 'fr' ? 'Dépense sur place' : 'On-site expense'),
      category: expCat,
      date: day.date,
      paidBy: expPaidBy.trim() || (lang === 'fr' ? 'Moi' : 'Me'),
    });
    setExpAmount('');
    setExpLabel('');
    onToast(lang === 'fr' ? `Dépense de ${amt} € enregistrée !` : `Logged €${amt} expense!`);
  };

  const eurNum = Number(fxEurInput.replace(',', '.'));
  const convertedLocal = Number.isFinite(eurNum) && eurNum >= 0 ? eurNum * fxRate : 0;

  return (
    <>
      <section
        className="card card-pad stack-sm no-print"
        style={{ borderColor: 'var(--primary)', background: 'var(--primary-soft)' }}
      >
        {/* Top Cockpit Bar */}
        <div className="flex-between flex-wrap" style={{ gap: 8 }}>
          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
            <span
              className="badge badge-primary"
              style={{ background: 'var(--primary)', color: '#fff' }}
            >
              <Navigation size={11} />
              {isLiveToday
                ? lang === 'fr' ? 'Aujourd’hui · Sur place' : 'Today · On the road'
                : lang === 'fr' ? 'Cockpit Sur place' : 'On-the-road Cockpit'}
            </span>
            <strong className="text-sm">{day.shortLabel}</strong>
            {onStepDay && trip.days.length > 1 && (
              <div className="flex-row" style={{ gap: 2 }}>
                <button
                  type="button"
                  className="btn-icon btn-icon-sm"
                  disabled={dayIndex <= 0}
                  onClick={() => onStepDay(-1)}
                  aria-label={lang === 'fr' ? 'Jour précédent' : 'Previous day'}
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  className="btn-icon btn-icon-sm"
                  disabled={dayIndex >= trip.days.length - 1}
                  onClick={() => onStepDay(1)}
                  aria-label={lang === 'fr' ? 'Jour suivant' : 'Next day'}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
            {isDuringTrip && !isLiveToday && onJumpToday && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '2px 8px', fontSize: '0.73rem' }}
                onClick={onJumpToday}
              >
                {lang === 'fr' ? 'Aujourd’hui' : 'Today'}
              </button>
            )}
          </div>
          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${userPos ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '3px 8px', fontSize: '0.73rem' }}
              disabled={locating}
              onClick={handleLocateMe}
            >
              {locating ? <Loader2 size={12} className="spin" /> : <Crosshair size={12} />}
              {userPos ? (lang === 'fr' ? 'GPS actif' : 'GPS on') : (lang === 'fr' ? 'Ma position' : 'My location')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '3px 8px', fontSize: '0.73rem' }}
              onClick={() => void handleShareDayOrLocation()}
              title={lang === 'fr' ? 'Partager le programme du jour ou ta position par WhatsApp/SMS' : 'Share today’s plan or location via WhatsApp/SMS'}
            >
              <Share2 size={12} />
              {lang === 'fr' ? 'Partager le jour' : 'Share day'}
            </button>
            {day.slots.length > 0 && (
              <span className="badge badge-neutral" style={{ background: 'var(--surface)' }}>
                ✓ {completedCount}/{day.slots.length}
              </span>
            )}
            {day.weather && (
              <span
                className={`badge ${highRainRisk ? 'badge-warning' : 'badge-neutral'}`}
                style={!highRainRisk ? { background: 'var(--surface)' } : undefined}
              >
                {day.weather.icon} {day.weather.tempMax}°/{day.weather.tempMin}° · {day.weather.precipProb}%
              </span>
            )}
            {onClose && (
              <button
                type="button"
                className="btn-icon btn-icon-sm"
                onClick={onClose}
                aria-label={lang === 'fr' ? 'Fermer le mode Sur place' : 'Close On-the-road mode'}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Parked Car Quick Strip (visible whenever transport involves car OR a pin exists) */}
        {(trip.transportMode === 'car' || trip.transportMode === 'mixed' || parkingPin) && (
          <div
            className="flex-between flex-wrap"
            style={{
              gap: 6,
              padding: '6px 10px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
            }}
          >
            {parkingPin ? (
              <>
                <span className="text-xs font-medium flex-row" style={{ gap: 6 }}>
                  <Car size={14} className="text-primary" />
                  {lang === 'fr'
                    ? `Voiture garée (${parkingPin.savedAt || 'GPS enregistré'})`
                    : `Car parked (${parkingPin.savedAt || 'GPS saved'})`}
                </span>
                <div className="flex-row" style={{ gap: 6 }}>
                  <a
                    href={mapsCoordsUrl(parkingPin.lat, parkingPin.lng, 'Parking')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm"
                    style={{ padding: '3px 9px', fontSize: '0.73rem' }}
                  >
                    <MapPin size={12} />
                    {lang === 'fr' ? 'Retrouver ma voiture' : 'Find my car'}
                  </a>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '3px 7px', fontSize: '0.73rem' }}
                    onClick={handleClearParking}
                  >
                    <X size={12} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-xs text-secondary flex-row" style={{ gap: 6 }}>
                  <Car size={13} />
                  {lang === 'fr' ? 'Mémorise ta place de parking en 1 tap (hors-ligne)' : 'Remember your parking spot in 1 tap (offline)'}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ padding: '3px 9px', fontSize: '0.73rem' }}
                  disabled={savingParking}
                  onClick={handlePinParking}
                >
                  {savingParking ? <Loader2 size={12} className="spin" /> : <Car size={12} />}
                  {lang === 'fr' ? '🅿️ J’ai garé ici' : '🅿️ Parked here'}
                </button>
              </>
            )}
          </div>
        )}

        {/* Proactive Rain Alert */}
        {highRainRisk && (
          <div
            className="flex-between flex-wrap"
            style={{
              gap: 8,
              padding: '7px 10px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface)',
              border: '1px solid var(--warning)',
            }}
          >
            <span className="text-xs font-medium flex-row" style={{ gap: 6 }}>
              <CloudRain size={14} style={{ color: 'var(--warning)', flexShrink: 0 }} />
              {lang === 'fr'
                ? `Risque de pluie (${day.weather?.precipProb}%) — consulte tes Plans B ou adapte la journée.`
                : `Rain risk (${day.weather?.precipProb}%) — check your Plan B backups or adapt today.`}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '3px 9px', fontSize: '0.73rem' }}
              onClick={() => setPanel('planb')}
            >
              <Umbrella size={12} />
              Plan B
            </button>
          </div>
        )}

        {/* Cockpit Sub-Navigation Pills */}
        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
          <button
            type="button"
            className={`chip ${panel === 'steps' ? 'active' : ''}`}
            onClick={() => setPanel('steps')}
          >
            <Navigation size={12} />
            {lang === 'fr' ? `Étapes (${day.slots.length})` : `Stops (${day.slots.length})`}
          </button>
          <button
            type="button"
            className={`chip ${panel === 'eat' ? 'active' : ''}`}
            onClick={() => setPanel('eat')}
          >
            <Utensils size={12} />
            {lang === 'fr' ? `Restos (${day.meals.length})` : `Eat (${day.meals.length})`}
          </button>
          <button
            type="button"
            className={`chip ${panel === 'planb' ? 'active' : ''}`}
            onClick={() => setPanel('planb')}
          >
            <Umbrella size={12} />
            SOS / Plan B
          </button>
          {onAddExpense && (
            <button
              type="button"
              className={`chip ${panel === 'spend' ? 'active' : ''}`}
              onClick={() => setPanel('spend')}
            >
              <Wallet size={12} />
              {lang === 'fr'
                ? todaySpent > 0 ? `Dépenses (${todaySpent} €)` : '+ Dépense'
                : todaySpent > 0 ? `Spend (€${todaySpent})` : '+ Expense'}
            </button>
          )}
          <button
            type="button"
            className={`chip ${panel === 'infos' ? 'active' : ''}`}
            onClick={() => setPanel('infos')}
          >
            <Languages size={12} />
            {lang === 'fr' ? 'Billets & Langue' : 'Tickets & Lang'}
          </button>
        </div>

        {/* PANEL 1: Live Interactive Timeline + Mini Field Notes */}
        {panel === 'steps' && (
          <div className="stack-xs">
            {day.slots.length === 0 ? (
              <div className="slot-item flex-between flex-wrap" style={{ background: 'var(--surface)' }}>
                <span className="text-sm text-secondary">
                  {lang === 'fr' ? 'Journée libre — aucune étape imposée.' : 'Free day — no fixed stops.'}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onJumpToDay(day.id)}>
                  {lang === 'fr' ? 'Voir la journée' : 'View day'}
                </button>
              </div>
            ) : (
              day.slots.map((slot) => {
                const isDone = doneIds.includes(slot.id);
                const isCurrent = nextSlot?.id === slot.id && !isDone;
                const liveDist = getLiveDistanceForSlot(slot);
                return (
                  <div
                    key={slot.id}
                    className="slot-item stack-xs"
                    style={{
                      background: 'var(--surface)',
                      borderColor: isCurrent ? 'var(--primary)' : 'var(--border)',
                      opacity: isDone ? 0.65 : 1,
                    }}
                  >
                    <div className="flex-between flex-wrap" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="flex-row"
                        style={{
                          gap: 6,
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          textAlign: 'left',
                          color: 'inherit',
                        }}
                        onClick={() => toggleDone(slot.id)}
                      >
                        {isDone ? (
                          <CheckCircle2 size={16} className="text-primary" style={{ flexShrink: 0 }} />
                        ) : (
                          <Circle size={16} className="text-muted" style={{ flexShrink: 0 }} />
                        )}
                        <span className="slot-period">{slot.period}</span>
                        {isCurrent && (
                          <span className="badge badge-primary" style={{ fontSize: '0.68rem' }}>
                            {lang === 'fr' ? 'Prochaine étape' : 'Up next'}
                          </span>
                        )}
                      </button>
                      <div className="flex-row" style={{ gap: 4 }}>
                        {liveDist && <span className="badge badge-info">📍 {liveDist}</span>}
                        {slot.duration && <span className="badge badge-neutral">{slot.duration}</span>}
                      </div>
                    </div>

                    <div
                      className="text-sm font-bold"
                      style={{ textDecoration: isDone ? 'line-through' : 'none' }}
                    >
                      {slot.title}
                    </div>

                    {isDone ? (
                      <div className="flex-row" style={{ gap: 6, paddingTop: 2 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '2px 8px', fontSize: '0.73rem' }}
                          onClick={() => toggleDone(slot.id)}
                        >
                          <RotateCcw size={12} />
                          {lang === 'fr' ? 'Annuler' : 'Undo'}
                        </button>
                      </div>
                    ) : (
                      <div className="flex-row flex-wrap" style={{ gap: 6, paddingTop: 2 }}>
                        <a
                          href={mapsSearchUrl(slot.mapsQuery || `${slot.title} ${trip.destination}`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`btn btn-sm ${isCurrent ? 'btn-primary' : 'btn-secondary'}`}
                        >
                          <MapPin size={13} />
                          {lang === 'fr' ? 'Y aller (GPS)' : 'Go (GPS)'}
                        </a>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onReplaceSlot(day, slot)}
                        >
                          <Sparkles size={13} />
                          {lang === 'fr' ? 'Remplacer' : 'Swap'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => toggleDone(slot.id)}
                        >
                          <CheckCircle2 size={13} />
                          {lang === 'fr' ? 'Fait' : 'Done'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Mini Field Notes ("Carnet terrain du jour") */}
            <div className="slot-item stack-xs" style={{ background: 'var(--surface)' }}>
              <button
                type="button"
                className="flex-between"
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', width: '100%' }}
                onClick={() => setNoteOpen((v) => !v)}
              >
                <span className="text-xs font-bold flex-row" style={{ gap: 5 }}>
                  <NotebookPen size={13} className="text-primary" />
                  {lang === 'fr' ? `Carnet du jour (${day.shortLabel})` : `Field notes (${day.shortLabel})`}
                  {dayNote.trim() && !noteOpen && <span className="badge badge-info">✓</span>}
                </span>
                <span className="text-xs text-muted">{noteOpen ? '▲' : '▼'}</span>
              </button>
              {noteOpen && (
                <textarea
                  className="textarea"
                  rows={2}
                  style={{ minHeight: 54, fontSize: '0.8rem' }}
                  value={dayNote}
                  onChange={(e) => handleSaveDayNote(e.target.value)}
                  placeholder={
                    lang === 'fr'
                      ? 'Code Wi-Fi, plat adoré, horaire dernier bus, bon plan parking… (sauvegardé hors-ligne)'
                      : 'Wi-Fi password, favorite dish, last bus time, parking tip… (saved offline)'
                  }
                />
              )}
            </div>
          </div>
        )}

        {/* PANEL 2: Where to Eat Today */}
        {panel === 'eat' && (
          <div className="stack-xs">
            {day.meals.length === 0 ? (
              <div className="slot-item text-xs text-secondary" style={{ background: 'var(--surface)' }}>
                {lang === 'fr'
                  ? 'Aucun resto rattaché à cette journée — ouvre l’onglet Restos pour toute la sélection.'
                  : 'No meals attached to this day — check the Dining tab for all picks.'}
              </div>
            ) : (
              day.meals.map((meal) => (
                <div
                  key={meal.id}
                  className="slot-item flex-between flex-wrap"
                  style={{ background: 'var(--surface)', gap: 8 }}
                >
                  <div style={{ flex: 1, minWidth: 180 }} className="stack-xs">
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      <span className="badge badge-neutral">{meal.type}</span>
                      <strong className="text-sm">{meal.name}</strong>
                      {meal.rating && <span className="badge badge-primary">{meal.rating}</span>}
                      {meal.price && <span className="badge badge-neutral">{meal.price}</span>}
                    </div>
                    <div className="text-xs text-secondary">{meal.description}</div>
                  </div>
                  <a
                    href={mapsSearchUrl(meal.mapsQuery || `${meal.name} ${day.baseName} ${trip.destination}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm"
                  >
                    <MapPin size={13} />
                    GPS
                  </a>
                </div>
              ))
            )}
            {userPos && onQuickAiSos && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={aiBusy}
                onClick={() =>
                  onQuickAiSos(
                    lang === 'fr'
                      ? `Je suis actuellement aux coordonnées GPS ${userPos.lat.toFixed(4)}, ${userPos.lng.toFixed(4)} (${day.shortLabel}, ${trip.destination}). Propose 2 excellents restaurants locaux authentiques à moins de 15 min de ma position actuelle et ajoute-les dans meals de ce jour.`
                      : `I am currently at GPS ${userPos.lat.toFixed(4)}, ${userPos.lng.toFixed(4)} (${day.shortLabel}, ${trip.destination}). Suggest 2 authentic local restaurants within 15 min and add them to today's meals.`,
                  )
                }
              >
                {aiBusy ? <Loader2 size={12} className="spin" /> : <Crosshair size={12} />}
                {lang === 'fr' ? 'Trouver un bon resto autour de moi (IA)' : 'Find great food near me (AI)'}
              </button>
            )}
          </div>
        )}

        {/* PANEL 3: Offline Plan B Backups + 1-Tap Voice & AI SOS */}
        {panel === 'planb' && (
          <div className="stack-sm">
            {day.backups.length > 0 && (
              <div className="stack-xs">
                <span className="text-xs font-bold text-muted" style={{ textTransform: 'uppercase' }}>
                  {lang === 'fr' ? 'Plans B & Bonus prêts hors-ligne' : 'Offline-ready Plan B & Bonus'}
                </span>
                {day.backups.map((bk) => (
                  <div
                    key={bk.id}
                    className="slot-item flex-between flex-wrap"
                    style={{ background: 'var(--surface)', gap: 8 }}
                  >
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div className="text-sm font-bold">{bk.title}</div>
                      <div className="text-xs text-secondary">{bk.description}</div>
                    </div>
                    <a
                      href={mapsSearchUrl(bk.mapsQuery || `${bk.title} ${trip.destination}`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <MapPin size={13} />
                      GPS
                    </a>
                  </div>
                ))}
              </div>
            )}

            {onQuickAiSos && (
              <div className="stack-xs">
                <span className="text-xs font-bold text-primary" style={{ textTransform: 'uppercase' }}>
                  {lang === 'fr' ? 'SOS Sur place (vocal ou 1 clic IA)' : 'On-the-road SOS (voice or 1-click AI)'}
                </span>
                <form className="flex-row" style={{ gap: 6 }} onSubmit={handleSendCustomSos}>
                  {speechSupported && (
                    <button
                      type="button"
                      className={`btn btn-sm ${listeningSos ? 'btn-danger' : 'btn-secondary'}`}
                      onClick={toggleVoiceSos}
                      aria-label={lang === 'fr' ? 'Dicter un imprévu au micro' : 'Speak live issue'}
                    >
                      {listeningSos ? <MicOff size={14} /> : <Mic size={14} />}
                    </button>
                  )}
                  <input
                    type="text"
                    className="input"
                    style={{ flex: 1, padding: '6px 9px' }}
                    disabled={aiBusy}
                    value={sosInput}
                    onChange={(e) => setSosInput(e.target.value)}
                    placeholder={
                      listeningSos
                        ? lang === 'fr' ? 'Parle maintenant…' : 'Listening…'
                        : lang === 'fr' ? 'Ex : « On est fatigués, il pleut, trouve un plan abrité »…' : 'E.g. “It’s raining, find a sheltered plan”…'
                    }
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={aiBusy || !sosInput.trim()}>
                    {aiBusy ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
                  </button>
                </form>

                <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                  {(lang === 'fr'
                    ? [
                        {
                          label: '🌧️ Pluie : passer à l’abri',
                          prompt: `Il pleut aujourd’hui sur ${day.shortLabel} (${day.title}, base ${day.baseName}). Remplace les activités extérieures exposées de cette journée uniquement par des visites abritées, culturelles ou gourmandes proches de ${day.baseName}.`,
                        },
                        {
                          label: '😴 Fatigués : alléger le jour',
                          prompt: `Nous sommes fatigués sur ${day.shortLabel} (${day.title}). Allège cette journée en gardant uniquement l’essentiel sans long trajet et ajoute une pause café/détente locale près de ${day.baseName}.`,
                        },
                        {
                          label: '⏱️ 2h libres : pépite à <15 min',
                          prompt: `Nous avons 2h de libre sur ${day.shortLabel} autour de ${day.baseName}${userPos ? ` (GPS ${userPos.lat.toFixed(4)}, ${userPos.lng.toFixed(4)})` : ''}. Ajoute une petite pépite locale authentique à moins de 15 min de trajet.`,
                        },
                      ]
                    : [
                        {
                          label: '🌧️ Rain: sheltered plan',
                          prompt: `It is raining today on ${day.shortLabel} (${day.title}, base ${day.baseName}). Replace exposed outdoor activities on this day only with sheltered cultural/indoor or foodie stops near ${day.baseName}.`,
                        },
                        {
                          label: '😴 Tired: lighten today',
                          prompt: `We feel tired on ${day.shortLabel} (${day.title}). Lighten this day to essentials with minimal travel and add a relaxing local cafe/viewpoint near ${day.baseName}.`,
                        },
                        {
                          label: '⏱️ 2h free: nearby gem',
                          prompt: `We have 2 free hours on ${day.shortLabel} near ${day.baseName}${userPos ? ` (GPS ${userPos.lat.toFixed(4)}, ${userPos.lng.toFixed(4)})` : ''}. Add an authentic nearby hidden gem within 15 min.`,
                        },
                      ]
                  ).map((sos) => (
                    <button
                      key={sos.label}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={aiBusy}
                      onClick={() => onQuickAiSos(sos.prompt)}
                    >
                      {aiBusy ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
                      {sos.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* PANEL 4: Quick Expense Logger + Group Split */}
        {panel === 'spend' && onAddExpense && (
          <form
            className="slot-item stack-sm"
            style={{ background: 'var(--surface)' }}
            onSubmit={handleLogQuickExpense}
          >
            <div className="flex-between flex-wrap" style={{ gap: 6 }}>
              <strong className="text-xs">
                {lang === 'fr' ? `Noter une dépense (${day.shortLabel})` : `Log an expense (${day.shortLabel})`}
              </strong>
              <span className="text-xs text-muted">
                {lang === 'fr'
                  ? `Jour : ${todaySpent} € · Total : ${totalSpent} €${trip.totalBudget ? ` / ${trip.totalBudget} €` : ''}`
                  : `Today: €${todaySpent} · Total: €${totalSpent}${trip.totalBudget ? ` / €${trip.totalBudget}` : ''}`}
              </span>
            </div>
            <div className="flex-row flex-wrap" style={{ gap: 6 }}>
              {(
                [
                  ['food', lang === 'fr' ? '🍽️ Repas' : '🍽️ Food'],
                  ['transport', lang === 'fr' ? '🚗 Transport' : '🚗 Transit'],
                  ['activity', lang === 'fr' ? '🎟️ Activité' : '🎟️ Activity'],
                  ['lodging', lang === 'fr' ? '🏨 Logement' : '🏨 Stay'],
                  ['other', lang === 'fr' ? '🛍️ Autre' : '🛍️ Other'],
                ] as const
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  className={`chip ${expCat === cat ? 'active' : ''}`}
                  onClick={() => setExpCat(cat)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="form-grid form-grid-2" style={{ gap: 6 }}>
              <input
                type="number"
                inputMode="decimal"
                min={0.01}
                step="any"
                required
                className="input"
                style={{ padding: '6px 9px' }}
                placeholder={lang === 'fr' ? 'Montant (€)' : 'Amount (€)'}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
              />
              <input
                type="text"
                className="input"
                style={{ padding: '6px 9px' }}
                placeholder={lang === 'fr' ? 'Ex : Café, parking, déjeuner…' : 'E.g. Coffee, parking, lunch…'}
                value={expLabel}
                onChange={(e) => setExpLabel(e.target.value)}
              />
            </div>
            {pax >= 2 && (
              <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                <span className="text-xs text-muted">{lang === 'fr' ? 'Payé par :' : 'Paid by:'}</span>
                <input
                  type="text"
                  className="input"
                  style={{ width: 120, padding: '4px 8px', fontSize: '0.78rem' }}
                  value={expPaidBy}
                  onChange={(e) => setExpPaidBy(e.target.value)}
                  placeholder={lang === 'fr' ? 'Prénom…' : 'Name…'}
                />
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-sm" style={{ width: '100%' }}>
              <Plus size={13} />
              {lang === 'fr' ? 'Ajouter cette dépense' : 'Add expense'}
            </button>

            {todayExpenses.length > 0 && (
              <div className="stack-xs" style={{ paddingTop: 4, borderTop: '1px dashed var(--border)' }}>
                {todayExpenses.slice(-3).reverse().map((exp) => (
                  <div key={exp.id} className="flex-between text-xs" style={{ gap: 8 }}>
                    <span className="truncate">
                      {exp.label}
                      {exp.paidBy && pax >= 2 ? ` (${exp.paidBy})` : ''}
                    </span>
                    <div className="flex-row" style={{ gap: 6, flexShrink: 0 }}>
                      <strong>{exp.amount} €</strong>
                      {onDeleteExpense && (
                        <button
                          type="button"
                          className="btn-icon btn-icon-sm"
                          style={{ color: 'var(--danger)' }}
                          aria-label={lang === 'fr' ? 'Supprimer la dépense' : 'Delete expense'}
                          onClick={() => onDeleteExpense(exp.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pax >= 2 && totalSpent > 0 && (
              <div
                className="stack-xs text-xs"
                style={{
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--surface-2)',
                }}
              >
                <div className="flex-between">
                  <strong>{lang === 'fr' ? `Partage (${pax} pers.)` : `Group split (${pax} pax)`}</strong>
                  <span>{Math.round((totalSpent / pax) * 100) / 100} € / pers.</span>
                </div>
                {payerTotals.length > 0 && (
                  <div className="flex-row flex-wrap text-muted" style={{ gap: 8 }}>
                    {payerTotals.map(([who, amt]) => (
                      <span key={who}>
                        {who} : <strong>{Math.round(amt * 100) / 100} €</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        )}

        {/* PANEL 5: Offline QR/Tickets Vault + Bilingual Translator + Offline Phrasebook + Currency & Emergencies */}
        {panel === 'infos' && (
          <div className="stack-sm">
            {/* Offline Ticket & QR Code Vault (IndexedDB) */}
            <div className="slot-item stack-xs" style={{ background: 'var(--surface)' }}>
              <strong className="text-xs flex-row" style={{ gap: 5 }}>
                <Ticket size={13} className="text-primary" />
                {lang === 'fr' ? 'Coffre-fort hors-ligne (QR codes, billets, codes résa)' : 'Offline vault (QR codes, tickets, booking refs)'}
              </strong>
              {trip.bases.filter((b) => b.bookingRef).map((b) => (
                <div key={b.id} className="flex-between text-xs" style={{ gap: 6 }}>
                  <span className="truncate">
                    🏨 <strong>{b.name}</strong> · {b.bookingRef}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                    onClick={() => copyText(b.bookingRef!, b.name)}
                  >
                    <Copy size={11} />
                  </button>
                </div>
              ))}
              {vaultItems.map((n) => {
                const safeQr = safeImageUrl(n.imageDataUrl);
                return (
                  <div key={n.id} className="flex-between text-xs" style={{ gap: 6 }}>
                    <span className="truncate">
                      {safeQr ? '📱' : '🎟️'} <strong>{n.label}</strong>
                      {n.code ? ` · ${n.code}` : ''}
                    </span>
                    <div className="flex-row" style={{ gap: 4, flexShrink: 0 }}>
                      {safeQr && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                          onClick={() => setFullscreenQr({ label: n.label, imageDataUrl: safeQr })}
                        >
                          <Maximize2 size={11} />
                          QR
                        </button>
                      )}
                      {n.code && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                          onClick={() => copyText(n.code!, n.label)}
                        >
                          <Copy size={11} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-icon btn-icon-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => void handleRemoveVaultItem(n.id)}
                        aria-label={lang === 'fr' ? 'Supprimer' : 'Delete'}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
              <form className="stack-xs" style={{ paddingTop: 2 }} onSubmit={(e) => void handleAddVaultText(e)}>
                <div className="form-grid form-grid-2" style={{ gap: 6 }}>
                  <input
                    type="text"
                    className="input"
                    style={{ padding: '5px 8px', fontSize: '0.78rem' }}
                    placeholder={lang === 'fr' ? 'Ex : Vol AF274, Musée…' : 'E.g. Flight, Museum…'}
                    value={vaultLabel}
                    onChange={(e) => setVaultLabel(e.target.value)}
                  />
                  <input
                    type="text"
                    className="input"
                    style={{ padding: '5px 8px', fontSize: '0.78rem' }}
                    placeholder={lang === 'fr' ? 'Code / réf. (ou joins un QR)' : 'Code / ref (or attach QR)'}
                    value={vaultCode}
                    onChange={(e) => setVaultCode(e.target.value)}
                  />
                </div>
                <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={!vaultLabel.trim() || !vaultCode.trim()}>
                    <Plus size={12} />
                    {lang === 'fr' ? 'Ajouter code' : 'Add code'}
                  </button>
                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleUploadQrImage(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={uploadingQr}
                    onClick={() => qrInputRef.current?.click()}
                  >
                    {uploadingQr ? <Loader2 size={12} className="spin" /> : <ImagePlus size={12} />}
                    {lang === 'fr' ? 'Joindre capture / QR' : 'Attach QR / ticket image'}
                  </button>
                </div>
              </form>
            </div>

            {/* Bilingual AI Translator + Offline Survival Phrasebook */}
            <div className="slot-item stack-xs" style={{ background: 'var(--surface)' }}>
              <strong className="text-xs flex-row" style={{ gap: 5 }}>
                <Languages size={13} className="text-primary" />
                {lang === 'fr'
                  ? `Traducteur (${survival.localLangNameFr}) & phrases hors-ligne`
                  : `Translator (${survival.localLangNameEn}) & offline phrases`}
              </strong>

              {aiReady && (
                <form className="flex-row" style={{ gap: 6 }} onSubmit={(e) => void handleTranslate(e)}>
                  <input
                    type="text"
                    className="input"
                    style={{ flex: 1, padding: '5px 8px', fontSize: '0.8rem' }}
                    disabled={translating}
                    value={translateInput}
                    onChange={(e) => setTranslateInput(e.target.value)}
                    placeholder={
                      lang === 'fr'
                        ? `Traduire en ${survival.localLangNameFr} (ex : sans arachides, taxi…)`
                        : `Translate to ${survival.localLangNameEn} (e.g. peanut allergy, taxi…)`
                    }
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={translating || !translateInput.trim()}>
                    {translating ? <Loader2 size={12} className="spin" /> : <Send size={12} />}
                  </button>
                </form>
              )}

              {translationRes && (
                <div
                  className="stack-xs"
                  style={{
                    padding: '7px 9px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--primary-soft)',
                    border: '1px solid var(--primary)',
                  }}
                >
                  <div className="text-sm font-bold">{translationRes.translated}</div>
                  {translationRes.phonetic && (
                    <div className="text-xs text-secondary">🗣️ {translationRes.phonetic}</div>
                  )}
                  {translationRes.note && <div className="text-xs text-muted">{translationRes.note}</div>}
                  <div className="flex-row" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                      onClick={() => speakPhrase(translationRes.translated, survival.speechLang)}
                    >
                      <Volume2 size={11} />
                      {lang === 'fr' ? 'Écouter' : 'Speak'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                      onClick={() =>
                        setBigPhraseModal({
                          local: translationRes.translated,
                          phonetic: translationRes.phonetic,
                          meaning: translateInput.trim(),
                        })
                      }
                    >
                      <Maximize2 size={11} />
                      {lang === 'fr' ? 'Afficher en grand' : 'Show big'}
                    </button>
                  </div>
                </div>
              )}

              <div className="stack-xs" style={{ paddingTop: 2 }}>
                {survival.phrases.map((ph) => {
                  const meaning = lang === 'fr' ? ph.fr : ph.en;
                  return (
                    <div
                      key={ph.local}
                      className="flex-between"
                      style={{ gap: 6, paddingBottom: 4, borderBottom: '1px dashed var(--border)' }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="text-xs font-bold">{ph.local}</div>
                        <div className="text-xs text-muted">
                          {meaning}
                          {ph.phonetic ? ` · (${ph.phonetic})` : ''}
                        </div>
                      </div>
                      <div className="flex-row" style={{ gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn-icon btn-icon-sm"
                          onClick={() => speakPhrase(ph.local, survival.speechLang)}
                          aria-label={lang === 'fr' ? 'Écouter' : 'Speak'}
                        >
                          <Volume2 size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon btn-icon-sm"
                          onClick={() => setBigPhraseModal({ local: ph.local, phonetic: ph.phonetic, meaning })}
                          aria-label={lang === 'fr' ? 'Afficher en grand' : 'Show fullscreen'}
                        >
                          <Maximize2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quick Currency Converter (when non-EUR destination) */}
            {survival.currencyCode !== 'EUR' && (
              <div className="slot-item stack-xs" style={{ background: 'var(--surface)' }}>
                <div className="flex-between flex-wrap" style={{ gap: 6 }}>
                  <strong className="text-xs">
                    {lang === 'fr' ? `Convertisseur rapide (€ ↔ ${survival.currencyCode})` : `Quick converter (€ ↔ ${survival.currencyCode})`}
                  </strong>
                  <span className="text-xs text-muted">
                    1 € ≈ {fxRate >= 10 ? Math.round(fxRate) : fxRate.toFixed(2)} {survival.currencySymbol}
                  </span>
                </div>
                <div className="flex-row flex-wrap" style={{ gap: 8 }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    className="input"
                    style={{ width: 95, padding: '5px 8px' }}
                    value={fxEurInput}
                    onChange={(e) => setFxEurInput(e.target.value)}
                  />
                  <span className="text-sm font-bold">
                    € = {fxRate >= 10 ? Math.round(convertedLocal).toLocaleString() : convertedLocal.toFixed(2)} {survival.currencySymbol}
                  </span>
                </div>
              </div>
            )}

            {/* Local Emergency & Tipping Card */}
            <div className="slot-item stack-xs" style={{ background: 'var(--surface)' }}>
              <div className="flex-between flex-wrap" style={{ gap: 6 }}>
                <strong className="text-xs flex-row" style={{ gap: 5 }}>
                  <ShieldAlert size={13} className="text-accent" />
                  {lang === 'fr' ? 'Urgences & usages locaux' : 'Emergencies & local tips'}
                </strong>
                <div className="flex-row" style={{ gap: 6 }}>
                  {safeTelHref(survival.emergencyPolice) && (
                    <a href={safeTelHref(survival.emergencyPolice)} className="badge badge-accent" style={{ textDecoration: 'none' }}>
                      <Phone size={10} /> Police {survival.emergencyPolice}
                    </a>
                  )}
                  {survival.emergencyMedical !== survival.emergencyPolice && safeTelHref(survival.emergencyMedical) && (
                    <a href={safeTelHref(survival.emergencyMedical)} className="badge badge-warning" style={{ textDecoration: 'none' }}>
                      <Phone size={10} /> {lang === 'fr' ? 'Secours' : 'Medical'} {survival.emergencyMedical}
                    </a>
                  )}
                </div>
              </div>
              <div className="text-xs text-secondary">
                💡 <strong>{lang === 'fr' ? 'Pourboire :' : 'Tipping:'}</strong>{' '}
                {lang === 'fr' ? survival.tippingFr : survival.tippingEn}
              </div>
            </div>
          </div>
        )}

        {/* Logistics Footer */}
        <div className="flex-between flex-wrap" style={{ gap: 8, paddingTop: 2 }}>
          <div className="flex-row text-xs text-secondary" style={{ minWidth: 0 }}>
            {base && (
              <>
                <Home size={13} style={{ flexShrink: 0 }} />
                <span className="truncate">
                  <strong>{base.name}</strong>
                  {liveDistanceToBase ? ` · 📍 ${liveDistanceToBase}` : base.bookingRef ? ` · Ref ${base.bookingRef}` : ''}
                </span>
              </>
            )}
          </div>
          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
            {day.slots.length >= 2 && (
              <a
                href={dayRouteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <Route size={12} />
                {lang === 'fr' ? 'Itinéraire du jour' : 'Day GPS route'}
              </a>
            )}
            {base?.bookingRef && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 8px' }}
                onClick={() => copyText(base.bookingRef!, lang === 'fr' ? 'Code résa' : 'Booking ref')}
              >
                <Copy size={12} />
                {lang === 'fr' ? 'Copier réf.' : 'Copy ref'}
              </button>
            )}
            {homeUrl && (
              <a
                href={homeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <Home size={12} />
                {lang === 'fr' ? 'Rentrer au logement' : 'Back to stay'}
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Fullscreen High-Contrast QR / Ticket Viewer */}
      {fullscreenQr &&
        createPortal(
          <div
            className="lightbox-overlay"
            role="dialog"
            aria-modal="true"
            style={{ background: '#ffffff', color: '#111111' }}
            onClick={() => setFullscreenQr(null)}
          >
            <div className="flex-between" style={{ width: '100%', maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
              <strong className="text-base" style={{ color: '#111' }}>
                🎟️ {fullscreenQr.label}
              </strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFullscreenQr(null)}>
                <X size={15} />
                {lang === 'fr' ? 'Fermer' : 'Close'}
              </button>
            </div>
            <img
              src={fullscreenQr.imageDataUrl}
              alt={fullscreenQr.label}
              referrerPolicy="no-referrer"
              style={{ maxWidth: '94vw', maxHeight: '80vh', objectFit: 'contain', borderRadius: 12, boxShadow: '0 4px 20px rgba(0,0,0,0.12)' }}
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body,
        )}

      {/* Fullscreen Big-Text Phrase Card (Show to driver / waiter) */}
      {bigPhraseModal &&
        createPortal(
          <div
            className="lightbox-overlay"
            role="dialog"
            aria-modal="true"
            style={{ background: '#ffffff', color: '#111111', padding: 24, textAlign: 'center' }}
            onClick={() => setBigPhraseModal(null)}
          >
            <div
              className="stack-md"
              style={{ maxWidth: 640, width: '100%', alignItems: 'center' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ fontSize: 'clamp(1.75rem, 6vw, 3rem)', fontWeight: 800, lineHeight: 1.25, color: '#111' }}>
                {bigPhraseModal.local}
              </div>
              {bigPhraseModal.phonetic && (
                <div style={{ fontSize: '1.1rem', color: '#475467' }}>{bigPhraseModal.phonetic}</div>
              )}
              <div style={{ fontSize: '0.95rem', color: '#667085' }}>{bigPhraseModal.meaning}</div>
              <div className="flex-row" style={{ gap: 10, paddingTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => speakPhrase(bigPhraseModal.local, survival.speechLang)}
                >
                  <Volume2 size={16} />
                  {lang === 'fr' ? 'Écouter' : 'Speak'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setBigPhraseModal(null)}>
                  <X size={16} />
                  {lang === 'fr' ? 'Fermer' : 'Close'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
