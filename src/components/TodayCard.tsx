import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  CloudRain,
  Copy,
  Home,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Route,
  Sparkles,
  Trash2,
  Umbrella,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import type { ActivitySlot, BaseAccommodation, ExpenseCategory, Trip, TripDay, TripExpense } from '../types/trip';
import { uid } from '../types/trip';
import { mapsCoordsUrl, mapsSearchUrl } from '../services/geocoding';
import { useI18n } from '../i18n/useI18n';

interface TodayCardProps {
  trip: Trip;
  day: TripDay;
  dayIndex: number;
  isLiveToday: boolean;
  isDuringTrip?: boolean;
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

type LivePanelTab = 'steps' | 'eat' | 'planb' | 'spend';

function storageKeyForDone(tripId: string): string {
  return `kora_live_done_${tripId}`;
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
  const [expAmount, setExpAmount] = useState('');
  const [expLabel, setExpLabel] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('food');

  useEffect(() => {
    setDoneIds(loadDoneSlotIds(trip.id));
  }, [trip.id]);

  const toggleDone = (slotId: string) => {
    setDoneIds((prev) => {
      const next = prev.includes(slotId) ? prev.filter((id) => id !== slotId) : [...prev, slotId];
      try {
        localStorage.setItem(storageKeyForDone(trip.id), JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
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

  const todayExpenses = (trip.expenses ?? []).filter((e) => e.date === day.date);
  const todaySpent = todayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalSpent = (trip.expenses ?? []).reduce((sum, e) => sum + e.amount, 0);
  const highRainRisk = (day.weather?.precipProb ?? 0) >= 45;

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
    });
    setExpAmount('');
    setExpLabel('');
    onToast(lang === 'fr' ? `Dépense de ${amt} € enregistrée !` : `Logged €${amt} expense!`);
  };

  return (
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
              {lang === 'fr' ? 'Revenir à aujourd’hui' : 'Back to today'}
            </button>
          )}
        </div>
        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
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

      {/* Proactive Rain Alert inside On-the-Road Cockpit */}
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
            {lang === 'fr' ? 'Voir Plan B' : 'Open Plan B'}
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
          {lang === 'fr' ? `Où manger (${day.meals.length})` : `Eat (${day.meals.length})`}
        </button>
        <button
          type="button"
          className={`chip ${panel === 'planb' ? 'active' : ''}`}
          onClick={() => setPanel('planb')}
        >
          <Umbrella size={12} />
          {lang === 'fr' ? 'Imprévu / Plan B' : 'SOS / Plan B'}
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
      </div>

      {/* PANEL 1: Live Interactive Timeline */}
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
                    {slot.duration && <span className="badge badge-neutral">{slot.duration}</span>}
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
        </div>
      )}

      {/* PANEL 2: Where to Eat Today (Lunch & Dinner with 1-tap GPS) */}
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
        </div>
      )}

      {/* PANEL 3: Offline Plan B Backups + 1-Tap AI SOS */}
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
                {lang === 'fr' ? 'SOS Sur place (adaptation IA en 1 clic)' : 'On-the-road AI SOS (1-click adapt)'}
              </span>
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
                        prompt: `Nous avons 2h de libre sur ${day.shortLabel} autour de ${day.baseName}. Ajoute une petite pépite locale authentique à moins de 15 min de trajet.`,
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
                        prompt: `We have 2 free hours on ${day.shortLabel} near ${day.baseName}. Add an authentic nearby hidden gem within 15 min.`,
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

      {/* PANEL 4: 3-Second On-the-Road Quick Expense Logger */}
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
          <button type="submit" className="btn btn-primary btn-sm" style={{ width: '100%' }}>
            <Plus size={13} />
            {lang === 'fr' ? 'Ajouter cette dépense' : 'Add expense'}
          </button>

          {todayExpenses.length > 0 && (
            <div className="stack-xs" style={{ paddingTop: 4, borderTop: '1px dashed var(--border)' }}>
              {todayExpenses.slice(-3).reverse().map((exp) => (
                <div key={exp.id} className="flex-between text-xs" style={{ gap: 8 }}>
                  <span className="truncate">{exp.label}</span>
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
        </form>
      )}

      {/* Logistics Footer: Multi-stop GPS Route + Back to Stay + Copy Ref */}
      <div className="flex-between flex-wrap" style={{ gap: 8, paddingTop: 2 }}>
        <div className="flex-row text-xs text-secondary" style={{ minWidth: 0 }}>
          {base && (
            <>
              <Home size={13} style={{ flexShrink: 0 }} />
              <span className="truncate">
                <strong>{base.name}</strong>
                {base.bookingRef ? ` · Ref ${base.bookingRef}` : ''}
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
              {lang === 'fr' ? 'Itinéraire complet du jour' : 'Full day GPS route'}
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
  );
}
