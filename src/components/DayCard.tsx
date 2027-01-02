import { useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Globe,
  ImagePlus,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Sparkles,
  Trash2,
  Utensils,
  Lightbulb,
} from 'lucide-react';
import type { ActivitySlot, BackupIdea, DayMeal, TripDay } from '../types/trip';
import { uid } from '../types/trip';
import { mapsSearchUrl } from '../services/geocoding';
import { useI18n } from '../i18n/useI18n';
import { PhotoPickerModal } from './PhotoPickerModal';

interface DayCardProps {
  day: TripDay;
  baseColor?: string;
  dailyTravelLabel?: string;
  destination: string;
  fallbackImageUrl?: string;
  editMode: boolean;
  onUpdate: (updated: TripDay) => void;
  onDeleteDay: () => void;
  onSlotAction?: (slot: ActivitySlot, mode: 'move' | 'replace') => void;
  onLightbox: (src: string, caption: string) => void;
}

export function DayCard({
  day,
  baseColor = '#14665c',
  dailyTravelLabel,
  destination,
  fallbackImageUrl,
  editMode,
  onUpdate,
  onDeleteDay,
  onSlotAction,
  onLightbox,
}: DayCardProps) {
  const { t, lang } = useI18n();
  const [mealsOpen, setMealsOpen] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const [editingHeader, setEditingHeader] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [imgStage, setImgStage] = useState<0 | 1 | 2>(0);
  const [addingSlot, setAddingSlot] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editSlotDraft, setEditSlotDraft] = useState<ActivitySlot | null>(null);
  const [addingMeal, setAddingMeal] = useState(false);
  const [addingBackup, setAddingBackup] = useState(false);

  const [slotDraft, setSlotDraft] = useState<Omit<ActivitySlot, 'id'>>({
    period: 'Matin',
    title: '',
    duration: '',
    bookingBadge: '',
    description: '',
    mapsQuery: '',
    phone: '',
    website: '',
  });
  const [mealDraft, setMealDraft] = useState<Omit<DayMeal, 'id'>>({
    type: 'Midi',
    name: '',
    description: '',
    price: '€€',
    mapsQuery: '',
  });
  const [backupDraft, setBackupDraft] = useState<Omit<BackupIdea, 'id'>>({
    title: '',
    description: '',
    mapsQuery: '',
  });

  const handleAddSlot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotDraft.title.trim()) return;
    onUpdate({
      ...day,
      slots: [...day.slots, { id: uid('slot'), ...slotDraft, title: slotDraft.title.trim() }],
    });
    setSlotDraft({ period: 'Après-midi', title: '', duration: '', bookingBadge: '', description: '', mapsQuery: '', phone: '', website: '' });
    setAddingSlot(false);
  };

  const handleAddMeal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mealDraft.name.trim()) return;
    onUpdate({
      ...day,
      meals: [...day.meals, { id: uid('meal'), ...mealDraft, name: mealDraft.name.trim() }],
    });
    setMealDraft({ type: 'Soir', name: '', description: '', price: '€€', mapsQuery: '' });
    setAddingMeal(false);
    setMealsOpen(true);
  };

  const handleAddBackup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!backupDraft.title.trim()) return;
    onUpdate({
      ...day,
      backups: [...day.backups, { id: uid('bk'), ...backupDraft, title: backupDraft.title.trim() }],
    });
    setBackupDraft({ title: '', description: '', mapsQuery: '' });
    setAddingBackup(false);
    setBackupsOpen(true);
  };

  const moveSlot = (idx: number, dir: -1 | 1) => {
    const next = [...day.slots];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdate({ ...day, slots: next });
  };

  const activeImgSrc =
    imgStage === 0
      ? day.imageUrl || fallbackImageUrl || ''
      : imgStage === 1 && fallbackImageUrl && fallbackImageUrl !== day.imageUrl
        ? fallbackImageUrl
        : '';

  return (
    <article id={`day-${day.id}`} className="day-card">
      <div className="day-card-grid">
        {/* Photo Column */}
        <div className="day-photo-col">
          {activeImgSrc ? (
            <img
              src={activeImgSrc}
              alt={day.imageCaption || day.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgStage((s) => (s === 0 ? 1 : 2))}
              onClick={() => onLightbox(activeImgSrc, day.imageCaption || day.title)}
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                minHeight: 200,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                background: `linear-gradient(135deg, ${baseColor}26, var(--bg-subtle))`,
                color: 'var(--ink-secondary)',
                fontSize: '0.84rem',
                fontWeight: 600,
                padding: 20,
                textAlign: 'center',
              }}
            >
              <span>{day.shortLabel}</span>
              <span className="text-xs text-muted">{day.baseName}</span>
            </div>
          )}
          {day.imageCaption && <div className="day-photo-caption">{day.imageCaption}</div>}
          {editMode && (
            <button
              type="button"
              className="hero-glass-btn day-photo-edit"
              onClick={() => setPhotoModalOpen(true)}
            >
              <ImagePlus size={14} />
              {t('changePhoto')}
            </button>
          )}
        </div>

        {/* Content Column */}
        <div className="day-content">
          <div className="stack-xs">
            <div className="flex-between flex-wrap">
              <div className="flex-row flex-wrap">
                <span
                  className="badge"
                  style={{ background: `${baseColor}1a`, color: baseColor }}
                >
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: baseColor }} />
                  {day.baseName}
                </span>
                {day.weather && (
                  <span className="badge badge-neutral">
                    {day.weather.icon} {day.weather.tempMax}°/{day.weather.tempMin}° · {day.weather.precipProb}%
                    {day.weather.isSeasonalAverage ? ` (${t('seasonalBadge')})` : ''}
                  </span>
                )}
                {day.dayPace && (
                  <span
                    className={`badge ${
                      day.dayPace === 'intense'
                        ? 'badge-accent'
                        : day.dayPace === 'relaxed'
                          ? 'badge-primary'
                          : 'badge-neutral'
                    }`}
                  >
                    {day.dayPace === 'intense'
                      ? lang === 'fr' ? '⚡ Intense' : '⚡ Intense'
                      : day.dayPace === 'relaxed'
                        ? lang === 'fr' ? '🌿 Tranquille' : '🌿 Relaxed'
                        : lang === 'fr' ? '⚖️ Équilibrée' : '⚖️ Balanced'}
                  </span>
                )}
                {dailyTravelLabel && (
                  <span className="badge badge-info">
                    🚗 {dailyTravelLabel}
                  </span>
                )}
              </div>
              {editMode && (
                <div className="flex-row">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingHeader((v) => !v)}>
                    {t('edit')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    aria-label={t('delete')}
                    onClick={() => {
                      if (window.confirm(t('deleteDayConfirm'))) onDeleteDay();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </div>

            {editingHeader ? (
              <div className="stack-xs" style={{ marginTop: 6 }}>
                <div className="form-grid form-grid-2">
                  <input
                    className="input"
                    value={day.fullLabel}
                    onChange={(e) => onUpdate({ ...day, fullLabel: e.target.value })}
                  />
                  <input
                    className="input"
                    value={day.title}
                    onChange={(e) => onUpdate({ ...day, title: e.target.value })}
                  />
                </div>
                <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditingHeader(false)}>
                    {t('done')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="text-xs font-semibold text-muted" style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {day.fullLabel}
                </div>
                <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.3rem', fontWeight: 600 }}>
                  {day.title}
                </h3>
              </>
            )}

            {day.weather?.summary && (
              <p className="text-xs text-muted">{day.weather.summary}</p>
            )}
          </div>

          {/* Activity Slots */}
          <div className="stack-sm">
            {day.slots.length === 0 ? (
              <p className="text-sm text-muted">{t('noSlots')}</p>
            ) : (
              day.slots.map((slot, idx) =>
                editingSlotId === slot.id && editSlotDraft ? (
                  <form
                    key={slot.id}
                    className="slot-item stack-xs"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!editSlotDraft.title.trim()) return;
                      onUpdate({
                        ...day,
                        slots: day.slots.map((s) => (s.id === slot.id ? { ...editSlotDraft, title: editSlotDraft.title.trim() } : s)),
                      });
                      setEditingSlotId(null);
                      setEditSlotDraft(null);
                    }}
                  >
                    <div className="form-grid form-grid-2">
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Moment (ex: Matin)' : 'Period (e.g. Morning)'}
                        value={editSlotDraft.period}
                        onChange={(e) => setEditSlotDraft({ ...editSlotDraft, period: e.target.value })}
                      />
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Durée (ex: 2h)' : 'Duration (e.g. 2h)'}
                        value={editSlotDraft.duration || ''}
                        onChange={(e) => setEditSlotDraft({ ...editSlotDraft, duration: e.target.value || undefined })}
                      />
                    </div>
                    <input
                      className="input"
                      placeholder={lang === 'fr' ? 'Titre *' : 'Title *'}
                      value={editSlotDraft.title}
                      onChange={(e) => setEditSlotDraft({ ...editSlotDraft, title: e.target.value })}
                      required
                    />
                    <textarea
                      className="textarea"
                      placeholder="Description"
                      value={editSlotDraft.description}
                      onChange={(e) => setEditSlotDraft({ ...editSlotDraft, description: e.target.value })}
                    />
                    <div className="form-grid form-grid-2">
                      <input
                        className="input"
                        placeholder={lang === 'fr' ? 'Badge résa (optionnel)' : 'Booking badge (optional)'}
                        value={editSlotDraft.bookingBadge || ''}
                        onChange={(e) => setEditSlotDraft({ ...editSlotDraft, bookingBadge: e.target.value || undefined })}
                      />
                      <input
                        className="input"
                        placeholder="https://... (optionnel)"
                        value={editSlotDraft.website || ''}
                        onChange={(e) => setEditSlotDraft({ ...editSlotDraft, website: e.target.value || undefined })}
                      />
                    </div>
                    <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setEditingSlotId(null);
                          setEditSlotDraft(null);
                        }}
                      >
                        {t('cancel')}
                      </button>
                      <button type="submit" className="btn btn-primary btn-sm">
                        {t('save')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div key={slot.id} className="slot-item">
                    <div className="slot-header">
                      <span className="slot-period">{slot.period}</span>
                      <div className="flex-row flex-wrap">
                        {slot.duration && (
                          <span className="badge badge-neutral">
                            <Clock size={11} />
                            {slot.duration}
                          </span>
                        )}
                        {slot.bookingBadge && (
                          <span className="badge badge-warning">{slot.bookingBadge}</span>
                        )}
                      </div>
                    </div>
                    <h4 className="text-base">{slot.title}</h4>
                    <p className="text-sm text-secondary">{slot.description}</p>
                    <div className="flex-row flex-wrap" style={{ paddingTop: 2, gap: 6 }}>
                      {slot.mapsQuery && (
                        <a
                          href={mapsSearchUrl(slot.mapsQuery)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <MapPin size={12} />
                          {t('mapsBtn')}
                        </a>
                      )}
                      {slot.phone && (
                        <a href={`tel:${slot.phone.replace(/\s+/g, '')}`} className="btn btn-secondary btn-sm">
                          <Phone size={12} />
                          {t('callBtn')}
                        </a>
                      )}
                      {slot.website && (
                        <a href={slot.website} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                          <Globe size={12} />
                          {t('webBtn')}
                        </a>
                      )}
                      {onSlotAction && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm no-print"
                            onClick={() => onSlotAction(slot, 'move')}
                            title={lang === 'fr' ? 'Déplacer vers un autre jour' : 'Move to another day'}
                          >
                            <ArrowLeftRight size={12} />
                            {lang === 'fr' ? 'Déplacer' : 'Move'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm no-print"
                            style={{ color: 'var(--primary)' }}
                            onClick={() => onSlotAction(slot, 'replace')}
                            title={lang === 'fr' ? 'Remplacer par un Plan B ou une idée IA' : 'Replace with Plan B or AI'}
                          >
                            <Sparkles size={12} />
                            {lang === 'fr' ? 'Plan B / IA' : 'Plan B / AI'}
                          </button>
                        </>
                      )}
                      {editMode && (
                        <div className="flex-row" style={{ marginLeft: 'auto', gap: 4 }}>
                          <button
                            type="button"
                            className="btn-icon btn-icon-sm"
                            aria-label={t('edit')}
                            onClick={() => {
                              setEditingSlotId(slot.id);
                              setEditSlotDraft({ ...slot });
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button type="button" className="btn-icon btn-icon-sm" disabled={idx === 0} onClick={() => moveSlot(idx, -1)} aria-label="Monter">
                            <ChevronUp size={15} />
                          </button>
                          <button type="button" className="btn-icon btn-icon-sm" disabled={idx === day.slots.length - 1} onClick={() => moveSlot(idx, 1)} aria-label="Descendre">
                            <ChevronDown size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn-icon btn-icon-sm"
                            style={{ color: 'var(--danger)' }}
                            aria-label={t('delete')}
                            onClick={() => onUpdate({ ...day, slots: day.slots.filter((s) => s.id !== slot.id) })}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ),
              )
            )}

            {editMode && (
              addingSlot ? (
                <form className="slot-item stack-xs" onSubmit={handleAddSlot}>
                  <div className="form-grid form-grid-2">
                    <input className="input" placeholder="Moment (ex: Matin, 14h)" value={slotDraft.period} onChange={(e) => setSlotDraft({ ...slotDraft, period: e.target.value })} />
                    <input className="input" placeholder="Durée (ex: 2h)" value={slotDraft.duration} onChange={(e) => setSlotDraft({ ...slotDraft, duration: e.target.value })} />
                  </div>
                  <input className="input" placeholder="Titre de l’activité *" value={slotDraft.title} onChange={(e) => setSlotDraft({ ...slotDraft, title: e.target.value })} required />
                  <textarea className="textarea" placeholder="Description" value={slotDraft.description} onChange={(e) => setSlotDraft({ ...slotDraft, description: e.target.value })} />
                  <div className="form-grid form-grid-2">
                    <input className="input" placeholder="Recherche Google Maps" value={slotDraft.mapsQuery} onChange={(e) => setSlotDraft({ ...slotDraft, mapsQuery: e.target.value })} />
                    <input className="input" placeholder="Badge réservation (optionnel)" value={slotDraft.bookingBadge} onChange={(e) => setSlotDraft({ ...slotDraft, bookingBadge: e.target.value })} />
                  </div>
                  <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingSlot(false)}>{t('cancel')}</button>
                    <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
                  </div>
                </form>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAddingSlot(true)}>
                  <Plus size={14} />
                  {t('addActivity')}
                </button>
              )
            )}
          </div>

          {/* Meals Accordion */}
          <div>
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setMealsOpen((v) => !v)}
              style={mealsOpen ? { borderRadius: '12px 12px 0 0' } : undefined}
            >
              <span className="flex-row">
                <Utensils size={14} className="text-accent" />
                {t('mealsTitle')} ({day.meals.length})
              </span>
              {mealsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {mealsOpen && (
              <div className="accordion-body">
                {day.meals.length === 0 ? (
                  <p className="text-xs text-muted">{t('noMeals')}</p>
                ) : (
                  day.meals.map((m) => (
                    <div key={m.id} className="flex-between" style={{ alignItems: 'flex-start', gap: 10 }}>
                      <div className="stack-xs" style={{ flex: 1 }}>
                        <div className="flex-row flex-wrap">
                          <span className="badge badge-accent">{m.type}</span>
                          <span className="text-sm font-semibold">{m.name}</span>
                          {m.rating && <span className="badge badge-primary">{m.rating}</span>}
                          {m.price && <span className="text-xs text-muted">{m.price}</span>}
                        </div>
                        <p className="text-xs text-secondary">{m.description}</p>
                      </div>
                      <div className="flex-row">
                        {m.mapsQuery && (
                          <a href={mapsSearchUrl(m.mapsQuery)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                            <MapPin size={12} />
                            {t('mapsBtn')}
                          </a>
                        )}
                        {editMode && (
                          <button
                            type="button"
                            className="btn-icon btn-icon-sm"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => onUpdate({ ...day, meals: day.meals.filter((x) => x.id !== m.id) })}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
                {editMode && (
                  addingMeal ? (
                    <form className="stack-xs" onSubmit={handleAddMeal} style={{ paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                      <div className="form-grid form-grid-2">
                        <input className="input" placeholder="Midi / Soir" value={mealDraft.type} onChange={(e) => setMealDraft({ ...mealDraft, type: e.target.value })} />
                        <input className="input" placeholder="Nom du resto *" value={mealDraft.name} onChange={(e) => setMealDraft({ ...mealDraft, name: e.target.value })} required />
                      </div>
                      <input className="input" placeholder="Conseil / plat typique" value={mealDraft.description} onChange={(e) => setMealDraft({ ...mealDraft, description: e.target.value })} />
                      <input className="input" placeholder="Recherche Google Maps" value={mealDraft.mapsQuery} onChange={(e) => setMealDraft({ ...mealDraft, mapsQuery: e.target.value })} />
                      <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingMeal(false)}>{t('cancel')}</button>
                        <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAddingMeal(true)}>
                      <Plus size={13} />
                      {t('addMeal')}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {/* Backups Accordion */}
          <div>
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setBackupsOpen((v) => !v)}
              style={backupsOpen ? { borderRadius: '12px 12px 0 0' } : undefined}
            >
              <span className="flex-row">
                <Lightbulb size={14} className="text-primary" />
                {t('backupsTitle')} ({day.backups.length})
              </span>
              {backupsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {backupsOpen && (
              <div className="accordion-body">
                {day.backups.length === 0 ? (
                  <p className="text-xs text-muted">{t('noBackups')}</p>
                ) : (
                  day.backups.map((b) => (
                    <div key={b.id} className="flex-between" style={{ alignItems: 'flex-start', gap: 10 }}>
                      <div className="stack-xs" style={{ flex: 1 }}>
                        <div className="text-sm font-semibold">{b.title}</div>
                        <p className="text-xs text-secondary">{b.description}</p>
                      </div>
                      <div className="flex-row">
                        {b.mapsQuery && (
                          <a href={mapsSearchUrl(b.mapsQuery)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                            <MapPin size={12} />
                            {t('mapsBtn')}
                          </a>
                        )}
                        {editMode && (
                          <button
                            type="button"
                            className="btn-icon btn-icon-sm"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => onUpdate({ ...day, backups: day.backups.filter((x) => x.id !== b.id) })}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
                {editMode && (
                  addingBackup ? (
                    <form className="stack-xs" onSubmit={handleAddBackup} style={{ paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                      <input className="input" placeholder="Titre du plan B *" value={backupDraft.title} onChange={(e) => setBackupDraft({ ...backupDraft, title: e.target.value })} required />
                      <input className="input" placeholder="Description" value={backupDraft.description} onChange={(e) => setBackupDraft({ ...backupDraft, description: e.target.value })} />
                      <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingBackup(false)}>{t('cancel')}</button>
                        <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAddingBackup(true)}>
                      <Plus size={13} />
                      {t('addBackup')}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {photoModalOpen && (
        <PhotoPickerModal
          initialQuery={`${destination} ${day.title}`}
          onClose={() => setPhotoModalOpen(false)}
          onSelect={(url, caption) => onUpdate({ ...day, imageUrl: url, imageCaption: caption })}
        />
      )}
    </article>
  );
}
