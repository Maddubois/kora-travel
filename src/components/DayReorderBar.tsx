import { useRef, useState } from 'react';
import { GripVertical, X } from 'lucide-react';
import type { TripDay } from '../types/trip';
import { useI18n } from '../i18n/useI18n';

interface DayReorderBarProps {
  days: TripDay[];
  onSwapDays: (dayIdA: string, dayIdB: string) => void;
  onClose: () => void;
}

export function DayReorderBar({ days, onSwapDays, onClose }: DayReorderBarProps) {
  const { lang } = useI18n();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number } | null>(null);
  const draggingRef = useRef<string | null>(null);
  const overRef = useRef<string | null>(null);

  const draggingDay = days.find((d) => d.id === draggingId);

  const handlePointerDown = (e: React.PointerEvent, dayId: string) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    draggingRef.current = dayId;
    overRef.current = null;
    setDraggingId(dayId);
    setOverId(null);
    setGhostPos({ x: e.clientX, y: e.clientY });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    setGhostPos({ x: e.clientX, y: e.clientY });
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    const hit = els.find((el) => el.getAttribute('data-reorder-day-id'));
    const targetId = hit?.getAttribute('data-reorder-day-id') ?? null;
    if (targetId && targetId !== draggingRef.current) {
      overRef.current = targetId;
      setOverId(targetId);
    } else {
      overRef.current = null;
      setOverId(null);
    }
  };

  const handlePointerUp = () => {
    const src = draggingRef.current;
    const dst = overRef.current;
    draggingRef.current = null;
    overRef.current = null;
    setDraggingId(null);
    setOverId(null);
    setGhostPos(null);
    if (src && dst && src !== dst) {
      onSwapDays(src, dst);
    }
  };

  return (
    <div className="card card-pad stack-sm no-print" style={{ borderColor: 'var(--primary)' }}>
      <div className="flex-between" style={{ gap: 8 }}>
        <div>
          <strong className="text-sm">
            {lang === 'fr' ? 'Intervertir les jours (glisser-déposer)' : 'Swap days (drag & drop)'}
          </strong>
          <p className="text-xs text-muted">
            {lang === 'fr'
              ? 'Maintiens la poignée ☰ d’un jour et dépose-le sur un autre pour échanger leurs programmes (les dates restent dans l’ordre).'
              : 'Hold a day’s ☰ handle and drop it onto another day to swap their programs (calendar dates stay in order).'}
          </p>
        </div>
        <button type="button" className="btn-icon btn-icon-sm" onClick={onClose} aria-label="Fermer">
          <X size={16} />
        </button>
      </div>

      <div className="stack-xs">
        {days.map((d) => {
          const isDragging = draggingId === d.id;
          const isOver = overId === d.id;
          return (
            <div
              key={d.id}
              data-reorder-day-id={d.id}
              className="flex-between"
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-md)',
                background: isOver ? 'var(--primary-soft)' : 'var(--bg)',
                border: isOver ? '2px dashed var(--primary)' : '1px solid var(--border)',
                opacity: isDragging ? 0.45 : 1,
                transition: 'border-color 120ms ease, background 120ms ease',
                gap: 10,
              }}
            >
              <div className="flex-row" style={{ minWidth: 0, gap: 10 }}>
                <button
                  type="button"
                  className="btn-icon btn-icon-sm"
                  style={{ touchAction: 'none', cursor: 'grab', flexShrink: 0 }}
                  aria-label={lang === 'fr' ? `Déplacer ${d.shortLabel}` : `Drag ${d.shortLabel}`}
                  onPointerDown={(e) => handlePointerDown(e, d.id)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                >
                  <GripVertical size={16} />
                </button>
                <div style={{ minWidth: 0 }}>
                  <div className="text-sm font-bold truncate">
                    {d.shortLabel} · {d.title}
                  </div>
                  <div className="text-xs text-muted truncate">
                    {d.baseName} · {d.slots.length}{' '}
                    {lang === 'fr' ? (d.slots.length > 1 ? 'activités' : 'activité') : (d.slots.length > 1 ? 'activities' : 'activity')}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {draggingDay && ghostPos && (
        <div
          style={{
            position: 'fixed',
            left: ghostPos.x,
            top: ghostPos.y,
            transform: 'translate(-50%, -120%)',
            pointerEvents: 'none',
            zIndex: 120,
            padding: '8px 14px',
            borderRadius: 'var(--radius-pill)',
            background: 'var(--primary)',
            color: '#fff',
            fontSize: '0.8rem',
            fontWeight: 600,
            boxShadow: 'var(--shadow-lg)',
            whiteSpace: 'nowrap',
            maxWidth: '82vw',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          ☰ {draggingDay.shortLabel} · {draggingDay.title}
        </div>
      )}
    </div>
  );
}
