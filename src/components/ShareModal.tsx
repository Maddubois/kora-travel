import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Copy, Download, Share2, ShieldCheck, X } from 'lucide-react';
import type { Trip } from '../types/trip';
import { encodeTripToUrl, exportTripJson, shareTripNative } from '../services/share';
import { exportTripIcs } from '../services/calendar';
import { useI18n } from '../i18n/useI18n';

interface ShareModalProps {
  trip: Trip;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ShareModal({ trip, onClose, onToast }: ShareModalProps) {
  const { t, lang } = useI18n();
  const [includePrivate, setIncludePrivate] = useState(false);

  const shareUrl = useMemo(() => encodeTripToUrl(trip, includePrivate), [trip, includePrivate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      onToast(t('linkCopied'));
    } catch {
      onToast(shareUrl.slice(0, 48) + '…');
    }
  };

  const handleNative = async () => {
    const method = await shareTripNative(trip, shareUrl, lang);
    if (method === 'clipboard') onToast(t('linkCopied'));
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{t('shareTitle')}</h3>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          <p className="text-sm text-secondary">{t('shareDesc')}</p>

          <div className="callout callout-primary">
            <ShieldCheck size={18} className="text-primary" style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="stack-xs">
              <span className="text-sm font-medium">{t('privateSafeNote')}</span>
              <label className="flex-row text-xs font-semibold" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includePrivate}
                  onChange={(e) => setIncludePrivate(e.target.checked)}
                  style={{ accentColor: 'var(--primary)' }}
                />
                {t('includePrivateToggle')}
              </label>
            </div>
          </div>

          <div className="field">
            <textarea
              className="textarea"
              readOnly
              value={shareUrl}
              rows={3}
              onClick={(e) => (e.target as HTMLTextAreaElement).select()}
            />
            <span className="field-hint">{t('urlSizeHint', { n: shareUrl.length })}</span>
          </div>

          <div className="flex-row flex-wrap">
            <button type="button" id="share-copy-btn" className="btn btn-primary" onClick={handleCopy}>
              <Copy size={15} />
              {t('copyLink')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleNative}>
              <Share2 size={15} />
              {t('nativeShare')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                exportTripIcs(trip, lang);
                onToast(lang === 'fr' ? 'Calendrier .ics téléchargé !' : '.ics calendar downloaded!');
              }}
            >
              <CalendarPlus size={15} />
              {lang === 'fr' ? 'Calendrier (.ics)' : 'Calendar (.ics)'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => exportTripJson(trip)}
            >
              <Download size={15} />
              {t('exportJson')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
