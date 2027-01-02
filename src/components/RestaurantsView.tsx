import { useMemo, useState } from 'react';
import { MapPin, Phone, Plus, Trash2 } from 'lucide-react';
import type { Restaurant } from '../types/trip';
import { uid } from '../types/trip';
import { mapsSearchUrl } from '../services/geocoding';
import { safeTelHref } from '../utils/urlSafety';
import { useI18n } from '../i18n/useI18n';

interface RestaurantsViewProps {
  items: Restaurant[];
  destination: string;
  editMode: boolean;
  onChange: (items: Restaurant[]) => void;
}

export function RestaurantsView({ items, destination, editMode, onChange }: RestaurantsViewProps) {
  const { t } = useI18n();
  const [mealFilter, setMealFilter] = useState<'all' | 'midi' | 'soir'>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    name: '',
    area: '',
    meal: 'both' as Restaurant['meal'],
    rating: '',
    price: '€€',
    specialty: '',
    note: '',
    closedDays: '',
    phone: '',
    mapsQuery: '',
  });

  const areas = useMemo(() => Array.from(new Set(items.map((r) => r.area).filter(Boolean))), [items]);

  const filtered = useMemo(
    () =>
      items.filter((r) => {
        if (mealFilter !== 'all' && r.meal !== 'both' && r.meal !== mealFilter) return false;
        if (areaFilter !== 'all' && r.area !== areaFilter) return false;
        return true;
      }),
    [items, mealFilter, areaFilter],
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    onChange([
      {
        id: uid('res'),
        ...draft,
        name: draft.name.trim(),
        area: draft.area.trim() || destination,
        mapsQuery: draft.mapsQuery.trim() || `${draft.name} ${draft.area || destination}`,
      },
      ...items,
    ]);
    setDraft({
      name: '',
      area: '',
      meal: 'both',
      rating: '',
      price: '€€',
      specialty: '',
      note: '',
      closedDays: '',
      phone: '',
      mapsQuery: '',
    });
    setAdding(false);
  };

  return (
    <div className="stack-md animate-in">
      <div className="flex-between flex-wrap">
        <div>
          <h2 className="section-title">{t('restosTitle')}</h2>
          <p className="text-sm text-muted">{t('restosSub')}</p>
        </div>
        {editMode && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
            <Plus size={15} />
            {t('addResto')}
          </button>
        )}
      </div>

      <div className="flex-row flex-wrap">
        {(['all', 'midi', 'soir'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={`chip ${mealFilter === m ? 'active' : ''}`}
            onClick={() => setMealFilter(m)}
          >
            {m === 'all' ? t('allMeals') : m === 'midi' ? t('lunch') : t('dinner')}
          </button>
        ))}
        {areas.length > 1 && (
          <select
            className="select"
            style={{ width: 'auto', minWidth: 150, padding: '6px 12px', fontSize: '0.82rem' }}
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
          >
            <option value="all">{t('allAreas')}</option>
            {areas.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        )}
      </div>

      {editMode && adding && (
        <form className="card card-pad stack-sm" onSubmit={handleAdd}>
          <div className="form-grid form-grid-2">
            <input className="input" placeholder="Nom *" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required />
            <input className="input" placeholder="Zone / Village" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })} />
            <select className="select" value={draft.meal} onChange={(e) => setDraft({ ...draft, meal: e.target.value as Restaurant['meal'] })}>
              <option value="both">{t('lunch')} &amp; {t('dinner')}</option>
              <option value="midi">{t('lunch')}</option>
              <option value="soir">{t('dinner')}</option>
            </select>
            <input className="input" placeholder="Prix (€, €€, €€€)" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
            <input className="input" placeholder="Note (ex: 4,7★)" value={draft.rating} onChange={(e) => setDraft({ ...draft, rating: e.target.value })} />
            <input className="input" placeholder="Téléphone (optionnel)" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
          </div>
          <input className="input" placeholder="Spécialités" value={draft.specialty} onChange={(e) => setDraft({ ...draft, specialty: e.target.value })} />
          <textarea className="textarea" placeholder="Avis / Conseil" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>{t('cancel')}</button>
            <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
          </div>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="card card-pad text-sm text-muted">{t('noRestos')}</div>
      ) : (
        <div className="cards-grid-2">
          {filtered.map((r) => (
            <article key={r.id} className="card card-pad stack-sm">
              <div className="flex-between flex-wrap">
                <div className="stack-xs">
                  <h3 className="text-base">{r.name}</h3>
                  <span className="text-xs text-muted">{r.area}</span>
                </div>
                <div className="flex-row">
                  {r.price && <span className="badge badge-neutral">{r.price}</span>}
                  {r.rating && <span className="badge badge-primary">{r.rating}</span>}
                </div>
              </div>
              <div className="text-sm font-semibold text-primary">{r.specialty}</div>
              <p className="text-sm text-secondary">{r.note}</p>
              {r.closedDays && (
                <div className="text-xs text-accent font-medium">
                  {t('closedLabel')} {r.closedDays}
                </div>
              )}
              <div className="flex-row flex-wrap" style={{ marginTop: 'auto', paddingTop: 6 }}>
                <a
                  href={mapsSearchUrl(r.mapsQuery || `${r.name} ${r.area}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <MapPin size={13} />
                  {t('mapsBtn')}
                </a>
                {safeTelHref(r.phone) && (
                  <a href={safeTelHref(r.phone)} className="btn btn-secondary btn-sm">
                    <Phone size={13} />
                    {t('callBtn')}
                  </a>
                )}
                {editMode && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: 'auto' }}
                    onClick={() => onChange(items.filter((i) => i.id !== r.id))}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
