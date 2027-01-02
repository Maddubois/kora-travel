import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import { safeImageUrl } from '../utils/urlSafety';

interface LightboxProps {
  src: string;
  caption?: string;
  onClose: () => void;
}

export function Lightbox({ src, caption, onClose }: LightboxProps) {
  const { t } = useI18n();
  const safeSrc = safeImageUrl(src);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!safeSrc) return null;

  return (
    <div className="lightbox-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="flex-between" style={{ width: '100%', maxWidth: 960 }} onClick={(e) => e.stopPropagation()}>
        <span className="text-sm" style={{ color: 'rgba(255,255,255,0.85)' }}>
          {caption || ''}
        </span>
        <button type="button" className="hero-glass-btn" onClick={onClose}>
          <X size={15} />
          {t('close')}
        </button>
      </div>
      <img src={safeSrc} alt={caption || ''} referrerPolicy="no-referrer" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
