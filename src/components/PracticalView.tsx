import { useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AISettings, ChecklistCategory, Trip } from '../types/trip';
import { uid } from '../types/trip';
import { enhanceTripWithAI, isAIConfigured } from '../services/aiPlanner';
import { exportTripIcs } from '../services/calendar';
import { useI18n } from '../i18n/useI18n';
import { safeHttpUrl, safeTelHref } from '../utils/urlSafety';
import { BudgetTracker } from './BudgetTracker';

interface PracticalViewProps {
  trip: Trip;
  editMode: boolean;
  aiSettings: AISettings;
  refreshingWeather: boolean;
  onRefreshWeather: () => void;
  onUpdateTrip: (updated: Trip) => void;
  onOpenSettings: () => void;
  onToast: (msg: string) => void;
}

export function PracticalView({
  trip,
  editMode,
  aiSettings,
  refreshingWeather,
  onRefreshWeather,
  onUpdateTrip,
  onOpenSettings,
  onToast,
}: PracticalViewProps) {
  const { t, lang } = useI18n();
  const [catFilter, setCatFilter] = useState<'all' | ChecklistCategory>('all');
  const [addingCheck, setAddingCheck] = useState(false);
  const [checkDraft, setCheckDraft] = useState({ label: '', category: 'booking' as ChecklistCategory, url: '', phone: '' });
  const [addingTip, setAddingTip] = useState(false);
  const [tipDraft, setTipDraft] = useState({ title: '', content: '' });
  const [addingLink, setAddingLink] = useState(false);
  const [linkDraft, setLinkDraft] = useState({ label: '', url: '' });
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const doneCount = trip.checklist.filter((c) => c.done).length;
  const totalCount = trip.checklist.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const filteredChecklist = trip.checklist.filter((c) => catFilter === 'all' || c.category === catFilter);

  const aiReady = isAIConfigured(aiSettings);

  const handleAiAdapt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || !aiReady) return;
    setAiBusy(true);
    try {
      const updated = await enhanceTripWithAI(trip, aiPrompt.trim(), aiSettings, lang);
      onUpdateTrip(updated);
      setAiPrompt('');
      onToast(lang === 'fr' ? 'Voyage adapté avec l’IA !' : 'Trip adapted with AI!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI error');
    } finally {
      setAiBusy(false);
    }
  };

  const catLabel = (c: ChecklistCategory) =>
    c === 'booking'
      ? t('catBooking')
      : c === 'transport'
        ? t('catTransport')
        : c === 'packing'
          ? t('catPacking')
          : t('catOther');

  return (
    <div className="stack-lg animate-in">
      {/* Quick Expense Tracker */}
      <BudgetTracker trip={trip} onUpdateTrip={onUpdateTrip} onToast={onToast} />

      {/* Weather Comparison Across Bases */}
      <div className="card card-pad stack-sm">
        <div className="flex-between flex-wrap">
          <div>
            <h2 className="section-title">{t('weatherCompareTitle')}</h2>
            <p className="text-xs text-muted">{t('weatherCompareSub')}</p>
          </div>
          <div className="flex-row flex-wrap">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRefreshWeather} disabled={refreshingWeather}>
              <RefreshCw size={14} className={refreshingWeather ? 'spin' : undefined} />
              {t('refreshWeather')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm no-print"
              onClick={() => {
                exportTripIcs(trip, lang);
                onToast(lang === 'fr' ? 'Calendrier .ics téléchargé !' : '.ics calendar downloaded!');
              }}
            >
              <CalendarPlus size={14} />
              {lang === 'fr' ? 'Calendrier (.ics)' : 'Calendar (.ics)'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm no-print" onClick={() => window.print()}>
              <Printer size={14} />
              {t('print')}
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Jour</th>
                {trip.bases.map((b) => (
                  <th key={b.id}>{b.name}</th>
                ))}
                <th>Programme</th>
              </tr>
            </thead>
            <tbody>
              {trip.days.map((d) => (
                <tr key={d.id}>
                  <td className="font-semibold" style={{ whiteSpace: 'nowrap' }}>{d.shortLabel}</td>
                  {trip.bases.map((b) => {
                    const bw = d.weather?.byBase?.[b.id];
                    const w = bw ?? (d.baseId === b.id ? d.weather : undefined);
                    return (
                      <td key={b.id} style={{ whiteSpace: 'nowrap' }}>
                        {w ? `${w.icon} ${w.tempMax}°/${w.tempMin}° · ${w.precipProb}%` : '—'}
                      </td>
                    );
                  })}
                  <td className="text-secondary">{d.title}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bookings & Packing Checklist */}
      <div className="card card-pad stack-md">
        <div className="flex-between flex-wrap">
          <div>
            <h3 className="text-lg">{t('checklistTitle')}</h3>
            <p className="text-xs text-muted">{t('checklistSub')}</p>
          </div>
          <div className="flex-row">
            <span className="badge badge-primary">
              <CheckCircle2 size={13} />
              {doneCount}/{totalCount} ({pct}%)
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddingCheck((v) => !v)}>
              <Plus size={14} />
              {t('addChecklist')}
            </button>
          </div>
        </div>

        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>

        <div className="flex-row flex-wrap">
          {(['all', 'booking', 'transport', 'packing', 'other'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`chip ${catFilter === cat ? 'active' : ''}`}
              onClick={() => setCatFilter(cat)}
            >
              {cat === 'all' ? t('all') : catLabel(cat)}
            </button>
          ))}
        </div>

        {addingCheck && (
          <form
            className="slot-item stack-xs"
            onSubmit={(e) => {
              e.preventDefault();
              if (!checkDraft.label.trim()) return;
              onUpdateTrip({
                ...trip,
                checklist: [
                  ...trip.checklist,
                  {
                    id: uid('ck'),
                    label: checkDraft.label.trim(),
                    category: checkDraft.category,
                    done: false,
                    url: checkDraft.url.trim() || undefined,
                    phone: checkDraft.phone.trim() || undefined,
                  },
                ],
                updatedAt: new Date().toISOString(),
              });
              setCheckDraft({ label: '', category: 'booking', url: '', phone: '' });
              setAddingCheck(false);
            }}
          >
            <div className="form-grid form-grid-2">
              <input className="input" placeholder="Tâche / réservation *" value={checkDraft.label} onChange={(e) => setCheckDraft({ ...checkDraft, label: e.target.value })} required />
              <select className="select" value={checkDraft.category} onChange={(e) => setCheckDraft({ ...checkDraft, category: e.target.value as ChecklistCategory })}>
                <option value="booking">{t('catBooking')}</option>
                <option value="transport">{t('catTransport')}</option>
                <option value="packing">{t('catPacking')}</option>
                <option value="other">{t('catOther')}</option>
              </select>
              <input className="input" type="url" placeholder="Lien officiel (optionnel)" value={checkDraft.url} onChange={(e) => setCheckDraft({ ...checkDraft, url: e.target.value })} />
              <input className="input" placeholder="Téléphone (optionnel)" value={checkDraft.phone} onChange={(e) => setCheckDraft({ ...checkDraft, phone: e.target.value })} />
            </div>
            <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingCheck(false)}>{t('cancel')}</button>
              <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
            </div>
          </form>
        )}

        <div className="stack-xs">
          {filteredChecklist.map((item) => (
            <div key={item.id} className={`check-item ${item.done ? 'done' : ''}`}>
              <input
                type="checkbox"
                checked={item.done}
                onChange={() =>
                  onUpdateTrip({
                    ...trip,
                    checklist: trip.checklist.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c)),
                    updatedAt: new Date().toISOString(),
                  })
                }
              />
              <div className="check-label stack-xs">
                <span>{item.label}</span>
                <div className="flex-row flex-wrap">
                  <span className="badge badge-neutral">{catLabel(item.category)}</span>
                  {item.dueLabel && <span className="text-xs text-muted">{item.dueLabel}</span>}
                  {safeHttpUrl(item.url) && (
                    <a href={safeHttpUrl(item.url)} target="_blank" rel="noopener noreferrer" className="text-xs text-primary font-semibold">
                      Lien ↗
                    </a>
                  )}
                  {safeTelHref(item.phone) && (
                    <a href={safeTelHref(item.phone)} className="text-xs text-primary font-semibold">
                      {item.phone}
                    </a>
                  )}
                </div>
              </div>
              {editMode && (
                <button
                  type="button"
                  className="btn-icon btn-icon-sm"
                  style={{ color: 'var(--danger)' }}
                  onClick={() =>
                    onUpdateTrip({
                      ...trip,
                      checklist: trip.checklist.filter((c) => c.id !== item.id),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Quick Links & Tips */}
      <div className="cards-grid-2">
        <div className="card card-pad stack-sm">
          <div className="flex-between">
            <h3 className="text-lg">{t('quickLinksTitle')}</h3>
            {editMode && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddingLink((v) => !v)}>
                <Plus size={14} />
              </button>
            )}
          </div>
          {editMode && addingLink && (
            <form
              className="stack-xs"
              onSubmit={(e) => {
                e.preventDefault();
                const validUrl = safeHttpUrl(linkDraft.url);
                if (!linkDraft.label.trim() || !validUrl) return;
                onUpdateTrip({
                  ...trip,
                  quickLinks: [...trip.quickLinks, { id: uid('ql'), label: linkDraft.label.trim(), url: validUrl }],
                  updatedAt: new Date().toISOString(),
                });
                setLinkDraft({ label: '', url: '' });
                setAddingLink(false);
              }}
            >
              <input className="input" placeholder="Nom du raccourci" value={linkDraft.label} onChange={(e) => setLinkDraft({ ...linkDraft, label: e.target.value })} required />
              <input className="input" type="url" placeholder="https://..." value={linkDraft.url} onChange={(e) => setLinkDraft({ ...linkDraft, url: e.target.value })} required />
              <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-end' }}>{t('save')}</button>
            </form>
          )}
          <div className="stack-xs">
            {trip.quickLinks.map((ql) => {
              const safeUrl = safeHttpUrl(ql.url);
              if (!safeUrl) return null;
              return (
              <div key={ql.id} className="flex-between">
                <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="flex-row text-sm font-semibold text-primary">
                  <ExternalLink size={14} />
                  {ql.label}
                </a>
                {editMode && (
                  <button
                    type="button"
                    className="btn-icon btn-icon-sm"
                    style={{ color: 'var(--danger)' }}
                    onClick={() =>
                      onUpdateTrip({
                        ...trip,
                        quickLinks: trip.quickLinks.filter((x) => x.id !== ql.id),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
              );
            })}
          </div>
        </div>

        <div className="card card-pad stack-sm">
          <div className="flex-between">
            <h3 className="text-lg">{t('tipsTitle')}</h3>
            {editMode && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddingTip((v) => !v)}>
                <Plus size={14} />
              </button>
            )}
          </div>
          {editMode && addingTip && (
            <form
              className="stack-xs"
              onSubmit={(e) => {
                e.preventDefault();
                if (!tipDraft.title.trim()) return;
                onUpdateTrip({
                  ...trip,
                  practicalTips: [...trip.practicalTips, { id: uid('tip'), ...tipDraft }],
                  updatedAt: new Date().toISOString(),
                });
                setTipDraft({ title: '', content: '' });
                setAddingTip(false);
              }}
            >
              <input className="input" placeholder="Titre" value={tipDraft.title} onChange={(e) => setTipDraft({ ...tipDraft, title: e.target.value })} required />
              <textarea className="textarea" placeholder="Détail" value={tipDraft.content} onChange={(e) => setTipDraft({ ...tipDraft, content: e.target.value })} />
              <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-end' }}>{t('save')}</button>
            </form>
          )}
          <div className="stack-sm">
            {trip.practicalTips.map((tp) => (
              <div key={tp.id} className="flex-between" style={{ alignItems: 'flex-start' }}>
                <div>
                  <div className="text-sm font-semibold">{tp.title}</div>
                  <p className="text-xs text-secondary">{tp.content}</p>
                </div>
                {editMode && (
                  <button
                    type="button"
                    className="btn-icon btn-icon-sm"
                    style={{ color: 'var(--danger)' }}
                    onClick={() =>
                      onUpdateTrip({
                        ...trip,
                        practicalTips: trip.practicalTips.filter((x) => x.id !== tp.id),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* AI Adaptation Assistant */}
      <div className="card card-pad stack-sm no-print">
        <div className="flex-between flex-wrap">
          <div className="flex-row">
            <Sparkles size={18} className="text-primary" />
            <div>
              <h3 className="text-base">{t('aiAssistTitle')}</h3>
              <p className="text-xs text-muted">{t('aiAssistSub')}</p>
            </div>
          </div>
          {!aiReady && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSettings}>
              {t('configureAI')}
            </button>
          )}
        </div>
        {aiReady ? (
          <form className="flex-row flex-wrap" onSubmit={handleAiAdapt}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder={t('aiAssistPlaceholder')}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={aiBusy || !aiPrompt.trim()}>
              {aiBusy ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
              {t('aiAssistBtn')}
            </button>
          </form>
        ) : (
          <p className="text-xs text-muted">{t('aiNeedKey')}</p>
        )}
      </div>
    </div>
  );
}
