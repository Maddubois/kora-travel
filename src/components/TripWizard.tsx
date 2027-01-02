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

  // Default to conversational Voice + Chat mode when AI is active
  const [mode, setMode] = useState<'assistant' | 'form'>(aiReady ? 'assistant' : 'form');
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Shared trip draft state (synced between Assistant and Form)
  const [destination, setDestination] = useState('');
  const [country, setCountry] = useState('');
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
  const [interests, setInterests] = useState<string[]>(['nature', 'hiking', 'food', 'avoidCities']);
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
          ? 'Parle-moi de ton voyage au micro ou à l’écrit ! Où veux-tu partir, combien de jours et à combien ? Je te poserai ensuite 1 ou 2 questions pour affiner (bases optimales, rythme, budget global & repas).'
          : 'Tell me about your trip by voice or text! Where do you want to go, for how many days, and how many travelers? I will ask 1 or 2 follow-up questions to refine bases, pace, and overall/food budget.',
    },
  ]);
  const [quickReplies, setQuickReplies] = useState<string[]>(
    lang === 'fr'
      ? [
          '6 jours en Crète en mai, nature & criques',
          '5 jours en Écosse, châteaux & randos',
          '1 semaine en Corse, mix jours tranquilles et intenses',
        ]
      : [
          '6 days in Crete in May, nature & coves',
          '5 days in Scotland, hikes & castles',
          '1 week in Corsica, mix of relaxed & active days',
        ],
  );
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

  // Auto-sync return date whenever startDate changes so endDate is NEVER before startDate
  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    if (nextStart && (!endDate || endDate < nextStart)) {
      setEndDate(nextStart);
    }
    setBases((prev) =>
      prev.map((b) => ({
        ...b,
        checkIn: b.checkIn && b.checkIn >= nextStart ? b.checkIn : nextStart,
        checkOut: b.checkOut && b.checkOut >= nextStart ? b.checkOut : nextStart,
      })),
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
      if (ex.destination) setDestination(ex.destination);
      if (ex.country) setCountry(ex.country);
      if (ex.title) setTitle(ex.title);
      if (isValidIsoDate(ex.startDate)) {
        setStartDate(ex.startDate);
        if (isValidIsoDate(ex.endDate) && ex.endDate >= ex.startDate) {
          setEndDate(ex.endDate);
        } else if (endDate < ex.startDate) {
          setEndDate(ex.startDate);
        }
      } else if (isValidIsoDate(ex.endDate) && ex.endDate >= startDate) {
        setEndDate(ex.endDate);
      }
      if (ex.transportMode) setTransportMode(ex.transportMode);
      if (ex.pace) setPace(ex.pace);
      if (typeof ex.optimizeTravelTime === 'boolean') setOptimizeTravelTime(ex.optimizeTravelTime);
      if (typeof ex.letAiChooseBases === 'boolean') setLetAiChooseBases(ex.letAiChooseBases);
      if (typeof ex.travelersCount === 'number' && ex.travelersCount > 0) setTravelersCount(ex.travelersCount);
      if (typeof ex.totalBudget === 'number' && ex.totalBudget > 0) setTotalBudget(String(Math.round(ex.totalBudget)));
      if (ex.foodBudget) setFoodBudget(ex.foodBudget);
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
          ) : mode === 'assistant' ? (
            <div className="stack-md">
              {/* Live extracted summary strip (click any pill to edit directly) */}
              <div className="draft-summary-strip">
                <button
                  type="button"
                  className={`badge ${destination ? 'badge-primary' : 'badge-neutral'}`}
                  style={{ cursor: 'pointer', border: 'none' }}
                  onClick={() => {
                    setStep(1);
                    setMode('form');
                  }}
                >
                  📍 {destination || (lang === 'fr' ? 'Destination à définir' : 'Destination TBD')}
                </button>
                <button
                  type="button"
                  className="badge badge-neutral"
                  style={{ cursor: 'pointer', border: 'none' }}
                  onClick={() => {
                    setStep(1);
                    setMode('form');
                  }}
                >
                  📅 {startDate} → {endDate}
                </button>
                <button
                  type="button"
                  className="badge badge-neutral"
                  style={{ cursor: 'pointer', border: 'none' }}
                  onClick={() => {
                    setStep(2);
                    setMode('form');
                  }}
                >
                  🏡{' '}
                  {letAiChooseBases || bases.length === 0
                    ? lang === 'fr' ? 'Bases choisies par l’IA' : 'AI picks best bases'
                    : bases.map((b) => b.name).join(' · ')}
                </button>
                <button
                  type="button"
                  className="badge badge-neutral"
                  style={{ cursor: 'pointer', border: 'none' }}
                  onClick={() => {
                    setStep(3);
                    setMode('form');
                  }}
                >
                  ⚡ {paceLabel(pace)} · 👥 {travelersCount}
                </button>
                {Number(totalBudget) > 0 && (
                  <button
                    type="button"
                    className="badge badge-accent"
                    style={{ cursor: 'pointer', border: 'none' }}
                    onClick={() => {
                      setStep(3);
                      setMode('form');
                    }}
                  >
                    💰 {totalBudget} €
                  </button>
                )}
              </div>

              {/* Conversation Feed */}
              <div className="chat-feed">
                {messages.map((m, idx) => (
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

              {/* Quick clickable reply chips */}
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
          ) : (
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
                                    prev.map((x) =>
                                      x.id === b.id
                                        ? { ...x, checkIn: v, checkOut: x.checkOut < v ? v : x.checkOut }
                                        : x,
                                    ),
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
