import { useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Mic, MicOff, Plus, Send, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import type { AISettings, FoodBudget, GeocodedPlace, TransportMode, Trip, TripPace, WizardBaseInput, WizardInput } from '../types/trip';
import { uid } from '../types/trip';
import { searchPlaces } from '../services/geocoding';
import { createBlankTrip, generateDiscoveryTrip } from '../services/discoveryPlanner';
import { generateAITrip, isAIConfigured, isValidIsoDate, runTripInterviewTurn, type InterviewMessage } from '../services/aiPlanner';
import { useI18n } from '../i18n/useI18n';
import type { TranslationKey } from '../i18n/translations';

interface TripWizardProps {
  aiSettings: AISettings;
  managedAi?: boolean;
  onCreated: (trip: Trip) => void;
  onOpenSettings: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const INTEREST_KEYS: Array<{ id: string; key: TranslationKey }> = [
  { id: 'nature', key: 'interestNature' },
  { id: 'hiking', key: 'interestHiking' },
  { id: 'beaches', key: 'interestBeaches' },
  { id: 'culture', key: 'interestCulture' },
  { id: 'food', key: 'interestFood' },
  { id: 'avoidCities', key: 'interestAvoidCities' },
  { id: 'diving', key: 'interestDiving' },
  { id: 'family', key: 'interestFamily' },
];

type TunnelStepId = 'destination' | 'dates' | 'travelers' | 'bases' | 'budget';
const TUNNEL_ORDER: TunnelStepId[] = ['destination', 'dates', 'travelers', 'bases', 'budget'];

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

function defaultDates(): { start: string; end: string } {
  const s = new Date();
  s.setDate(s.getDate() + 14);
  const e = new Date(s);
  e.setDate(e.getDate() + 5);
  return {
    start: s.toISOString().slice(0, 10),
    end: e.toISOString().slice(0, 10),
  };
}

export function TripWizard({ aiSettings, managedAi, onCreated, onOpenSettings, onClose, onToast }: TripWizardProps) {
  const { t, lang } = useI18n();
  const initialDates = defaultDates();
  const aiReady = isAIConfigured(aiSettings);
  const speechSupported = Boolean(getSpeechRecognitionCtor());

  // Default to guided Voice & Tunnel mode when AI is active
  const [mode, setMode] = useState<'assistant' | 'form'>(aiReady ? 'assistant' : 'form');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [doneSteps, setDoneSteps] = useState<TunnelStepId[]>([]);
  const [focusedStep, setFocusedStep] = useState<TunnelStepId | null>(null);

  const markStepDone = (...ids: TunnelStepId[]) => {
    setDoneSteps((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return Array.from(next);
    });
    setFocusedStep((cur) => (cur && ids.includes(cur) ? null : cur));
  };

  // Shared trip draft state (synced between Assistant and Form)
  const [destination, setDestination] = useState('');
  const [country, setCountry] = useState('');
  const [departureCity, setDepartureCity] = useState('');
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(initialDates.start);
  const [endDate, setEndDate] = useState(initialDates.end);
  const [transportMode, setTransportMode] = useState<TransportMode>('car');
  const [pace, setPace] = useState<TripPace>('mixed');
  const [optimizeTravelTime, setOptimizeTravelTime] = useState(true);
  const [letAiChooseBases, setLetAiChooseBases] = useState(true);
  const [travelersCount, setTravelersCount] = useState<number>(2);
  const [totalBudget, setTotalBudget] = useState<string>('');
  const [foodBudget, setFoodBudget] = useState<FoodBudget>('moderate');
  const [interests, setInterests] = useState<string[]>(['nature', 'food']);
  const [notes, setNotes] = useState('');
  const [bases, setBases] = useState<WizardBaseInput[]>([]);

  const [destSuggestions, setDestSuggestions] = useState<GeocodedPlace[]>([]);
  const [baseSuggestions, setBaseSuggestions] = useState<Record<string, GeocodedPlace[]>>({});

  // Conversational Assistant state
  const [messages, setMessages] = useState<InterviewMessage[]>([
    {
      role: 'assistant',
      content:
        lang === 'fr'
          ? 'Choisis ci-dessous étape par étape (ou dis tout d’un coup au micro / par écrit) — tu peux passer n’importe quelle question.'
          : 'Pick step by step below (or say everything at once by voice or text) — you can skip any step.',
    },
  ]);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [interviewBusy, setInterviewBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [readyToGenerate, setReadyToGenerate] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [progressKey, setProgressKey] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const voiceRestartTimerRef = useRef<number | null>(null);
  const committedVoiceTextRef = useRef('');
  const sessionVoiceTextRef = useRef('');
  const genAbortRef = useRef<AbortController | null>(null);
  const destAbortRef = useRef<AbortController | null>(null);
  const destTimerRef = useRef<number | null>(null);
  const baseAbortMapRef = useRef<Record<string, AbortController>>({});
  const baseTimerMapRef = useRef<Record<string, number>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const stopVoice = () => {
    shouldKeepListeningRef.current = false;
    if (voiceRestartTimerRef.current !== null) {
      window.clearTimeout(voiceRestartTimerRef.current);
      voiceRestartTimerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interviewBusy]);

  useEffect(() => {
    return () => {
      stopVoice();
      genAbortRef.current?.abort();
      destAbortRef.current?.abort();
      if (destTimerRef.current !== null) window.clearTimeout(destTimerRef.current);
      Object.values(baseAbortMapRef.current).forEach((c) => c.abort());
      Object.values(baseTimerMapRef.current).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  // Preserve the planned trip duration & shift all bases whenever startDate changes
  const handleStartDateChange = (nextStart: string) => {
    if (!nextStart) {
      setStartDate(nextStart);
      return;
    }
    const prevDuration = Math.max(0, diffDaysIso(startDate, endDate));
    const delta = diffDaysIso(startDate, nextStart);
    const nextEnd = addDaysIso(nextStart, prevDuration);
    setStartDate(nextStart);
    setEndDate(nextEnd);
    setBases((prev) =>
      prev.map((b) => {
        const shiftedIn = b.checkIn ? addDaysIso(b.checkIn, delta) : nextStart;
        const shiftedOut = b.checkOut ? addDaysIso(b.checkOut, delta) : nextEnd;
        return {
          ...b,
          checkIn: shiftedIn < nextStart ? nextStart : shiftedIn > nextEnd ? nextEnd : shiftedIn,
          checkOut: shiftedOut < nextStart ? nextStart : shiftedOut > nextEnd ? nextEnd : shiftedOut,
        };
      }),
    );
  };

  const handleEndDateChange = (nextEnd: string) => {
    if (startDate && nextEnd < startDate) {
      setEndDate(startDate);
    } else {
      setEndDate(nextEnd);
    }
  };

  const startRecognitionSession = (Ctor: new () => BrowserSpeechRecognition) => {
    const rec = new Ctor();
    rec.lang = lang === 'fr' ? 'fr-FR' : 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    sessionVoiceTextRef.current = '';

    rec.onresult = (ev) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = 0; i < ev.results.length; i++) {
        const chunk = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) {
          finalChunk += chunk;
        } else {
          interimChunk += chunk;
        }
      }
      const combinedSession = [finalChunk.trim(), interimChunk.trim()].filter(Boolean).join(' ');
      sessionVoiceTextRef.current = combinedSession;
      const fullText = [committedVoiceTextRef.current, combinedSession].filter(Boolean).join(' ');
      setChatInput(fullText);
    };

    rec.onerror = (ev) => {
      // Ignore harmless silence/aborted events so short pauses never cut the mic
      if (ev.error === 'no-speech' || ev.error === 'aborted') {
        return;
      }
      shouldKeepListeningRef.current = false;
      setListening(false);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        onToast(
          lang === 'fr'
            ? 'Accès au micro refusé — autorise le micro dans les réglages du navigateur.'
            : 'Microphone access denied — allow mic access in browser settings.',
        );
      }
    };

    rec.onend = () => {
      // Commit everything spoken during this session so nothing is lost on mobile auto-restart
      if (sessionVoiceTextRef.current) {
        committedVoiceTextRef.current = [committedVoiceTextRef.current, sessionVoiceTextRef.current]
          .filter(Boolean)
          .join(' ');
        sessionVoiceTextRef.current = '';
      }

      if (shouldKeepListeningRef.current) {
        voiceRestartTimerRef.current = window.setTimeout(() => {
          voiceRestartTimerRef.current = null;
          if (!shouldKeepListeningRef.current) return;
          startRecognitionSession(Ctor);
        }, 120);
      } else {
        setListening(false);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      shouldKeepListeningRef.current = false;
      setListening(false);
    }
  };

  const toggleVoice = () => {
    if (listening) {
      stopVoice();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onToast(
        lang === 'fr'
          ? 'La dictée vocale n’est pas supportée sur ce navigateur — utilisez le micro du clavier ou écrivez.'
          : 'Voice dictation is not supported in this browser — type or use your keyboard mic.',
      );
      return;
    }

    committedVoiceTextRef.current = chatInput.trim();
    sessionVoiceTextRef.current = '';
    shouldKeepListeningRef.current = true;
    setListening(true);
    startRecognitionSession(Ctor);
  };

  const sendChatMessage = async (textOverride?: string) => {
    const content = (textOverride ?? chatInput).trim();
    if (!content || interviewBusy) return;
    if (listening || shouldKeepListeningRef.current) {
      stopVoice();
    }

    setErrorMsg('');
    setChatInput('');
    const nextMessages: InterviewMessage[] = [...messages, { role: 'user', content }];
    setMessages(nextMessages);

    if (!aiReady) {
      setDestination((prev) => prev || content.slice(0, 40));
      setNotes((prev) => (prev ? `${prev}\n${content}` : content));
      setReadyToGenerate(true);
      setMessages([
        ...nextMessages,
        {
          role: 'assistant',
          content:
            lang === 'fr'
              ? 'Bien noté ! Tu peux passer en mode Formulaire pour ajuster les dates ou cliquer sur Générer.'
              : 'Got it! Switch to Form mode to adjust dates or click Generate.',
        },
      ]);
      return;
    }

    setInterviewBusy(true);
    try {
      const parsedBudget = Number(totalBudget);
      const turn = await runTripInterviewTurn(
        nextMessages,
        {
          destination,
          country,
          departureCity: departureCity.trim() || undefined,
          title,
          startDate,
          endDate,
          transportMode,
          pace,
          optimizeTravelTime,
          letAiChooseBases,
          travelersCount,
          totalBudget: Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : undefined,
          foodBudget,
          interests,
          bases,
          notes,
        },
        aiSettings,
        lang,
      );

      const ex = turn.extracted;
      const completedFromTurn: TunnelStepId[] = [];
      if (ex.destination) {
        setDestination(ex.destination);
        completedFromTurn.push('destination');
      }
      if (ex.country) setCountry(ex.country);
      if (ex.departureCity) setDepartureCity(ex.departureCity);
      if (ex.title) setTitle(ex.title);
      if (isValidIsoDate(ex.startDate)) {
        const prevDur = Math.max(0, diffDaysIso(startDate, endDate));
        setStartDate(ex.startDate);
        if (isValidIsoDate(ex.endDate) && ex.endDate >= ex.startDate) {
          setEndDate(ex.endDate);
        } else {
          setEndDate(addDaysIso(ex.startDate, prevDur));
        }
        completedFromTurn.push('dates');
      } else if (isValidIsoDate(ex.endDate) && ex.endDate >= startDate) {
        setEndDate(ex.endDate);
        completedFromTurn.push('dates');
      }
      if (ex.transportMode) setTransportMode(ex.transportMode);
      if (ex.pace) {
        setPace(ex.pace);
        completedFromTurn.push('travelers');
      }
      if (typeof ex.optimizeTravelTime === 'boolean') setOptimizeTravelTime(ex.optimizeTravelTime);
      if (typeof ex.letAiChooseBases === 'boolean') {
        setLetAiChooseBases(ex.letAiChooseBases);
        completedFromTurn.push('bases');
      }
      if (typeof ex.travelersCount === 'number' && ex.travelersCount > 0) {
        setTravelersCount(ex.travelersCount);
        completedFromTurn.push('travelers');
      }
      if (typeof ex.totalBudget === 'number' && ex.totalBudget > 0) {
        setTotalBudget(String(Math.round(ex.totalBudget)));
        completedFromTurn.push('budget');
      }
      if (ex.foodBudget) {
        setFoodBudget(ex.foodBudget);
        completedFromTurn.push('budget');
      }
      if (Array.isArray(ex.interests) && ex.interests.length > 0) setInterests(ex.interests);
      if (ex.notes) setNotes(ex.notes);
      if (Array.isArray(ex.bases) && ex.bases.length > 0) {
        setBases(
          ex.bases.map((b) => ({
            id: uid('base'),
            name: b.name,
            areaLabel: b.areaLabel || ex.destination || destination,
            checkIn: isValidIsoDate(b.checkIn) ? b.checkIn : isValidIsoDate(ex.startDate) ? ex.startDate : startDate,
            checkOut: isValidIsoDate(b.checkOut) ? b.checkOut : isValidIsoDate(ex.endDate) ? ex.endDate : endDate,
          })),
        );
        if (ex.letAiChooseBases === false) setLetAiChooseBases(false);
        completedFromTurn.push('bases');
      }
      if (completedFromTurn.length > 0) {
        markStepDone(...completedFromTurn);
      }

      setMessages([...nextMessages, { role: 'assistant', content: turn.assistantMessage }]);
      setQuickReplies(turn.quickReplies);
      if (turn.readyToGenerate || Boolean(ex.destination || destination)) {
        setReadyToGenerate(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant error';
      setErrorMsg(msg);
    } finally {
      setInterviewBusy(false);
    }
  };

  const handleDestChange = (val: string) => {
    setDestination(val);
    if (destTimerRef.current !== null) window.clearTimeout(destTimerRef.current);
    destAbortRef.current?.abort();
    if (val.trim().length < 2) {
      setDestSuggestions([]);
      return;
    }
    destTimerRef.current = window.setTimeout(async () => {
      const ctrl = new AbortController();
      destAbortRef.current = ctrl;
      const hits = await searchPlaces(val, lang, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setDestSuggestions(hits);
      }
    }, 260);
  };

  const handlePickDest = (place: GeocodedPlace) => {
    if (destTimerRef.current !== null) window.clearTimeout(destTimerRef.current);
    destAbortRef.current?.abort();
    setDestination(place.name);
    setCountry(place.country || '');
    if (!title.trim()) {
      setTitle(lang === 'fr' ? `Escapade · ${place.name}` : `${place.name} Trip`);
    }
    setDestSuggestions([]);
  };

  const handleBaseNameChange = (id: string, val: string) => {
    setBases((prev) => prev.map((b) => (b.id === id ? { ...b, name: val, lat: undefined, lng: undefined } : b)));
    if (baseTimerMapRef.current[id] !== undefined) window.clearTimeout(baseTimerMapRef.current[id]);
    baseAbortMapRef.current[id]?.abort();
    if (val.trim().length < 2) {
      setBaseSuggestions((prev) => ({ ...prev, [id]: [] }));
      return;
    }
    baseTimerMapRef.current[id] = window.setTimeout(async () => {
      const ctrl = new AbortController();
      baseAbortMapRef.current[id] = ctrl;
      const hits = await searchPlaces(`${val} ${destination}`.trim(), lang, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setBaseSuggestions((prev) => ({ ...prev, [id]: hits }));
      }
    }, 260);
  };

  const toggleInterest = (id: string) => {
    setInterests((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const nextStep = () => {
    setErrorMsg('');
    if (step === 1) {
      if (!destination.trim()) {
        setErrorMsg(t('wizardValidationDest'));
        return;
      }
      if (!startDate || !endDate || endDate < startDate) {
        setErrorMsg(t('wizardValidationDates'));
        return;
      }
      setStep(2);
    } else if (step === 2) {
      // Bases are now completely optional!
      setStep(3);
    }
  };

  const buildWizardInput = (): WizardInput => {
    const validBases = letAiChooseBases ? [] : bases.filter((b) => b.name.trim().length > 0);
    const safeEnd = endDate && endDate >= startDate ? endDate : startDate;
    const parsedBudget = Number(totalBudget);
    return {
      destination: destination.trim(),
      country: country.trim(),
      departureCity: departureCity.trim() || undefined,
      title: title.trim() || destination.trim(),
      startDate,
      endDate: safeEnd,
      transportMode,
      pace,
      optimizeTravelTime,
      letAiChooseBases: letAiChooseBases || validBases.length === 0,
      travelersCount: Math.max(1, travelersCount || 2),
      totalBudget: Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : undefined,
      foodBudget,
      interests,
      notes: notes.trim(),
      bases: validBases,
      lang,
    };
  };

  const handleCancelGenerate = () => {
    genAbortRef.current?.abort();
    genAbortRef.current = null;
    setGenerating(false);
    setProgressKey('');
  };

  const handleGenerate = async () => {
    setErrorMsg('');
    if (!destination.trim()) {
      setErrorMsg(t('wizardValidationDest'));
      return;
    }
    const ctrl = new AbortController();
    genAbortRef.current = ctrl;
    setGenerating(true);
    try {
      const input = buildWizardInput();
      const trip = aiReady
        ? await generateAITrip(input, aiSettings, (k) => setProgressKey(k), ctrl.signal)
        : await generateDiscoveryTrip(input, (k) => setProgressKey(k));
      if (ctrl.signal.aborted) return;
      onCreated(trip);
      onClose();
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Generation error';
      setErrorMsg(msg);
      onToast(msg);
    } finally {
      if (genAbortRef.current === ctrl) {
        genAbortRef.current = null;
        setGenerating(false);
      }
    }
  };

  const handleCreateManual = async () => {
    setErrorMsg('');
    if (!destination.trim()) {
      setErrorMsg(t('wizardValidationDest'));
      return;
    }
    setGenerating(true);
    try {
      const input = buildWizardInput();
      const resolvedBases = [];
      const sourceBases =
        input.bases.length > 0
          ? input.bases
          : [{ id: uid('base'), name: input.destination, areaLabel: input.country || input.destination, checkIn: input.startDate, checkOut: input.endDate }];

      for (const raw of sourceBases) {
        let lat = raw.lat;
        let lng = raw.lng;
        if (lat == null || lng == null) {
          const hit = (await searchPlaces(`${raw.name} ${input.destination}`, lang))[0];
          lat = hit?.lat ?? 46.2;
          lng = hit?.lng ?? 2.2;
        }
        resolvedBases.push({
          id: raw.id || uid('base'),
          name: raw.name.trim(),
          areaLabel: raw.areaLabel.trim() || input.destination,
          checkIn: raw.checkIn || input.startDate,
          checkOut: raw.checkOut || input.endDate,
          lat,
          lng,
          color: '#14665c',
          privateAddress: raw.privateAddress?.trim() || undefined,
          bookingRef: raw.bookingRef?.trim() || undefined,
        });
      }
      const trip = createBlankTrip(input, resolvedBases);
      onCreated(trip);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Creation error';
      setErrorMsg(msg);
      onToast(msg);
    } finally {
      setGenerating(false);
    }
  };

  const paceLabel = (p: TripPace) =>
    p === 'relaxed'
      ? lang === 'fr' ? 'Tranquille' : 'Relaxed'
      : p === 'active'
        ? lang === 'fr' ? 'Intense' : 'Active'
        : p === 'mixed'
          ? lang === 'fr' ? 'Mix tranquille & intense' : 'Relaxed + active mix'
          : lang === 'fr' ? 'Équilibré' : 'Balanced';

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={() => !generating && onClose()}>
      <div className="modal-dialog modal-dialog-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flex-row flex-wrap" style={{ gap: 10 }}>
            <h3>{t('wizardTitle')}</h3>
            {!generating && (
              <div className="wizard-mode-switch" role="tablist">
                <button
                  type="button"
                  className={`wizard-mode-btn flex-row ${mode === 'assistant' ? 'active' : ''}`}
                  onClick={() => setMode('assistant')}
                >
                  <MessageSquare size={13} />
                  {lang === 'fr' ? 'Voix & Chat IA' : 'Voice & AI Chat'}
                </button>
                <button
                  type="button"
                  className={`wizard-mode-btn flex-row ${mode === 'form' ? 'active' : ''}`}
                  onClick={() => setMode('form')}
                >
                  <SlidersHorizontal size={13} />
                  {lang === 'fr' ? 'Formulaire' : 'Form'}
                </button>
              </div>
            )}
          </div>
          <button type="button" className="btn-icon" disabled={generating} onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {errorMsg && (
            <div className="callout callout-warning" style={{ marginBottom: 14 }}>
              <span>{errorMsg}</span>
            </div>
          )}

          {generating ? (
            <div className="stack-md" style={{ alignItems: 'center', padding: '42px 16px', textAlign: 'center' }}>
              <Loader2 size={32} className="spin text-primary" />
              <div className="font-semibold text-base">
                {progressKey ? t(progressKey as TranslationKey) : t('loading')}
              </div>
              <p className="text-sm text-muted">
                {destination} · {startDate} → {endDate}
              </p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleCancelGenerate}>
                {t('cancel')}
              </button>
            </div>
          ) : mode === 'assistant' ? (() => {
            const isDone = (id: TunnelStepId) =>
              doneSteps.includes(id) || (id === 'destination' && Boolean(destination.trim()));
            const activeTunnelStep: TunnelStepId | null =
              focusedStep ?? TUNNEL_ORDER.find((id) => !isDone(id)) ?? null;
            const tripDurationDays = Math.max(1, diffDaysIso(startDate, endDate) + 1);

            const stepMeta: Record<TunnelStepId, { num: number; fr: string; en: string }> = {
              destination: { num: 1, fr: 'Destination', en: 'Destination' },
              dates: { num: 2, fr: 'Dates', en: 'Dates' },
              travelers: { num: 3, fr: 'Rythme', en: 'Pace' },
              bases: { num: 4, fr: 'Logements', en: 'Stays' },
              budget: { num: 5, fr: 'Budget', en: 'Budget' },
            };

            return (
              <div className="stack-md">
                {/* 5-Step Guided Tunnel Progress Strip (click any pill to edit) */}
                <div className="draft-summary-strip">
                  {TUNNEL_ORDER.map((id) => {
                    const done = isDone(id);
                    const active = activeTunnelStep === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`badge ${active ? 'badge-accent' : done ? 'badge-primary' : 'badge-neutral'}`}
                        style={{ cursor: 'pointer', border: 'none' }}
                        onClick={() => setFocusedStep(id)}
                      >
                        {done ? '✓' : `${stepMeta[id].num}.`}{' '}
                        {id === 'destination' && destination
                          ? destination
                          : id === 'dates' && done
                            ? `${tripDurationDays}j · ${startDate.slice(5)}`
                            : id === 'travelers' && done
                              ? `${travelersCount}p · ${paceLabel(pace)}`
                              : id === 'budget' && Number(totalBudget) > 0
                                ? `${totalBudget} €`
                                : lang === 'fr' ? stepMeta[id].fr : stepMeta[id].en}
                      </button>
                    );
                  })}
                </div>

                {/* Guided Current Missing-Step Choice Card */}
                {activeTunnelStep === 'destination' && (
                  <div className="slot-item stack-sm" style={{ borderColor: 'var(--primary)' }}>
                    <div className="flex-between flex-wrap" style={{ gap: 6 }}>
                      <strong className="text-sm">
                        {lang === 'fr' ? '1/5 · Il manque ta destination — où veux-tu partir ?' : '1/5 · Missing destination — where do you want to go?'}
                      </strong>
                    </div>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      {(lang === 'fr'
                        ? [
                            { label: 'Crète (Grèce)', dest: 'Crète', country: 'Grèce' },
                            { label: 'Corse (France)', dest: 'Corse', country: 'France' },
                            { label: 'Écosse', dest: 'Écosse', country: 'Royaume-Uni' },
                            { label: 'Portugal (Algarve)', dest: 'Algarve', country: 'Portugal' },
                            { label: 'Japon (Kyoto & Alpes)', dest: 'Kyoto', country: 'Japon' },
                          ]
                        : [
                            { label: 'Crete (Greece)', dest: 'Crete', country: 'Greece' },
                            { label: 'Corsica (France)', dest: 'Corsica', country: 'France' },
                            { label: 'Scotland', dest: 'Scotland', country: 'UK' },
                            { label: 'Portugal (Algarve)', dest: 'Algarve', country: 'Portugal' },
                            { label: 'Japan (Kyoto)', dest: 'Kyoto', country: 'Japan' },
                          ]
                      ).map((opt) => (
                        <button
                          key={opt.dest}
                          type="button"
                          className="chip"
                          onClick={() => {
                            setDestination(opt.dest);
                            setCountry(opt.country);
                            if (!title.trim()) setTitle(lang === 'fr' ? `Escapade · ${opt.dest}` : `${opt.dest} Trip`);
                            setReadyToGenerate(true);
                            markStepDone('destination');
                          }}
                        >
                          📍 {opt.label}
                        </button>
                      ))}
                    </div>
                    <form
                      className="flex-row"
                      style={{ gap: 6 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!destination.trim()) return;
                        if (!title.trim()) {
                          setTitle(lang === 'fr' ? `Escapade · ${destination.trim()}` : `${destination.trim()} Trip`);
                        }
                        setReadyToGenerate(true);
                        markStepDone('destination');
                      }}
                    >
                      <input
                        type="text"
                        className="input"
                        style={{ flex: 1, padding: '6px 10px' }}
                        placeholder={lang === 'fr' ? 'Ou tape une autre destination (ex : Malte, Japon, Islande)…' : 'Or type any other destination (e.g. Malta, Japan, Iceland)…'}
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                      />
                      <button type="submit" className="btn btn-primary btn-sm" disabled={!destination.trim()}>
                        OK →
                      </button>
                    </form>
                  </div>
                )}

                {activeTunnelStep === 'dates' && (
                  <div className="slot-item stack-sm" style={{ borderColor: 'var(--primary)' }}>
                    <div className="flex-between flex-wrap" style={{ gap: 6 }}>
                      <strong className="text-sm">
                        {lang === 'fr' ? '2/5 · Dates & durée du séjour' : '2/5 · Trip dates & duration'}
                      </strong>
                      <span className="badge badge-primary">
                        {tripDurationDays} {lang === 'fr' ? (tripDurationDays > 1 ? 'jours' : 'jour') : (tripDurationDays > 1 ? 'days' : 'day')}
                      </span>
                    </div>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      {[
                        { days: 3, fr: 'Week-end (3 j)', en: 'Weekend (3d)' },
                        { days: 5, fr: '5 jours', en: '5 days' },
                        { days: 7, fr: '1 semaine (7 j)', en: '1 week (7d)' },
                        { days: 10, fr: '10 jours', en: '10 days' },
                      ].map((opt) => (
                        <button
                          key={opt.days}
                          type="button"
                          className={`chip ${tripDurationDays === opt.days ? 'active' : ''}`}
                          onClick={() => setEndDate(addDaysIso(startDate, opt.days - 1))}
                        >
                          {lang === 'fr' ? opt.fr : opt.en}
                        </button>
                      ))}
                    </div>
                    <div className="form-grid form-grid-2">
                      <div className="field">
                        <label className="field-label">{t('startDate')}</label>
                        <input
                          type="date"
                          className="input"
                          value={startDate}
                          onChange={(e) => handleStartDateChange(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label className="field-label">{t('endDate')}</label>
                        <input
                          type="date"
                          className="input"
                          min={startDate}
                          value={endDate}
                          onChange={(e) => handleEndDateChange(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => markStepDone('dates')}>
                        {lang === 'fr' ? 'Pas encore décidé (Passer)' : 'Not sure yet (Skip)'}
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => markStepDone('dates')}>
                        {lang === 'fr' ? 'Valider ces dates →' : 'Confirm dates →'}
                      </button>
                    </div>
                  </div>
                )}

                {activeTunnelStep === 'travelers' && (
                  <div className="slot-item stack-sm" style={{ borderColor: 'var(--primary)' }}>
                    <strong className="text-sm">
                      {lang === 'fr' ? '3/5 · À combien et à quel rythme ?' : '3/5 · Travelers & pace'}
                    </strong>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      {[
                        { n: 1, fr: 'Solo (1)', en: 'Solo (1)' },
                        { n: 2, fr: 'À deux (2)', en: 'Couple (2)' },
                        { n: 4, fr: 'Groupe (4)', en: 'Group (4)' },
                        { n: 6, fr: 'Famille (6)', en: 'Family (6)' },
                      ].map((opt) => (
                        <button
                          key={opt.n}
                          type="button"
                          className={`chip ${travelersCount === opt.n ? 'active' : ''}`}
                          onClick={() => setTravelersCount(opt.n)}
                        >
                          👥 {lang === 'fr' ? opt.fr : opt.en}
                        </button>
                      ))}
                    </div>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      {(
                        [
                          ['mixed', lang === 'fr' ? 'Mix tranquille & intense (Recommandé)' : 'Relaxed + active mix (Recommended)'],
                          ['relaxed', lang === 'fr' ? 'Plutôt tranquille' : 'Relaxed'],
                          ['active', lang === 'fr' ? 'Intense / maximum de visites' : 'Active / packed'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          className={`chip ${pace === val ? 'active' : ''}`}
                          onClick={() => setPace(val)}
                        >
                          ⚡ {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => markStepDone('travelers')}>
                        {lang === 'fr' ? 'Passer' : 'Skip'}
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => markStepDone('travelers')}>
                        {lang === 'fr' ? 'Continuer →' : 'Continue →'}
                      </button>
                    </div>
                  </div>
                )}

                {activeTunnelStep === 'bases' && (
                  <div className="slot-item stack-sm" style={{ borderColor: 'var(--primary)' }}>
                    <strong className="text-sm">
                      {lang === 'fr' ? '4/5 · Logements (bases) & transport' : '4/5 · Stays (bases) & transport'}
                    </strong>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className={`chip ${letAiChooseBases ? 'active' : ''}`}
                        onClick={() => setLetAiChooseBases(true)}
                      >
                        ✨ {lang === 'fr' ? 'Laisser l’IA choisir les meilleures bases (Recommandé)' : 'Let AI pick optimal bases (Recommended)'}
                      </button>
                      <button
                        type="button"
                        className="chip"
                        onClick={() => {
                          setLetAiChooseBases(false);
                          if (bases.length === 0) {
                            setBases([{ id: uid('base'), name: '', areaLabel: destination, checkIn: startDate, checkOut: endDate }]);
                          }
                          setStep(2);
                          setMode('form');
                        }}
                      >
                        🏡 {lang === 'fr' ? 'J’ai déjà mes logements' : 'I already booked stays'}
                      </button>
                    </div>
                    <div className="stack-xs">
                      <span className="text-xs text-muted">
                        {lang === 'fr' ? 'Transport sur place :' : 'Local transport:'}
                      </span>
                      <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                        {(
                          [
                            ['car', 'transportCar'],
                            ['transit', 'transportTransit'],
                            ['mixed', 'transportMixed'],
                            ['walking', 'transportWalking'],
                          ] as const
                        ).map(([m, key]) => (
                          <button
                            key={m}
                            type="button"
                            className={`chip ${transportMode === m ? 'active' : ''}`}
                            onClick={() => setTransportMode(m)}
                          >
                            {t(key)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => markStepDone('bases')}>
                        {lang === 'fr' ? 'Pas encore décidé (Passer)' : 'Not sure yet (Skip)'}
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => markStepDone('bases')}>
                        {lang === 'fr' ? 'Continuer →' : 'Continue →'}
                      </button>
                    </div>
                  </div>
                )}

                {activeTunnelStep === 'budget' && (
                  <div className="slot-item stack-sm" style={{ borderColor: 'var(--primary)' }}>
                    <strong className="text-sm">
                      {lang === 'fr'
                        ? '5/5 · Ville de départ & budget total A à Z (tout compris)'
                        : '5/5 · Departure city & all-in A-to-Z budget'}
                    </strong>
                    <div className="stack-xs">
                      <span className="text-xs text-muted">
                        {lang === 'fr' ? 'Départ depuis chez vous (pour estimer vols / train / route A/R) :' : 'Departing from (for round-trip flight/train/car estimate):'}
                      </span>
                      <div className="flex-row flex-wrap" style={{ gap: 6, alignItems: 'center' }}>
                        {(lang === 'fr'
                          ? ['Paris', 'Lyon', 'Marseille', 'Bruxelles', 'Genève']
                          : ['London', 'Paris', 'New York', 'Brussels']
                        ).map((city) => (
                          <button
                            key={city}
                            type="button"
                            className={`chip ${departureCity.toLowerCase().startsWith(city.toLowerCase()) ? 'active' : ''}`}
                            onClick={() => setDepartureCity(city)}
                          >
                            ✈️ {city}
                          </button>
                        ))}
                        <input
                          type="text"
                          className="input"
                          style={{ width: 130, padding: '5px 10px' }}
                          placeholder={lang === 'fr' ? 'Autre ville…' : 'Other city…'}
                          value={departureCity}
                          onChange={(e) => setDepartureCity(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="stack-xs">
                      <span className="text-xs text-muted">
                        {lang === 'fr' ? 'Style de repas / restaurants :' : 'Dining style:'}
                      </span>
                      <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                        {(
                          [
                            ['budget', lang === 'fr' ? '€ Économique' : '€ Budget'],
                            ['moderate', lang === 'fr' ? '€€ Modéré / local (Recommandé)' : '€€ Local / moderate (Recommended)'],
                            ['gourmet', lang === 'fr' ? '€€€ Gastronomique' : '€€€ Gourmet'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            className={`chip ${foodBudget === val ? 'active' : ''}`}
                            onClick={() => setFoodBudget(val)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="stack-xs">
                      <span className="text-xs text-muted">
                        {lang === 'fr'
                          ? 'Budget global visé pour tout le groupe (vols/train + hôtels + repas + sur place) :'
                          : 'Target all-in budget for everyone (flights/train + stays + food + on-site):'}
                      </span>
                      <div className="flex-row flex-wrap" style={{ gap: 6, alignItems: 'center' }}>
                        {['1500', '3000', '5000', '8000'].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className={`chip ${totalBudget === amt ? 'active' : ''}`}
                            onClick={() => setTotalBudget(amt)}
                          >
                            ~{amt} €
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0}
                          step={50}
                          className="input"
                          style={{ width: 115, padding: '5px 10px' }}
                          placeholder={lang === 'fr' ? 'Autre (€)' : 'Other (€)'}
                          value={totalBudget}
                          onChange={(e) => setTotalBudget(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="flex-between flex-wrap" style={{ gap: 8 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => markStepDone('budget')}>
                        {lang === 'fr' ? 'Je ne veux pas répondre (Passer)' : 'Prefer not to say (Skip)'}
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => markStepDone('budget')}>
                        {lang === 'fr' ? 'Terminer →' : 'Done →'}
                      </button>
                    </div>
                  </div>
                )}

                {activeTunnelStep === null && (
                  <div className="callout callout-primary flex-between flex-wrap" style={{ gap: 10 }}>
                    <div className="stack-xs">
                      <strong className="text-sm">
                        {lang === 'fr' ? '✅ Tous les éléments sont prêts !' : '✅ Everything is ready!'}
                      </strong>
                      <span className="text-xs text-secondary">
                        {lang === 'fr'
                          ? 'Clique sur Générer ci-dessous, ou ajoute une envie précise au micro / par écrit.'
                          : 'Click Generate below, or add any extra wish by voice or text.'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Compact Conversation Feed (shows voice/text exchanges) */}
                {messages.length > 1 && (
                  <div className="chat-feed" style={{ maxHeight: 170 }}>
                    {messages.slice(1).map((m, idx) => (
                      <div key={idx} className={`chat-bubble ${m.role}`}>
                        {m.content}
                      </div>
                    ))}
                    {interviewBusy && (
                      <div className="chat-bubble assistant flex-row">
                        <Loader2 size={14} className="spin text-primary" />
                        <span className="text-xs text-muted">
                          {lang === 'fr' ? 'Kora réfléchit…' : 'Kora is thinking…'}
                        </span>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                )}

                {/* Quick clickable AI reply chips when chatting */}
                {quickReplies.length > 0 && !interviewBusy && (
                  <div className="flex-row flex-wrap">
                    {quickReplies.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        className="chip"
                        onClick={() => void sendChatMessage(qr)}
                      >
                        {qr}
                      </button>
                    ))}
                  </div>
                )}

              {/* Live voice indicator */}
              {listening && (
                <div className="flex-between text-xs font-medium text-primary" style={{ padding: '0 4px' }}>
                  <span>
                    {lang === 'fr'
                      ? '🎙️ Micro actif — tu peux faire des pauses, clique sur le micro ou Envoyer quand tu as fini.'
                      : '🎙️ Mic active — feel free to pause, tap the mic or Send when done.'}
                  </span>
                </div>
              )}

              {/* Voice + Text composer */}
              <form
                className="flex-row"
                style={{ alignItems: 'flex-end', gap: 8 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendChatMessage();
                }}
              >
                <button
                  type="button"
                  id="wizard-mic-btn"
                  className={`mic-btn ${listening ? 'listening' : ''}`}
                  onClick={toggleVoice}
                  disabled={interviewBusy}
                  title={
                    listening
                      ? lang === 'fr' ? 'Arrêter la dictée' : 'Stop listening'
                      : speechSupported
                        ? lang === 'fr' ? 'Dicter au micro' : 'Speak with microphone'
                        : lang === 'fr' ? 'Dictée vocale (selon navigateur)' : 'Voice input'
                  }
                  aria-label={lang === 'fr' ? 'Dictée vocale' : 'Voice input'}
                >
                  {listening ? <MicOff size={19} /> : <Mic size={19} />}
                </button>
                <input
                  id="wizard-chat-input"
                  className="input"
                  style={{ flex: 1 }}
                  value={chatInput}
                  onChange={(e) => {
                    setChatInput(e.target.value);
                    if (listening) {
                      committedVoiceTextRef.current = e.target.value.trim();
                      sessionVoiceTextRef.current = '';
                    }
                  }}
                  placeholder={
                    listening
                      ? lang === 'fr' ? 'Je t’écoute… parle librement (pauses autorisées)' : 'Listening… speak freely (pauses allowed)'
                      : lang === 'fr'
                        ? 'Parle au micro ou écris ton envie (destination, durée, rythme)…'
                        : 'Speak or type your trip idea (destination, duration, vibe)…'
                  }
                  disabled={interviewBusy}
                />
                <button
                  type="submit"
                  id="wizard-chat-send"
                  className="btn btn-primary"
                  style={{ height: 42, padding: '0 14px' }}
                  disabled={!chatInput.trim() || interviewBusy}
                  aria-label={lang === 'fr' ? 'Envoyer' : 'Send'}
                >
                  <Send size={16} />
                </button>
              </form>
            </div>
            );
          })() : (
            /* Classic 3-Step Form Mode */
            <>
              <div className="wizard-steps">
                {([1, 2, 3] as const).map((s) => (
                  <div key={s} className={`wizard-step ${step === s ? 'active' : step > s ? 'done' : ''}`}>
                    <span className="wizard-step-num">{s}</span>
                    <span className="truncate">
                      {s === 1 ? t('wizardStep1') : s === 2 ? t('wizardStep2') : t('wizardStep3')}
                    </span>
                  </div>
                ))}
              </div>

              {step === 1 ? (
                <div className="stack-md">
                  <div className="field autocomplete-wrap">
                    <label className="field-label" htmlFor="wizard-dest-input">{t('destLabel')}</label>
                    <input
                      id="wizard-dest-input"
                      className="input"
                      value={destination}
                      onChange={(e) => void handleDestChange(e.target.value)}
                      placeholder={t('destPlaceholder')}
                      autoFocus
                    />
                    {destSuggestions.length > 0 && (
                      <div className="autocomplete-menu">
                        {destSuggestions.map((g) => (
                          <button
                            key={`${g.lat}-${g.lng}`}
                            type="button"
                            className="autocomplete-item"
                            onClick={() => handlePickDest(g)}
                          >
                            <span className="text-sm font-semibold">{g.name}</span>
                            <span className="text-xs text-muted">{g.displayName}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="form-grid form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="wizard-title-input">{t('tripTitleLabel')}</label>
                      <input
                        id="wizard-title-input"
                        className="input"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={t('tripTitlePlaceholder')}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="wizard-departure-input">
                        {lang === 'fr' ? 'Ville de départ (vols / train A/R)' : 'Departure city (round-trip)'}
                      </label>
                      <input
                        id="wizard-departure-input"
                        className="input"
                        value={departureCity}
                        onChange={(e) => setDepartureCity(e.target.value)}
                        placeholder={lang === 'fr' ? 'Ex : Paris, Lyon, Bruxelles…' : 'E.g. London, Paris, New York…'}
                      />
                    </div>
                  </div>

                  <div className="form-grid form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="wizard-start">{t('startDate')}</label>
                      <input
                        id="wizard-start"
                        type="date"
                        className="input"
                        value={startDate}
                        onChange={(e) => handleStartDateChange(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="wizard-end">{t('endDate')}</label>
                      <input
                        id="wizard-end"
                        type="date"
                        className="input"
                        min={startDate}
                        value={endDate}
                        onChange={(e) => handleEndDateChange(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label">{t('transportLabel')}</label>
                    <div className="flex-row flex-wrap">
                      {(
                        [
                          ['car', 'transportCar'],
                          ['transit', 'transportTransit'],
                          ['mixed', 'transportMixed'],
                          ['walking', 'transportWalking'],
                        ] as const
                      ).map(([m, key]) => (
                        <button
                          key={m}
                          type="button"
                          className={`chip ${transportMode === m ? 'active' : ''}`}
                          onClick={() => setTransportMode(m)}
                        >
                          {t(key)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : step === 2 ? (
                <div className="stack-md">
                  <div className="callout callout-primary">
                    <Sparkles size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <label className="flex-row text-sm font-semibold" style={{ cursor: 'pointer', alignItems: 'flex-start' }}>
                      <input
                        type="checkbox"
                        checked={letAiChooseBases}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setLetAiChooseBases(checked);
                          if (!checked && bases.length === 0) {
                            setBases([{ id: uid('base'), name: '', areaLabel: destination, checkIn: startDate, checkOut: endDate }]);
                          }
                        }}
                        style={{ accentColor: 'var(--primary)', marginTop: 3 }}
                      />
                      <span>
                        {lang === 'fr'
                          ? 'Je n’ai pas encore réservé mes logements — laisser l’IA choisir les 1 à 3 meilleures bases pour optimiser les trajets'
                          : 'I haven’t booked stays yet — let AI recommend the 1–3 best bases to minimize travel time'}
                      </span>
                    </label>
                  </div>

                  {!letAiChooseBases && (
                    <>
                      <p className="text-sm text-secondary">{t('basesExplain')}</p>
                      {bases.map((b, idx) => (
                        <div key={b.id} className="slot-item stack-sm">
                          <div className="flex-between">
                            <span className="text-xs font-bold text-primary" style={{ textTransform: 'uppercase' }}>
                              Base {idx + 1}
                            </span>
                            <button
                              type="button"
                              className="btn-icon btn-icon-sm"
                              style={{ color: 'var(--danger)' }}
                              onClick={() => setBases((prev) => prev.filter((x) => x.id !== b.id))}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <div className="field autocomplete-wrap">
                            <label className="field-label">{t('baseNameLabel')}</label>
                            <input
                              className="input"
                              value={b.name}
                              onChange={(e) => void handleBaseNameChange(b.id, e.target.value)}
                              placeholder={t('baseNamePlaceholder')}
                            />
                            {(baseSuggestions[b.id]?.length ?? 0) > 0 && (
                              <div className="autocomplete-menu">
                                {baseSuggestions[b.id].map((g) => (
                                  <button
                                    key={`${g.lat}-${g.lng}`}
                                    type="button"
                                    className="autocomplete-item"
                                    onClick={() => {
                                      setBases((prev) =>
                                        prev.map((x) =>
                                          x.id === b.id
                                            ? { ...x, name: g.name, areaLabel: g.admin1 || g.country || g.name, lat: g.lat, lng: g.lng }
                                            : x,
                                        ),
                                      );
                                      setBaseSuggestions((prev) => ({ ...prev, [b.id]: [] }));
                                    }}
                                  >
                                    <span className="text-sm font-semibold">{g.name}</span>
                                    <span className="text-xs text-muted">{g.displayName}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="form-grid form-grid-2">
                            <div className="field">
                              <label className="field-label">{t('baseCheckIn')}</label>
                              <input
                                type="date"
                                className="input"
                                min={startDate}
                                max={endDate}
                                value={b.checkIn}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setBases((prev) =>
                                    prev.map((x) => {
                                      if (x.id !== b.id) return x;
                                      const dur = Math.max(0, diffDaysIso(x.checkIn, x.checkOut));
                                      const shiftedOut = v ? addDaysIso(v, dur) : x.checkOut;
                                      const clampedOut = endDate && shiftedOut > endDate ? endDate : shiftedOut;
                                      return { ...x, checkIn: v, checkOut: clampedOut < v ? v : clampedOut };
                                    }),
                                  );
                                }}
                              />
                            </div>
                            <div className="field">
                              <label className="field-label">{t('baseCheckOut')}</label>
                              <input
                                type="date"
                                className="input"
                                min={b.checkIn || startDate}
                                max={endDate}
                                value={b.checkOut}
                                onChange={(e) => setBases((prev) => prev.map((x) => (x.id === b.id ? { ...x, checkOut: e.target.value } : x)))}
                              />
                            </div>
                            <div className="field">
                              <label className="field-label">{t('baseRefLabel')}</label>
                              <input
                                className="input"
                                value={b.bookingRef || ''}
                                onChange={(e) => setBases((prev) => prev.map((x) => (x.id === b.id ? { ...x, bookingRef: e.target.value } : x)))}
                                placeholder={t('optional')}
                              />
                            </div>
                            <div className="field">
                              <label className="field-label">{t('baseAddressLabel')}</label>
                              <input
                                className="input"
                                value={b.privateAddress || ''}
                                onChange={(e) => setBases((prev) => prev.map((x) => (x.id === b.id ? { ...x, privateAddress: e.target.value } : x)))}
                                placeholder={t('optional')}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() =>
                          setBases((prev) => [
                            ...prev,
                            { id: uid('base'), name: '', areaLabel: destination, checkIn: startDate, checkOut: endDate },
                          ])
                        }
                      >
                        <Plus size={14} />
                        {t('addBase')}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="stack-md">
                  <div className="field">
                    <label className="field-label">{t('paceLabel')}</label>
                    <div className="flex-row flex-wrap">
                      {(
                        [
                          ['mixed', 'paceMixed'],
                          ['balanced', 'paceBalanced'],
                          ['relaxed', 'paceRelaxed'],
                          ['active', 'paceActive'],
                        ] as const
                      ).map(([val, key]) => (
                        <button
                          key={val}
                          type="button"
                          className={`chip ${pace === val ? 'active' : ''}`}
                          onClick={() => setPace(val)}
                        >
                          {t(key)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-grid form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="wizard-travelers">
                        {lang === 'fr' ? 'Nombre de voyageurs' : 'Travelers'}
                      </label>
                      <input
                        id="wizard-travelers"
                        type="number"
                        min={1}
                        max={20}
                        className="input"
                        value={travelersCount}
                        onChange={(e) => setTravelersCount(Math.max(1, Number(e.target.value) || 1))}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="wizard-budget">
                        {lang === 'fr' ? 'Budget total (€, pour tous · optionnel)' : 'Total budget (€, everyone · optional)'}
                      </label>
                      <input
                        id="wizard-budget"
                        type="number"
                        min={0}
                        step={50}
                        className="input"
                        value={totalBudget}
                        onChange={(e) => setTotalBudget(e.target.value)}
                        placeholder={lang === 'fr' ? 'ex. 1500' : 'e.g. 1500'}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label">
                      {lang === 'fr' ? 'Budget nourriture (pour tout le monde)' : 'Food budget (for everyone)'}
                    </label>
                    <div className="flex-row flex-wrap">
                      {(
                        [
                          ['budget', lang === 'fr' ? '€ Économique (street-food, snacks)' : '€ Budget (street food, casual)'],
                          ['moderate', lang === 'fr' ? '€€ Modéré / typique local' : '€€ Moderate / authentic local'],
                          ['gourmet', lang === 'fr' ? '€€€ Gastronomique / belles tables' : '€€€ Gourmet / fine dining'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          className={`chip ${foodBudget === val ? 'active' : ''}`}
                          onClick={() => setFoodBudget(val)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="callout callout-primary">
                    <label className="flex-row text-sm font-semibold" style={{ cursor: 'pointer', alignItems: 'flex-start' }}>
                      <input
                        type="checkbox"
                        checked={optimizeTravelTime}
                        onChange={(e) => setOptimizeTravelTime(e.target.checked)}
                        style={{ accentColor: 'var(--primary)', marginTop: 3 }}
                      />
                      <span>
                        {lang === 'fr'
                          ? 'Optimiser les temps de transport (regrouper chaque journée par secteur & éviter les allers-retours inutiles)'
                          : 'Optimize travel time (cluster each day by sector & avoid unnecessary back-and-forth)'}
                      </span>
                    </label>
                  </div>

                  <div className="field">
                    <label className="field-label">{t('interestsLabel')}</label>
                    <div className="flex-row flex-wrap">
                      {INTEREST_KEYS.map(({ id, key }) => (
                        <button
                          key={id}
                          type="button"
                          className={`chip ${interests.includes(id) ? 'active' : ''}`}
                          onClick={() => toggleInterest(id)}
                        >
                          {t(key)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label">{t('notesLabel')}</label>
                    <textarea
                      className="textarea"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t('notesPlaceholder')}
                    />
                  </div>

                  <div className={`callout ${aiReady ? 'callout-primary' : 'callout-info'}`}>
                    <Sparkles size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div className="flex-between flex-wrap" style={{ flex: 1, gap: 8 }}>
                      <span className="text-xs font-medium">
                        {managedAi
                          ? lang === 'fr'
                            ? 'IA Kora activée — génération sur mesure avec météo live, carte GPS et vraies photos.'
                            : 'Kora AI active — tailor-made itinerary with live weather, GPS map, and real photos.'
                          : aiReady
                            ? t('genModeAI', { provider: aiSettings.provider })
                            : t('genModeDiscovery')}
                      </span>
                      {!managedAi && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSettings}>
                          {t('configureAI')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {!generating && (
          <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
            <div>
              {mode === 'form' && step > 1 && (
                <button type="button" className="btn btn-ghost" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>
                  {t('prevStep')}
                </button>
              )}
              {mode === 'assistant' && !destination.trim() && !readyToGenerate && (
                <span className="text-xs text-muted">
                  {lang === 'fr'
                    ? 'Indique d’abord ta destination au micro ou par écrit.'
                    : 'Tell me your destination first by voice or text.'}
                </span>
              )}
            </div>
            <div className="flex-row flex-wrap">
              {mode === 'form' && step === 3 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCreateManual()}>
                  {t('createManualBtn')}
                </button>
              )}
              {mode === 'form' && step < 3 ? (
                <button type="button" id="wizard-next-btn" className="btn btn-primary" onClick={nextStep}>
                  {t('nextStep')}
                </button>
              ) : (
                <button
                  type="button"
                  id="wizard-generate-btn"
                  className="btn btn-primary"
                  disabled={interviewBusy || (mode === 'assistant' && !destination.trim() && !readyToGenerate)}
                  onClick={() => void handleGenerate()}
                >
                  <Sparkles size={15} />
                  {t('generateBtn')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
