import { useState } from 'react';
import { Calendar, MapPin, Plus, Trash2 } from 'lucide-react';
import type { CulturalEvent } from '../types/trip';
import { uid } from '../types/trip';
import { useI18n } from '../i18n/useI18n';

interface CultureViewProps {
  items: CulturalEvent[];
  editMode: boolean;
  onChange: (items: CulturalEvent[]) => void;
  onLightbox: (src: string, caption: string) => void;
}

export function CultureView({ items, editMode, onChange, onLightbox }: CultureViewProps) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ title: '', when: '', where: '', tag: '', description: '' });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    onChange([...items, { id: uid('ce'), ...draft, title: draft.title.trim() }]);
    setDraft({ title: '', when: '', where: '', tag: '', description: '' });
    setAdding(false);
  };

  return (
    <div className="stack-md animate-in">
      <div className="flex-between flex-wrap">
        <div>
          <h2 className="section-title">{t('cultureTitle')}</h2>
          <p className="text-sm text-muted">{t('cultureSub')}</p>
        </div>
        {editMode && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
            <Plus size={15} />
            {t('addCulture')}
          </button>
        )}
      </div>

      {editMode && adding && (
        <form className="card card-pad stack-sm" onSubmit={handleAdd}>
          <div className="form-grid form-grid-2">
            <input className="input" placeholder="Titre *" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
            <input className="input" placeholder="Tag (ex: Fête, Marché)" value={draft.tag} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} />
            <input className="input" placeholder="Quand / When" value={draft.when} onChange={(e) => setDraft({ ...draft, when: e.target.value })} />
            <input className="input" placeholder="Où / Where" value={draft.where} onChange={(e) => setDraft({ ...draft, where: e.target.value })} />
          </div>
          <textarea className="textarea" placeholder="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>{t('cancel')}</button>
            <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <div className="card card-pad text-sm text-muted">{t('noCulture')}</div>
      ) : (
        <div className="cards-grid-2">
          {items.map((ev) => (
            <article key={ev.id} className="media-card">
              {ev.imageUrl && (
                <div className="media-card-img">
                  <img src={ev.imageUrl} alt={ev.title} loading="lazy" onClick={() => onLightbox(ev.imageUrl!, ev.title)} />
                </div>
              )}
              <div className="media-card-body">
                <div className="flex-between flex-wrap">
                  {ev.tag ? <span className="badge badge-accent">{ev.tag}</span> : <span />}
                  <span className="flex-row text-xs text-muted">
                    <Calendar size={13} />
                    {ev.when}
                  </span>
                </div>
                <h3 className="text-base">{ev.title}</h3>
                {ev.where && (
                  <div className="flex-row text-xs text-primary font-semibold">
                    <MapPin size={13} />
                    {ev.where}
                  </div>
                )}
                <p className="text-sm text-secondary" style={{ flex: 1 }}>{ev.description}</p>
                {editMode && (
                  <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => onChange(items.filter((i) => i.id !== ev.id))}>
                      <Trash2 size={13} />
                      {t('delete')}
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
