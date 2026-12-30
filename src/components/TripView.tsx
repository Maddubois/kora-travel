import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  ImagePlus,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Utensils,
  Wallet,
} from 'lucide-react';
import type { ActivitySlot, AISettings, Trip, TripDay } from '../types/trip';
import { uid } from '../types/trip';
import { fetchTripWeather } from '../services/weather';
import { estimateSegmentMinutes, formatDurationMinutes, mapsCoordsUrl, mapsSearchUrl } from '../services/geocoding';
import { useI18n } from '../i18n/useI18n';
import { DayCard } from './DayCard';
import { MapView } from './MapView';
import { RestaurantsView } from './RestaurantsView';
import { CultureView } from './CultureView';
import { HighlightsView } from './HighlightsView';
import { MissedClassicsView } from './MissedClassicsView';
import { PracticalView } from './PracticalView';
import { PhotoPickerModal } from './PhotoPickerModal';
import { ShareModal } from './ShareModal';
import { SlotActionModal } from './SlotActionModal';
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
  const [activeTab, setActiveTab] = useState<TripTab>('programme');
  const [baseFilter, setBaseFilter] = useState<string>('all');
  const [editMode, setEditMode] = useState(false);
  const [revealPrivate, setRevealPrivate] = useState(false);
  const [refreshingWeather, setRefreshingWeather] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [heroPickerOpen, setHeroPickerOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  const [slotAction, setSlotAction] = useState<{ day: TripDay; slot: ActivitySlot; mode: 'move' | 'replace' } | null>(null);

  const visibleDays = baseFilter === 'all' ? trip.days : trip.days.filter((d) => d.baseId === baseFilter);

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
    const nextDays = trip.days.map((d) => {
      if (sourceDay.id === targetDayId && d.id === sourceDay.id) {
        return { ...d, slots: d.slots.map((s) => (s.id === slot.id ? movedSlot : s)) };
      }
      if (d.id === sourceDay.id) {
        return { ...d, slots: d.slots.filter((s) => s.id !== slot.id) };
      }
      if (d.id === targetDayId) {
        return { ...d, slots: [...d.slots, movedSlot] };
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

  const handleReplaceSlot = (replacement: ActivitySlot) => {
    if (!slotAction) return;
    const { day: sourceDay, slot } = slotAction;
    const nextDays = trip.days.map((d) =>
      d.id === sourceDay.id
        ? { ...d, slots: d.slots.map((s) => (s.id === slot.id ? replacement : s)) }
        : d,
    );
    onUpdateTrip({ ...trip, days: nextDays, updatedAt: new Date().toISOString() });
    onToast(lang === 'fr' ? `Créneau remplacé par « ${replacement.title} »` : `Slot replaced with "${replacement.title}"`);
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
      imageUrl: trip.heroImageUrl,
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
          {trip.heroImageUrl && <img src={trip.heroImageUrl} alt={trip.title} />}
          <div className="trip-hero-scrim" />

          <div className="trip-hero-top no-print">
            <button type="button" className="hero-glass-btn" onClick={onBack}>
              <ArrowLeft size={14} />
              <span className="hide-xs">{t('myTrips')}</span>
            </button>
            <div className="flex-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              {editMode && (
                <button type="button" className="hero-glass-btn" onClick={() => setHeroPickerOpen(true)}>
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
              <span className="hero-tag">{trip.dateRangeLabel}</span>
              <span className="hero-tag">{t('daysCount', { n: trip.days.length })}</span>
              <span className="hero-tag">{t('basesCount', { n: trip.bases.length })}</span>
              {trip.templateBadge && <span className="hero-tag" style={{ background: 'var(--accent)' }}>{trip.templateBadge}</span>}
            </div>
            <h1 className="trip-hero-title">{trip.title}</h1>
            <p className="trip-hero-sub">{trip.subtitle}</p>
          </div>
        </div>

        {/* Multi-base Strip */}
        {trip.bases.length > 0 && (
          <div className="bases-strip">
            {trip.bases.map((b, i) => {
              const query = encodeURIComponent(`${b.name} ${trip.destination}`.trim());
              const adults = trip.travelersCount || 2;
              const bookingUrl = `https://www.booking.com/searchresults.html?ss=${query}&checkin=${encodeURIComponent(b.checkIn)}&checkout=${encodeURIComponent(b.checkOut)}&group_adults=${adults}`;
              const airbnbUrl = `https://www.airbnb.com/s/${query}/homes?checkin=${encodeURIComponent(b.checkIn)}&checkout=${encodeURIComponent(b.checkOut)}&adults=${adults}`;
              return (
                <div key={b.id} className="base-item">
                  <div className="flex-row" style={{ alignItems: 'flex-start', minWidth: 0 }}>
                    <span className="base-dot" style={{ background: b.color || DEFAULT_BASE_COLORS[i % DEFAULT_BASE_COLORS.length] }} />
                    <div className="stack-xs" style={{ minWidth: 0 }}>
                      <div className="text-sm font-bold truncate">{b.name}</div>
                      <div className="text-xs text-muted">
                        {b.areaLabel} · {b.checkIn} → {b.checkOut}
                      </div>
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
                      {revealPrivate && (b.bookingRef || b.privateAddress) && (
                        <div className="text-xs text-primary font-medium">
                          {b.bookingRef && <div>Ref: {b.bookingRef}</div>}
                          {b.privateAddress && <div>{b.privateAddress}</div>}
                        </div>
                      )}
                    </div>
                  </div>
                  <a
                    href={b.mapsQuery ? mapsSearchUrl(b.mapsQuery) : mapsCoordsUrl(b.lat, b.lng, b.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-icon btn-icon-sm"
                    title="GPS"
                  >
                    <MapPin size={15} />
                  </a>
                </div>
              );
            })}
          </div>
        )}

        {/* Quick Links & Private Toggle */}
        {(trip.quickLinks.length > 0 || hasPrivateData) && (
          <div className="quick-links-bar hide-scrollbar no-print">
            {trip.quickLinks.map((ql) => (
              <a
                key={ql.id}
                href={ql.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`quick-link-pill ${ql.style === 'primary' ? 'primary' : ''}`}
              >
                {ql.label}
              </a>
            ))}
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

      {/* Budget & Realism Assessment Banner */}
      {trip.budgetAssessment && (
        <section
          className={`callout ${
            trip.budgetAssessment.status === 'unrealistic' || trip.budgetAssessment.status === 'tight'
              ? 'callout-warning'
              : 'callout-primary'
          }`}
          style={{ alignItems: 'flex-start' }}
        >
          <Wallet size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="stack-xs" style={{ flex: 1 }}>
            <div className="flex-between flex-wrap" style={{ gap: 8 }}>
              <strong className="text-sm">
                {trip.budgetAssessment.status === 'unrealistic'
                  ? lang === 'fr'
                    ? 'Budget insuffisant pour cette durée'
                    : 'Budget too low for this duration'
                  : trip.budgetAssessment.status === 'tight'
                    ? lang === 'fr'
                      ? 'Budget serré — faisable avec quelques arbitrages'
                      : 'Tight budget — feasible with adjustments'
                    : lang === 'fr'
                      ? 'Estimation budgétaire réaliste'
                      : 'Realistic budget estimate'}
              </strong>
              <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                {trip.totalBudget && (
                  <span className="badge badge-neutral">
                    {lang === 'fr' ? `Budget visé : ${trip.totalBudget} €` : `Target: €${trip.totalBudget}`}
                  </span>
                )}
                <span className="badge badge-primary">
                  {lang === 'fr'
                    ? `Minimum réaliste : ${trip.budgetAssessment.estimatedMinTotal}`
                    : `Realistic minimum: ${trip.budgetAssessment.estimatedMinTotal}`}
                </span>
              </div>
            </div>
            {trip.budgetAssessment.breakdown && (
              <div className="text-xs text-secondary">{trip.budgetAssessment.breakdown}</div>
            )}
            {trip.budgetAssessment.advice && (
              <div className="text-xs font-medium">{trip.budgetAssessment.advice}</div>
            )}
            {trip.budgetAssessment.alternatives && trip.budgetAssessment.alternatives.length > 0 && (
              <ul style={{ margin: '4px 0 0 18px', padding: 0 }} className="stack-xs text-xs text-secondary">
                {trip.budgetAssessment.alternatives.map((alt, idx) => (
                  <li key={idx}>{alt}</li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Interactive Weather Strip */}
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

            {editMode && (
              <button type="button" className="btn btn-primary btn-sm" onClick={handleAddDay}>
                <Plus size={14} />
                {t('addDay')}
              </button>
            )}
          </div>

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
                />
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'carte' && (
        <MapView
          trip={trip}
          editMode={editMode}
          onUpdatePoints={(mapPoints) =>
            onUpdateTrip({ ...trip, mapPoints, updatedAt: new Date().toISOString() })
          }
        />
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
          destination={trip.destination}
          editMode={editMode}
          onChange={(missedClassics) =>
            onUpdateTrip({ ...trip, missedClassics, updatedAt: new Date().toISOString() })
          }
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
