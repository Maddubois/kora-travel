import { useState } from 'react';
import { ArrowLeftRight, Clock, Globe, Loader2, MapPin, Sparkles, X } from 'lucide-react';
import type { ActivitySlot, AISettings, Trip, TripDay } from '../types/trip';
import { isAIConfigured, suggestSlotReplacements } from '../services/aiPlanner';
import { mapsSearchUrl } from '../services/geocoding';
import { safeHttpUrl } from '../utils/urlSafety';
import { useI18n } from '../i18n/useI18n';

interface SlotActionModalProps {
  trip: Trip;
  day: TripDay;
  slot: ActivitySlot;
  initialMode: 'move' | 'replace';
  aiSettings: AISettings;
  onMoveSlot: (targetDayId: string, newPeriod: string) => void;
  onReplaceSlot: (replacement: ActivitySlot) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function SlotActionModal({
  trip,
  day,
  slot,
  initialMode,
  aiSettings,
  onMoveSlot,
  onReplaceSlot,
  onClose,
  onToast,
}: SlotActionModalProps) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<'move' | 'replace'>(initialMode);
  const [targetDayId, setTargetDayId] = useState<string>(
    trip.days.find((d) => d.id !== day.id)?.id ?? day.id,
  );
  const [newPeriod, setNewPeriod] = useState<string>(
    slot.period || (lang === 'fr' ? 'Après-midi' : 'Afternoon'),
  );

  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<ActivitySlot[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  const aiReady = isAIConfigured(aiSettings);

  const quickReasons =
    lang === 'fr'
      ? [
          '🌧️ Mauvais temps / pluie — activité abritée ou plan B proche',
          '🌿 Plus tranquille / repos — balade très courte ou café panoramique',
          '🏛️ Culture / patrimoine — village, musée ou monument proche',
          '🍽️ Gourmand / local — marché, dégustation ou artisanat',
        ]
      : [
          '🌧️ Bad weather / rain — sheltered or indoor alternative nearby',
          '🌿 More relaxed — short gentle walk or scenic café',
          '🏛️ Culture / heritage — village, museum, or landmark nearby',
          '🍽️ Food & local craft — market or tasting nearby',
        ];

  const handleSuggest = async (customReason?: string) => {
    const r = (customReason ?? reason).trim();
    if (!r) return;
    if (!aiReady) {
      onToast(t('aiNeedKey'));
      return;
    }
    setReason(r);
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await suggestSlotReplacements(trip, day, slot, r, aiSettings, lang);
      setOptions(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-dialog-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flex-row flex-wrap" style={{ gap: 10 }}>
            <h3 className="text-base">{slot.title}</h3>
            <div className="wizard-mode-switch" role="tablist">
              <button
                type="button"
                className={`wizard-mode-btn flex-row ${tab === 'move' ? 'active' : ''}`}
                onClick={() => setTab('move')}
              >
                <ArrowLeftRight size={13} />
                {lang === 'fr' ? 'Déplacer' : 'Move'}
              </button>
              <button
                type="button"
                className={`wizard-mode-btn flex-row ${tab === 'replace' ? 'active' : ''}`}
                onClick={() => setTab('replace')}
              >
                <Sparkles size={13} />
                {lang === 'fr' ? 'Remplacer (IA)' : 'AI Replace'}
              </button>
            </div>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          {tab === 'move' ? (
            <div className="stack-md">
              <p className="text-sm text-secondary">
                {lang === 'fr'
                  ? 'Déplacez cette demi-journée vers un autre jour ou un autre moment (ex. météo défavorable) pour garder votre planning toujours à jour.'
                  : 'Move this half-day activity to another day or time slot (e.g. weather shift) to keep your itinerary organized.'}
              </p>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label className="field-label">
                    {lang === 'fr' ? 'Jour de destination' : 'Target day'}
                  </label>
                  <select
                    className="select"
                    value={targetDayId}
                    onChange={(e) => setTargetDayId(e.target.value)}
                  >
                    {trip.days.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shortLabel} · {d.title} ({d.baseName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">
                    {lang === 'fr' ? 'Moment de la journée' : 'Time of day'}
                  </label>
                  <select
                    className="select"
                    value={newPeriod}
                    onChange={(e) => setNewPeriod(e.target.value)}
                  >
                    <option value={lang === 'fr' ? 'Matin' : 'Morning'}>
                      {lang === 'fr' ? 'Matin' : 'Morning'}
                    </option>
                    <option value={lang === 'fr' ? 'Après-midi' : 'Afternoon'}>
                      {lang === 'fr' ? 'Après-midi' : 'Afternoon'}
                    </option>
                    <option value={lang === 'fr' ? 'Fin de journée' : 'Late afternoon'}>
                      {lang === 'fr' ? 'Fin de journée' : 'Late afternoon'}
                    </option>
                  </select>
                </div>
              </div>

              <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    onMoveSlot(targetDayId, newPeriod);
                    onClose();
                  }}
                >
                  <ArrowLeftRight size={15} />
                  {lang === 'fr' ? 'Déplacer ici' : 'Move here'}
                </button>
              </div>
            </div>
          ) : (
            <div className="stack-md">
              {day.backups.length > 0 && (
                <div className="stack-xs">
                  <div className="text-xs font-bold text-muted" style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {lang === 'fr'
                      ? 'Plans B déjà prévus (instantané · hors ligne)'
                      : 'Ready-made Plan B backups (instant · offline)'}
                  </div>
                  {day.backups.map((bk) => (
                    <div key={bk.id} className="slot-item" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="text-sm font-semibold">{bk.title}</div>
                        {bk.description && <div className="text-xs text-secondary">{bk.description}</div>}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ flexShrink: 0 }}
                        onClick={() => {
                          onReplaceSlot({
                            id: slot.id,
                            period: slot.period,
                            title: bk.title,
                            description: bk.description,
                            mapsQuery: bk.mapsQuery || `${bk.title} ${trip.destination}`,
                          });
                          onClose();
                        }}
                      >
                        {lang === 'fr' ? 'Utiliser' : 'Use'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-sm text-secondary">
                {lang === 'fr'
                  ? `Ou demande à Kora IA 3 nouvelles alternatives dans le secteur de ${day.baseName} :`
                  : `Or ask Kora AI for 3 fresh alternatives around ${day.baseName}:`}
              </p>

              <div className="flex-row flex-wrap">
                {quickReasons.map((qr) => (
                  <button
                    key={qr}
                    type="button"
                    className="chip"
                    disabled={loading}
                    onClick={() => void handleSuggest(qr)}
                  >
                    {qr}
                  </button>
                ))}
              </div>

              <form
                className="flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSuggest();
                }}
              >
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    lang === 'fr'
                      ? 'Ou précisez : ex. « Pluie forte, on veut un beau musée ou un spa »…'
                      : 'Or specify: e.g. “Heavy rain, looking for a cozy museum or hot spring”…'
                  }
                />
                <button type="submit" className="btn btn-primary" disabled={loading || !reason.trim()}>
                  {loading ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                  {lang === 'fr' ? 'Proposer' : 'Suggest'}
                </button>
              </form>

              {errorMsg && (
                <div className="callout callout-warning">
                  <span className="text-xs">{errorMsg}</span>
                </div>
              )}

              {loading && (
                <div className="flex-row" style={{ justifyContent: 'center', padding: '24px 0' }}>
                  <Loader2 size={20} className="spin text-primary" />
                  <span className="text-sm text-muted">
                    {lang === 'fr' ? 'Recherche de 3 alternatives locales…' : 'Finding 3 local alternatives…'}
                  </span>
                </div>
              )}

              {!loading && options.length > 0 && (
                <div className="stack-sm">
                  {options.map((opt) => (
                    <div key={opt.id} className="slot-item">
                      <div className="slot-header">
                        <span className="slot-period">{opt.period}</span>
                        <div className="flex-row">
                          {opt.duration && (
                            <span className="badge badge-neutral">
                              <Clock size={11} />
                              {opt.duration}
                            </span>
                          )}
                          {opt.bookingBadge && <span className="badge badge-warning">{opt.bookingBadge}</span>}
                        </div>
                      </div>
                      <h4 className="text-base">{opt.title}</h4>
                      <p className="text-sm text-secondary">{opt.description}</p>
                      <div className="flex-between flex-wrap" style={{ paddingTop: 4 }}>
                        <div className="flex-row">
                          {opt.mapsQuery && (
                            <a href={mapsSearchUrl(opt.mapsQuery)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                              <MapPin size={12} /> GPS
                            </a>
                          )}
                          {safeHttpUrl(opt.website) && (
                            <a href={safeHttpUrl(opt.website)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                              <Globe size={12} /> {t('webBtn')}
                            </a>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            onReplaceSlot(opt);
                            onClose();
                          }}
                        >
                          {lang === 'fr' ? 'Choisir cette option' : 'Use this option'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
