import { useState } from 'react';
import { CalendarPlus, ImagePlus, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { MissedClassic, TripDay } from '../types/trip';
import { uid } from '../types/trip';
import { useI18n } from '../i18n/useI18n';
import { safeImageUrl } from '../utils/urlSafety';
import { PhotoPickerModal } from './PhotoPickerModal';

interface MissedClassicsViewProps {
  items: MissedClassic[];
  days?: TripDay[];
  destination: string;
  editMode: boolean;
  readOnly?: boolean;
  integratingId?: string | null;
  onChange: (items: MissedClassic[]) => void;
  onIntegrateWithAI?: (item: MissedClassic) => void;
  onAddToDay?: (item: MissedClassic, dayId: string) => void;
  onLightbox: (src: string, caption: string) => void;
}

export function MissedClassicsView({
  items,
  days = [],
  destination,
  editMode,
  readOnly,
  integratingId,
  onChange,
  onIntegrateWithAI,
  onAddToDay,
  onLightbox,
}: MissedClassicsViewProps) {
  const { t, lang } = useI18n();
  const [adding, setAdding] = useState(false);
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [manualDayPickerFor, setManualDayPickerFor] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', verdict: '', why: '', swap: '', imageUrl: '' });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    onChange([...items, { id: uid('mc'), ...draft, title: draft.title.trim() }]);
    setDraft({ title: '', verdict: '', why: '', swap: '', imageUrl: '' });
    setAdding(false);
  };

  return (
    <div className="stack-md animate-in">
      <div className="flex-between flex-wrap">
        <div>
          <h2 className="section-title">{t('missedTitle')}</h2>
          <p className="text-sm text-muted">{t('missedSub')}</p>
        </div>
        {editMode && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
            <Plus size={15} />
            {t('addMissed')}
          </button>
        )}
      </div>

      {editMode && adding && (
        <form className="card card-pad stack-sm" onSubmit={handleAdd}>
          <div className="form-grid form-grid-2">
            <input className="input" placeholder="Titre / Title *" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
            <input className="input" placeholder="Verdict (ex: Trop urbain, Optionnel)" value={draft.verdict} onChange={(e) => setDraft({ ...draft, verdict: e.target.value })} />
          </div>
          <textarea className="textarea" placeholder={t('whySkipped')} value={draft.why} onChange={(e) => setDraft({ ...draft, why: e.target.value })} />
          <textarea className="textarea" placeholder={t('easySwap')} value={draft.swap} onChange={(e) => setDraft({ ...draft, swap: e.target.value })} />
          <div className="flex-row flex-wrap">
            <input className="input" style={{ flex: 1 }} placeholder="Image URL" value={draft.imageUrl} onChange={(e) => setDraft({ ...draft, imageUrl: e.target.value })} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPickingFor('__new__')}>
              <ImagePlus size={14} /> Wikimedia
            </button>
          </div>
          <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>{t('cancel')}</button>
            <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
          </div>
        </form>
      )}

      <div className="cards-grid-2">
        {items.map((item) => {
          const isIntegrating = integratingId === item.id;
          const safeImg = safeImageUrl(item.imageUrl);
          return (
            <article key={item.id} className="media-card">
              {safeImg && (
                <div className="media-card-img">
                  <img
                    src={safeImg}
                    alt={item.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onClick={() => onLightbox(safeImg, item.title)}
                  />
                  {editMode && (
                    <button
                      type="button"
                      className="hero-glass-btn day-photo-edit"
                      onClick={() => setPickingFor(item.id)}
                    >
                      <ImagePlus size={14} />
                    </button>
                  )}
                </div>
              )}
              <div className="media-card-body">
                <div className="flex-between flex-wrap">
                  <h3 className="text-base">{item.title}</h3>
                  {item.verdict && <span className="badge badge-warning">{item.verdict}</span>}
                </div>
                <p className="text-sm text-secondary">
                  <strong>{t('whySkipped')} </strong>
                  {item.why}
                </p>
                {item.swap && (
                  <p className="text-sm text-primary">
                    <strong>{t('easySwap')} </strong>
                    {item.swap}
                  </p>
                )}

                {!readOnly && days.length > 0 && (onIntegrateWithAI || onAddToDay) && (
                  <div className="stack-xs no-print" style={{ paddingTop: 4 }}>
                    <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                      {onIntegrateWithAI && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={Boolean(integratingId)}
                          onClick={() => onIntegrateWithAI(item)}
                        >
                          {isIntegrating ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                          {lang === 'fr' ? 'Intégrer au programme (IA)' : 'Add to itinerary (AI)'}
                        </button>
                      )}
                      {onAddToDay && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={Boolean(integratingId)}
                          onClick={() =>
                            setManualDayPickerFor((cur) => (cur === item.id ? null : item.id))
                          }
                        >
                          <CalendarPlus size={13} />
                          {lang === 'fr' ? 'Ajouter à un jour' : 'Add to a day'}
                        </button>
                      )}
                    </div>
                    {manualDayPickerFor === item.id && onAddToDay && (
                      <div className="flex-row flex-wrap" style={{ gap: 5, paddingTop: 2 }}>
                        {days.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            className="chip"
                            onClick={() => {
                              onAddToDay(item, d.id);
                              setManualDayPickerFor(null);
                            }}
                          >
                            + {d.shortLabel} ({d.baseName})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {editMode && (
                  <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => onChange(items.filter((i) => i.id !== item.id))}
                    >
                      <Trash2 size={13} />
                      {t('delete')}
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {pickingFor && (
        <PhotoPickerModal
          initialQuery={pickingFor === '__new__' ? destination : items.find((i) => i.id === pickingFor)?.title || destination}
          onClose={() => setPickingFor(null)}
          onSelect={(url) => {
            if (pickingFor === '__new__') {
              setDraft((prev) => ({ ...prev, imageUrl: url }));
            } else {
              onChange(items.map((i) => (i.id === pickingFor ? { ...i, imageUrl: url } : i)));
            }
          }}
        />
      )}
    </div>
  );
}
