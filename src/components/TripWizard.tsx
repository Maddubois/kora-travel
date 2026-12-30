import { useState } from 'react';
import { Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { AISettings, GeocodedPlace, TransportMode, Trip, TripPace, WizardBaseInput, WizardInput } from '../types/trip';
import { uid } from '../types/trip';
import { searchPlaces } from '../services/geocoding';
import { createBlankTrip, generateDiscoveryTrip } from '../services/discoveryPlanner';
import { generateAITrip, isAIConfigured } from '../services/aiPlanner';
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
  e.setDate(e.getDate() + 4);
  return {
    start: s.toISOString().slice(0, 10),
    end: e.toISOString().slice(0, 10),
  };
}

export function TripWizard({ aiSettings, managedAi, onCreated, onOpenSettings, onClose, onToast }: TripWizardProps) {
  const { t, lang } = useI18n();
  const initialDates = defaultDates();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [destination, setDestination] = useState('');
  const [country, setCountry] = useState('');
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(initialDates.start);
  const [endDate, setEndDate] = useState(initialDates.end);
  const [transportMode, setTransportMode] = useState<TransportMode>('car');
  const [pace, setPace] = useState<TripPace>('balanced');
  const [interests, setInterests] = useState<string[]>(['nature', 'hiking', 'food', 'avoidCities']);
  const [notes, setNotes] = useState('');
  const [destSuggestions, setDestSuggestions] = useState<GeocodedPlace[]>([]);
  const [baseSuggestions, setBaseSuggestions] = useState<Record<string, GeocodedPlace[]>>({});

  const [bases, setBases] = useState<WizardBaseInput[]>([
    { id: uid('base'), name: '', areaLabel: '', checkIn: initialDates.start, checkOut: initialDates.end },
  ]);

  const [generating, setGenerating] = useState(false);
  const [progressKey, setProgressKey] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');

  const aiReady = isAIConfigured(aiSettings);

  const handleDestChange = async (val: string) => {
    setDestination(val);
    if (val.trim().length >= 2) {
      const hits = await searchPlaces(val, lang);
      setDestSuggestions(hits);
    } else {
      setDestSuggestions([]);
    }
  };

  const handlePickDest = (place: GeocodedPlace) => {
    setDestination(place.name);
    setCountry(place.country || '');
    if (!title.trim()) {
      setTitle(lang === 'fr' ? `Escapade · ${place.name}` : `${place.name} Trip`);
    }
    setBases((prev) =>
      prev.length === 1 && !prev[0].name.trim()
        ? [{ ...prev[0], name: place.name, areaLabel: place.admin1 || place.country || place.name, lat: place.lat, lng: place.lng, checkIn: startDate, checkOut: endDate }]
        : prev,
    );
    setDestSuggestions([]);
  };

  const handleBaseNameChange = async (id: string, val: string) => {
    setBases((prev) => prev.map((b) => (b.id === id ? { ...b, name: val, lat: undefined, lng: undefined } : b)));
    if (val.trim().length >= 2) {
      const hits = await searchPlaces(`${val} ${destination}`.trim(), lang);
      setBaseSuggestions((prev) => ({ ...prev, [id]: hits }));
    } else {
      setBaseSuggestions((prev) => ({ ...prev, [id]: [] }));
    }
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
      setBases((prev) =>
        prev.map((b, i) => ({
          ...b,
          checkIn: i === 0 && !b.checkIn ? startDate : b.checkIn || startDate,
          checkOut: i === prev.length - 1 ? endDate : b.checkOut || endDate,
          name: b.name || (i === 0 ? destination : ''),
          areaLabel: b.areaLabel || destination,
        })),
      );
      setStep(2);
    } else if (step === 2) {
      const valid = bases.some((b) => b.name.trim().length > 0);
      if (!valid) {
        setErrorMsg(t('wizardValidationBase'));
        return;
      }
      setStep(3);
    }
  };

  const buildWizardInput = (): WizardInput => ({
    destination: destination.trim(),
    country: country.trim(),
    title: title.trim() || destination.trim(),
    startDate,
    endDate,
    transportMode,
    pace,
    interests,
    notes: notes.trim(),
    bases: bases.filter((b) => b.name.trim().length > 0),
    lang,
  });

  const handleGenerate = async () => {
    setErrorMsg('');
    setGenerating(true);
    try {
      const input = buildWizardInput();
      const trip = aiReady
        ? await generateAITrip(input, aiSettings, (k) => setProgressKey(k))
        : await generateDiscoveryTrip(input, (k) => setProgressKey(k));
      onCreated(trip);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation error';
      setErrorMsg(msg);
      onToast(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateManual = async () => {
    setGenerating(true);
    try {
      const input = buildWizardInput();
      const resolvedBases = [];
      for (const raw of input.bases) {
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
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={() => !generating && onClose()}>
      <div className="modal-dialog modal-dialog-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{t('wizardTitle')}</h3>
          <button type="button" className="btn-icon" disabled={generating} onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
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
            </div>
          ) : step === 1 ? (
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
                  <input id="wizard-start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="wizard-end">{t('endDate')}</label>
                  <input id="wizard-end" type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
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
                  ).map(([mode, key]) => (
                    <button
                      key={mode}
                      type="button"
                      className={`chip ${transportMode === mode ? 'active' : ''}`}
                      onClick={() => setTransportMode(mode)}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : step === 2 ? (
            <div className="stack-md">
              <p className="text-sm text-secondary">{t('basesExplain')}</p>
              {bases.map((b, idx) => (
                <div key={b.id} className="slot-item stack-sm">
                  <div className="flex-between">
                    <span className="text-xs font-bold text-primary" style={{ textTransform: 'uppercase' }}>
                      Base {idx + 1}
                    </span>
                    {bases.length > 1 && (
                      <button
                        type="button"
                        className="btn-icon btn-icon-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => setBases((prev) => prev.filter((x) => x.id !== b.id))}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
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
                        value={b.checkIn}
                        onChange={(e) => setBases((prev) => prev.map((x) => (x.id === b.id ? { ...x, checkIn: e.target.value } : x)))}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">{t('baseCheckOut')}</label>
                      <input
                        type="date"
                        className="input"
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
            </div>
          ) : (
            <div className="stack-md">
              <div className="field">
                <label className="field-label">{t('paceLabel')}</label>
                <div className="flex-row flex-wrap">
                  {(
                    [
                      ['relaxed', 'paceRelaxed'],
                      ['balanced', 'paceBalanced'],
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
        </div>

        {!generating && (
          <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
            <div>
              {step > 1 && (
                <button type="button" className="btn btn-ghost" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>
                  {t('prevStep')}
                </button>
              )}
            </div>
            <div className="flex-row flex-wrap">
              {step === 3 && (
                <button type="button" className="btn btn-secondary" onClick={() => void handleCreateManual()}>
                  {t('createManualBtn')}
                </button>
              )}
              {step < 3 ? (
                <button type="button" id="wizard-next-btn" className="btn btn-primary" onClick={nextStep}>
                  {t('nextStep')}
                </button>
              ) : (
                <button type="button" id="wizard-generate-btn" className="btn btn-primary" onClick={() => void handleGenerate()}>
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
