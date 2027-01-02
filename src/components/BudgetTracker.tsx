import { useState } from 'react';
import { Bed, Car, Plus, Receipt, Ticket, Trash2, Utensils, Wallet } from 'lucide-react';
import type { ExpenseCategory, Trip, TripExpense } from '../types/trip';
import { uid } from '../types/trip';
import { useI18n } from '../i18n/useI18n';

interface BudgetTrackerProps {
  trip: Trip;
  onUpdateTrip: (updated: Trip) => void;
  onToast: (msg: string) => void;
}

const CATEGORIES: Array<{
  id: ExpenseCategory;
  fr: string;
  en: string;
  icon: typeof Utensils;
}> = [
  { id: 'food', fr: 'Repas', en: 'Food', icon: Utensils },
  { id: 'lodging', fr: 'Logement', en: 'Stay', icon: Bed },
  { id: 'transport', fr: 'Transport', en: 'Transport', icon: Car },
  { id: 'activity', fr: 'Activité', en: 'Activity', icon: Ticket },
  { id: 'other', fr: 'Autre', en: 'Other', icon: Receipt },
];

function formatEuro(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded} €` : `${rounded.toFixed(2).replace('.', ',')} €`;
}

export function BudgetTracker({ trip, onUpdateTrip, onToast }: BudgetTrackerProps) {
  const { lang } = useI18n();
  const expenses = trip.expenses ?? [];
  const travelers = Math.max(1, trip.travelersCount ?? 1);
  const todayIso = new Date().toLocaleDateString('en-CA');
  const defaultDate =
    todayIso >= trip.startDate && todayIso <= trip.endDate ? todayIso : trip.startDate || todayIso;

  const [amountInput, setAmountInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState(trip.totalBudget ? String(trip.totalBudget) : '');

  const totalSpent = Math.round(expenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
  const totalBudget = trip.totalBudget && trip.totalBudget > 0 ? trip.totalBudget : 0;
  const pct = totalBudget > 0 ? Math.min(100, Math.round((totalSpent / totalBudget) * 100)) : 0;
  const remaining = totalBudget > 0 ? totalBudget - totalSpent : 0;

  const futureDays = trip.days.filter((d) => d.date >= todayIso).length;
  const remainingDays = Math.max(1, futureDays > 0 ? futureDays : trip.days.length || 1);
  const perDayLeft = totalBudget > 0 ? Math.round(remaining / remainingDays) : 0;

  const barColor =
    totalBudget > 0 && totalSpent > totalBudget
      ? 'var(--danger)'
      : pct >= 85
        ? 'var(--warning)'
        : 'var(--primary)';

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(amountInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const catMeta = CATEGORIES.find((c) => c.id === category);
    const label =
      labelInput.trim() || (catMeta ? (lang === 'fr' ? catMeta.fr : catMeta.en) : 'Dépense');
    const nextItem: TripExpense = {
      id: uid('exp'),
      amount: Math.round(parsed * 100) / 100,
      label,
      category,
      date: defaultDate,
    };
    onUpdateTrip({
      ...trip,
      expenses: [nextItem, ...expenses],
      updatedAt: new Date().toISOString(),
    });
    setAmountInput('');
    setLabelInput('');
  };

  const handleDelete = (id: string) => {
    onUpdateTrip({
      ...trip,
      expenses: expenses.filter((e) => e.id !== id),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(budgetDraft.replace(',', '.'));
    const nextBudget = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : undefined;
    onUpdateTrip({
      ...trip,
      totalBudget: nextBudget,
      updatedAt: new Date().toISOString(),
    });
    setEditingBudget(false);
    onToast(lang === 'fr' ? 'Budget mis à jour' : 'Budget updated');
  };

  return (
    <div className="card card-pad stack-md">
      <div className="flex-between flex-wrap" style={{ gap: 8 }}>
        <div className="flex-row">
          <Wallet size={18} className="text-primary" />
          <h3 className="text-lg">
            {lang === 'fr' ? 'Suivi dépenses express' : 'Quick expense tracker'}
          </h3>
        </div>
        {!editingBudget ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setBudgetDraft(totalBudget ? String(totalBudget) : '');
              setEditingBudget(true);
            }}
          >
            {totalBudget
              ? lang === 'fr' ? `Budget : ${totalBudget} € ✎` : `Budget: €${totalBudget} ✎`
              : lang === 'fr' ? '+ Définir un budget' : '+ Set budget'}
          </button>
        ) : (
          <form className="flex-row" style={{ gap: 6 }} onSubmit={handleSaveBudget}>
            <input
              type="number"
              min={0}
              step={50}
              className="input"
              style={{ width: 110, padding: '6px 10px' }}
              placeholder="€"
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary btn-sm">
              OK
            </button>
          </form>
        )}
      </div>

      {/* KPI Strip */}
      <div className="stack-xs">
        <div className="flex-between flex-wrap text-sm">
          <span>
            <strong>{formatEuro(totalSpent)}</strong>{' '}
            <span className="text-muted">
              {totalBudget > 0
                ? `/ ${formatEuro(totalBudget)}`
                : lang === 'fr' ? 'dépensés' : 'spent'}
            </span>
          </span>
          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
            {totalBudget > 0 && (
              <span
                className={`badge ${remaining < 0 ? 'badge-warning' : 'badge-primary'}`}
              >
                {remaining < 0
                  ? lang === 'fr'
                    ? `Dépassé de ${formatEuro(Math.abs(remaining))}`
                    : `Over by ${formatEuro(Math.abs(remaining))}`
                  : lang === 'fr'
                    ? `${perDayLeft} € / jour restant`
                    : `€${perDayLeft} / day left`}
              </span>
            )}
            {travelers > 1 && totalSpent > 0 && (
              <span className="badge badge-neutral">
                {formatEuro(totalSpent / travelers)} / {lang === 'fr' ? 'pers.' : 'pax'}
              </span>
            )}
          </div>
        </div>
        {totalBudget > 0 && (
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%`, background: barColor }} />
          </div>
        )}
      </div>

      {/* 3-Second Quick-Add Form */}
      <form className="stack-xs no-print" onSubmit={handleAdd}>
        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                className={`chip ${category === cat.id ? 'active' : ''}`}
                onClick={() => setCategory(cat.id)}
              >
                <Icon size={12} />
                {lang === 'fr' ? cat.fr : cat.en}
              </button>
            );
          })}
        </div>
        <div className="flex-row" style={{ gap: 8 }}>
          <input
            type="text"
            inputMode="decimal"
            className="input"
            style={{ width: 92, flexShrink: 0 }}
            placeholder="€"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            aria-label={lang === 'fr' ? 'Montant en euros' : 'Amount in euros'}
            required
          />
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder={lang === 'fr' ? 'Café, billet, dîner… (optionnel)' : 'Coffee, ticket, dinner… (optional)'}
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            style={{ height: 40, padding: '0 14px' }}
            aria-label={lang === 'fr' ? 'Ajouter la dépense' : 'Add expense'}
          >
            <Plus size={15} />
          </button>
        </div>
      </form>

      {/* Recent Expenses */}
      {expenses.length > 0 && (
        <div className="stack-xs">
          {expenses.map((exp) => {
            const catMeta = CATEGORIES.find((c) => c.id === exp.category) ?? CATEGORIES[4];
            const Icon = catMeta.icon;
            return (
              <div
                key={exp.id}
                className="flex-between text-sm"
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="flex-row" style={{ minWidth: 0, gap: 8 }}>
                  <Icon size={14} className="text-muted" style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div className="font-medium truncate">{exp.label}</div>
                    <div className="text-xs text-muted">{exp.date}</div>
                  </div>
                </div>
                <div className="flex-row" style={{ gap: 6, flexShrink: 0 }}>
                  <strong>{formatEuro(exp.amount)}</strong>
                  <button
                    type="button"
                    className="btn-icon btn-icon-sm no-print"
                    style={{ color: 'var(--danger)' }}
                    aria-label={lang === 'fr' ? 'Supprimer la dépense' : 'Delete expense'}
                    onClick={() => handleDelete(exp.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
