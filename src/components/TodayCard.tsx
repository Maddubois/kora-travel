import { ChevronLeft, ChevronRight, Copy, Home, MapPin, Navigation, Sparkles } from 'lucide-react';
import type { ActivitySlot, BaseAccommodation, Trip, TripDay } from '../types/trip';
import { mapsCoordsUrl, mapsSearchUrl } from '../services/geocoding';
import { useI18n } from '../i18n/useI18n';

interface TodayCardProps {
  trip: Trip;
  day: TripDay;
  dayIndex: number;
  isLiveToday: boolean;
  onStepDay?: (delta: -1 | 1) => void;
  onJumpToDay: (dayId: string) => void;
  onReplaceSlot: (day: TripDay, slot: ActivitySlot) => void;
  onToast: (msg: string) => void;
}

function pickCurrentSlot(slots: ActivitySlot[]): ActivitySlot | null {
  if (slots.length === 0) return null;
  const hour = new Date().getHours();
  const match = slots.find((s) => {
    const p = s.period.toLowerCase();
    if (hour < 12) return p.includes('matin') || p.includes('morning');
    if (hour < 14) return p.includes('midi') || p.includes('lunch') || p.includes('après') || p.includes('afternoon');
    if (hour < 18) return p.includes('après') || p.includes('apres') || p.includes('afternoon');
    if (hour < 20) return p.includes('fin') || p.includes('late') || p.includes('soir') || p.includes('evening');
    return p.includes('soir') || p.includes('evening') || p.includes('night');
  });
  return match ?? slots[0];
}

export function TodayCard({
  trip,
  day,
  dayIndex,
  isLiveToday,
  onStepDay,
  onJumpToDay,
  onReplaceSlot,
  onToast,
}: TodayCardProps) {
  const { lang } = useI18n();
  const nextSlot = pickCurrentSlot(day.slots);
  const base: BaseAccommodation | undefined =
    trip.bases.find((b) => b.id === day.baseId) ?? trip.bases[0];

  const homeUrl = base
    ? base.privateAddress
      ? mapsSearchUrl(base.privateAddress)
      : base.mapsQuery
        ? mapsSearchUrl(base.mapsQuery)
        : mapsCoordsUrl(base.lat, base.lng, base.name)
    : undefined;

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      onToast(lang === 'fr' ? `${label} copié` : `${label} copied`);
    });
  };

  return (
    <section
      className="card card-pad stack-sm no-print"
      style={{ borderColor: 'var(--primary)', background: 'var(--primary-soft)' }}
    >
      <div className="flex-between flex-wrap" style={{ gap: 8 }}>
        <div className="flex-row" style={{ gap: 8 }}>
          <span
            className="badge badge-primary"
            style={{ background: 'var(--primary)', color: '#fff' }}
          >
            <Navigation size={11} />
            {isLiveToday
              ? lang === 'fr' ? 'Aujourd’hui · Sur place' : 'Today · On the road'
              : lang === 'fr' ? 'Mode Sur place' : 'On-the-road mode'}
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
        </div>
        {day.weather && (
          <span className="badge badge-neutral" style={{ background: 'var(--surface)' }}>
            {day.weather.icon} {day.weather.tempMax}°/{day.weather.tempMin}° · {day.weather.precipProb}%
          </span>
        )}
      </div>

      {nextSlot ? (
        <div
          className="slot-item"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex-between flex-wrap" style={{ gap: 6 }}>
            <span className="slot-period">{nextSlot.period}</span>
            {nextSlot.duration && <span className="badge badge-neutral">{nextSlot.duration}</span>}
          </div>
          <div className="text-base font-bold">{nextSlot.title}</div>
          <div className="flex-row flex-wrap" style={{ gap: 6, paddingTop: 2 }}>
            <a
              href={mapsSearchUrl(nextSlot.mapsQuery || `${nextSlot.title} ${trip.destination}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm"
            >
              <MapPin size={13} />
              {lang === 'fr' ? 'Y aller (GPS)' : 'Go (GPS)'}
            </a>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onReplaceSlot(day, nextSlot)}
            >
              <Sparkles size={13} />
              {lang === 'fr' ? 'Imprévu / Plan B' : 'Rain / Plan B'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onJumpToDay(day.id)}
            >
              {lang === 'fr' ? 'Voir la journée' : 'Full day'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-between flex-wrap" style={{ gap: 8 }}>
          <span className="text-sm text-secondary">
            {lang === 'fr' ? 'Journée libre — aucune étape imposée.' : 'Free day — no fixed stops.'}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onJumpToDay(day.id)}>
            {lang === 'fr' ? 'Voir la journée' : 'View day'}
          </button>
        </div>
      )}

      {base && (
        <div className="flex-between flex-wrap" style={{ gap: 8, paddingTop: 2 }}>
          <div className="flex-row text-xs text-secondary" style={{ minWidth: 0 }}>
            <Home size={13} style={{ flexShrink: 0 }} />
            <span className="truncate">
              <strong>{base.name}</strong>
              {base.bookingRef ? ` · Ref ${base.bookingRef}` : ''}
            </span>
          </div>
          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
            {base.bookingRef && (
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
      )}
    </section>
  );
}
