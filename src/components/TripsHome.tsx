import { useRef } from 'react';
import { Calendar, Copy, Plus, Trash2, Upload } from 'lucide-react';
import type { Trip } from '../types/trip';
import { importTripJson } from '../services/share';
import { useI18n } from '../i18n/useI18n';

interface TripsHomeProps {
  trips: Trip[];
  templates: Trip[];
  onOpenTrip: (trip: Trip) => void;
  onDuplicateTemplate: (tpl: Trip) => void;
  onDeleteTrip: (id: string) => void;
  onCreateNew: () => void;
  onImportTrip: (trip: Trip) => void;
  onToast: (msg: string) => void;
}

export function TripsHome({
  trips,
  templates,
  onOpenTrip,
  onDuplicateTemplate,
  onDeleteTrip,
  onCreateNew,
  onImportTrip,
  onToast,
}: TripsHomeProps) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = await importTripJson(file);
      onImportTrip(imported);
      onToast(t('tripImported'));
    } catch {
      onToast(t('importError'));
    } finally {
      e.target.value = '';
    }
  };

  const renderCard = (trip: Trip, isTemplate: boolean) => {
    const done = trip.checklist.filter((c) => c.done).length;
    const total = trip.checklist.length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;

    return (
      <article key={trip.id} className="trip-cover-card">
        <div
          className="trip-cover-media"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenTrip(trip)}
        >
          {trip.heroImageUrl && <img src={trip.heroImageUrl} alt={trip.title} loading="lazy" />}
          <div className="trip-cover-overlay">
            <div className="flex-row flex-wrap" style={{ marginBottom: 4 }}>
              {isTemplate && (
                <span className="hero-tag" style={{ background: 'var(--accent)' }}>
                  {trip.templateBadge || t('templateBadge')}
                </span>
              )}
              <span className="hero-tag">{t('daysCount', { n: trip.days.length })}</span>
              <span className="hero-tag">{t('basesCount', { n: trip.bases.length })}</span>
            </div>
            <h3>{trip.title}</h3>
          </div>
        </div>
        <div className="trip-cover-body">
          <div className="flex-row text-xs text-muted">
            <Calendar size={13} />
            <span>{trip.dateRangeLabel}</span>
          </div>
          <p className="text-sm text-secondary" style={{ flex: 1 }}>
            {trip.subtitle}
          </p>
          {!isTemplate && total > 0 && (
            <div className="stack-xs">
              <div className="flex-between text-xs text-muted">
                <span>{t('checklistProgress', { done, total })}</span>
                <span>{pct}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}
          <div className="flex-row" style={{ marginTop: 4 }}>
            <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => onOpenTrip(trip)}>
              {t('open')}
            </button>
            {isTemplate ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onDuplicateTemplate(trip)}
                title={t('duplicate')}
              >
                <Copy size={14} />
                {t('duplicate')}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                aria-label={t('delete')}
                onClick={() => {
                  if (window.confirm(t('deleteTripConfirm', { title: trip.title }))) {
                    onDeleteTrip(trip.id);
                  }
                }}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="stack-xl animate-in">
      {/* Editorial Hero */}
      <section className="home-hero">
        <div className="stack-md">
          <h1 className="home-hero-title">{t('heroTitle')}</h1>
          <p className="home-hero-sub">{t('heroSubtitle')}</p>
          <div className="flex-row flex-wrap" style={{ paddingTop: 4 }}>
            <button type="button" id="home-create-trip-btn" className="btn btn-primary btn-lg" onClick={onCreateNew}>
              <Plus size={18} />
              {t('createTrip')}
            </button>
            <button
              type="button"
              id="home-import-json-btn"
              className="btn btn-secondary btn-lg"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={17} />
              {t('importJson')}
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleFile} />
          </div>
        </div>

        <div className="home-collage" aria-hidden="true">
          {templates.slice(0, 3).map((tpl) => (
            <div key={tpl.id} className="home-collage-item" style={{ cursor: 'pointer' }} onClick={() => onOpenTrip(tpl)}>
              {tpl.heroImageUrl && <img src={tpl.heroImageUrl} alt={tpl.destination} />}
              <span className="home-collage-label">{tpl.destination}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Saved Trips */}
      <section className="stack-md">
        <div className="section-header">
          <div>
            <h2 className="section-title">{t('savedTripsTitle')}</h2>
            <p className="text-sm text-muted">{t('savedTripsSub')}</p>
          </div>
        </div>
        {trips.length === 0 ? (
          <div className="card card-pad flex-between flex-wrap">
            <p className="text-sm text-muted">{t('emptyTrips')}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={onCreateNew}>
              <Plus size={14} />
              {t('createTrip')}
            </button>
          </div>
        ) : (
          <div className="trips-grid">{trips.map((tr) => renderCard(tr, false))}</div>
        )}
      </section>

      {/* Inspiration Templates */}
      <section className="stack-md">
        <div className="section-header">
          <div>
            <h2 className="section-title">{t('templatesTitle')}</h2>
            <p className="text-sm text-muted">{t('templatesSub')}</p>
          </div>
        </div>
        <div className="trips-grid">{templates.map((tpl) => renderCard(tpl, true))}</div>
      </section>
    </div>
  );
}
