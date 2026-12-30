import { useState } from 'react';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import type { HighlightItem } from '../types/trip';
import { uid } from '../types/trip';
import { useI18n } from '../i18n/useI18n';
import { PhotoPickerModal } from './PhotoPickerModal';

interface HighlightsViewProps {
  items: HighlightItem[];
  destination: string;
  editMode: boolean;
  onChange: (items: HighlightItem[]) => void;
  onLightbox: (src: string, caption: string) => void;
}

export function HighlightsView({ items, destination, editMode, onChange, onLightbox }: HighlightsViewProps) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', dayLabel: '', tag: '', duration: '', description: '', imageUrl: '' });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    onChange([...items, { id: uid('hl'), ...draft, title: draft.title.trim() }]);
    setDraft({ title: '', dayLabel: '', tag: '', duration: '', description: '', imageUrl: '' });
    setAdding(false);
  };

  return (
    <div className="stack-md animate-in">
      <div className="flex-between flex-wrap">
        <div>
          <h2 className="section-title">{t('highlightsTitle')}</h2>
          <p className="text-sm text-muted">{t('highlightsSub')}</p>
        </div>
        {editMode && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
            <Plus size={15} />
            {t('addHighlight')}
          </button>
        )}
      </div>

      {editMode && adding && (
        <form className="card card-pad stack-sm" onSubmit={handleAdd}>
          <div className="form-grid form-grid-2">
            <input className="input" placeholder="Titre / Title *" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
            <input className="input" placeholder="Jour / Day (ex: Mar. 22)" value={draft.dayLabel} onChange={(e) => setDraft({ ...draft, dayLabel: e.target.value })} />
            <input className="input" placeholder="Tag (ex: Cascade, Vue)" value={draft.tag} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} />
            <input className="input" placeholder="Durée / Duration" value={draft.duration} onChange={(e) => setDraft({ ...draft, duration: e.target.value })} />
          </div>
          <textarea className="textarea" placeholder="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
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

      <div className="cards-grid-3">
        {items.map((item) => (
          <article key={item.id} className="media-card">
            <div className="media-card-img">
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  loading="lazy"
                  onClick={() => onLightbox(item.imageUrl, item.title)}
                />
              ) : (
                <div style={{ width: '100%', height: '100%', background: 'var(--bg-subtle)' }} />
              )}
              {editMode && (
                <button
                  type="button"
                  className="hero-glass-btn day-photo-edit"
                  onClick={() => setPickingFor(item.id)}
                  title={t('changePhoto')}
                >
                  <ImagePlus size={14} />
                </button>
              )}
            </div>
            <div className="media-card-body">
              <div className="flex-between">
                <span className="badge badge-primary">{item.tag}</span>
                <span className="text-xs text-muted">{[item.dayLabel, item.duration].filter(Boolean).join(' · ')}</span>
              </div>
              <h3 className="text-base">{item.title}</h3>
              <p className="text-sm text-secondary" style={{ flex: 1 }}>{item.description}</p>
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
        ))}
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
