import { useEffect, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { searchWikimediaPhotos, type PhotoResult } from '../services/media';
import { useI18n } from '../i18n/useI18n';

interface PhotoPickerModalProps {
  initialQuery: string;
  onSelect: (url: string, caption: string) => void;
  onClose: () => void;
}

export function PhotoPickerModal({ initialQuery, onSelect, onClose }: PhotoPickerModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [manualUrl, setManualUrl] = useState('');
  const [results, setResults] = useState<PhotoResult[]>([]);
  const [loading, setLoading] = useState(false);

  const runSearch = async (q: string) => {
    if (!q.trim()) return;
    setLoading(true);
    const items = await searchWikimediaPhotos(q, 9);
    setResults(items);
    setLoading(false);
  };

  useEffect(() => {
    void runSearch(initialQuery);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [initialQuery, onClose]);

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-dialog-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{t('photoPickerTitle')}</h3>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          <form
            className="flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
          >
            <input
              type="text"
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('photoPickerSearch')}
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
              {t('search')}
            </button>
          </form>

          {loading ? (
            <div className="flex-row" style={{ justifyContent: 'center', padding: '32px 0' }}>
              <Loader2 size={22} className="spin text-primary" />
              <span className="text-muted text-sm">{t('loading')}</span>
            </div>
          ) : results.length === 0 ? (
            <p className="text-sm text-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
              {t('noPhotosFound')}
            </p>
          ) : (
            <div className="photo-grid">
              {results.map((photo) => (
                <button
                  key={photo.thumbUrl}
                  type="button"
                  className="photo-pick-btn"
                  onClick={() => {
                    onSelect(photo.thumbUrl, photo.caption);
                    onClose();
                  }}
                >
                  <img src={photo.thumbUrl} alt={photo.title} loading="lazy" />
                  <div className="photo-pick-caption">{photo.title}</div>
                </button>
              ))}
            </div>
          )}

          <div className="field" style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <label className="field-label">{t('photoUrlLabel')}</label>
            <div className="flex-row">
              <input
                type="url"
                className="input"
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
                placeholder="https://..."
              />
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!manualUrl.trim()}
                onClick={() => {
                  onSelect(manualUrl.trim(), initialQuery);
                  onClose();
                }}
              >
                {t('photoApplyUrl')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
