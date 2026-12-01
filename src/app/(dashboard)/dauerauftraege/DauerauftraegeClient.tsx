'use client';

import { X, Pause, Play, Repeat, Pencil, AlertTriangle } from 'lucide-react';

import { useState } from 'react';
import { useServerState } from '@/lib/useServerState';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import EmptyState from '@/components/EmptyState';

type RecurringTransaction = {
  id: string;
  name: string;
  type: 'income' | 'expense';
  amount_net: number;
  vat_rate: number;
  interval: 'monthly' | 'quarterly' | 'semi-annual' | 'annual';
  day_of_month: number;
  next_run_date: string;
  is_active: boolean;
  category_id: string;
  mode: 'booking' | 'invoice';
  end_date: string | null;
  categories: { name: string } | null;
  customers: { name: string } | null;
  suppliers: { name: string } | null;
};

const INTERVAL_LABELS: Record<string, string> = {
  monthly:     'Monatlich',
  quarterly:   'Vierteljährlich',
  'semi-annual': 'Halbjährlich',
  annual:      'Jährlich',
};

function eur(val: number) {
  return new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' }).format(val);
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('de-AT');
}

export default function DauerauftraegeClient({
  recurring,
  fehler,
}: {
  recurring: RecurringTransaction[];
  /** Fehlermeldung des letzten Versuchs je Dauerauftrag (nur noch fällige Termine) */
  fehler: Record<string, string>;
}) {
  const supabase = createClient();
  const [items, setItems] = useServerState<RecurringTransaction[]>(recurring);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function toggleActive(item: RecurringTransaction) {
    setLoadingId(item.id);
    setError('');
    const { error: err } = await supabase
      .from('recurring_transactions')
      .update({ is_active: !item.is_active })
      .eq('id', item.id);
    if (err) {
      setError('Fehler beim Aktualisieren: ' + err.message);
    } else {
      setItems(prev => prev.map(r => r.id === item.id ? { ...r, is_active: !r.is_active } : r));
    }
    setLoadingId(null);
  }

  async function deleteItem(item: RecurringTransaction) {
    if (!confirm(`Dauerauftrag "${item.name}" wirklich löschen?`)) return;
    setLoadingId(item.id);
    setError('');
    const { error: err } = await supabase
      .from('recurring_transactions')
      .delete()
      .eq('id', item.id);
    if (err) {
      setError('Fehler beim Löschen: ' + err.message);
    } else {
      setItems(prev => prev.filter(r => r.id !== item.id));
    }
    setLoadingId(null);
  }

  const active   = items.filter(r => r.is_active);
  const inactive = items.filter(r => !r.is_active);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Link
          href="/dauerauftraege/neu"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-navy hover:bg-[#152d54] transition-colors"
        >
          <span>＋</span>
          <span>Neuer Dauerauftrag</span>
        </Link>
      </div>

      {error && (
        <p className="text-red-600 text-sm bg-red-50 px-4 py-2.5 rounded-xl border border-red-200">{error}</p>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={Repeat}
          text="Keine Daueraufträge"
          hinweis="Wiederkehrende Buchungen und Rechnungen werden automatisch täglich verarbeitet."
          href="/dauerauftraege/neu"
          cta="Ersten Dauerauftrag anlegen"
        />
      ) : (
        <>
          {active.length > 0 && (
            <RecurringSection
              title="Aktive Daueraufträge"
              items={active}
              fehler={fehler}
              loadingId={loadingId}
              onToggle={toggleActive}
              onDelete={deleteItem}
            />
          )}
          {inactive.length > 0 && (
            <RecurringSection
              title="Inaktive Daueraufträge"
              items={inactive}
              fehler={fehler}
              loadingId={loadingId}
              onToggle={toggleActive}
              onDelete={deleteItem}
              muted
            />
          )}
        </>
      )}

      <div className="text-xs text-ink-3 text-center pt-2">
        Daueraufträge werden täglich um 06:00 Uhr UTC verarbeitet: Ausgaben und Direktbuchungen werden gebucht,
        Rechnungen erstellt und am Dashboard zum Versenden vorgelegt.
      </div>
    </div>
  );
}

function RecurringSection({
  title, items, fehler, loadingId, onToggle, onDelete, muted = false,
}: {
  title: string;
  items: RecurringTransaction[];
  fehler: Record<string, string>;
  loadingId: string | null;
  onToggle: (item: RecurringTransaction) => void;
  onDelete: (item: RecurringTransaction) => void;
  muted?: boolean;
}) {
  return (
    <div className="card overflow-hidden">
      <div className={`px-5 py-3 border-b border-line ${muted ? 'bg-row' : 'bg-white'}`}>
        <h2 className={`text-sm font-semibold ${muted ? 'text-ink-3' : 'text-ink'}`}>{title}</h2>
      </div>
      <div className="divide-y divide-line">
        {items.map(item => (
          <RecurringRow
            key={item.id}
            item={item}
            fehler={fehler[item.id]}
            loading={loadingId === item.id}
            onToggle={onToggle}
            onDelete={onDelete}
            muted={muted}
          />
        ))}
      </div>
    </div>
  );
}

function RecurringRow({
  item, fehler, loading, onToggle, onDelete, muted,
}: {
  item: RecurringTransaction;
  fehler?: string;
  loading: boolean;
  onToggle: (item: RecurringTransaction) => void;
  onDelete: (item: RecurringTransaction) => void;
  muted: boolean;
}) {
  const gross = item.amount_net * (1 + item.vat_rate / 100);
  const isIncome = item.type === 'income';
  const partner = item.customers?.name ?? item.suppliers?.name ?? null;

  return (
    <div className={`px-5 py-4 flex items-start gap-4 ${muted ? 'opacity-60' : ''}`}>
      {/* Typ-Badge */}
      <div className={`mt-0.5 shrink-0 w-2 h-2 rounded-full mt-2 ${isIncome ? 'bg-income' : 'bg-expense'}`} />

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-ink text-sm">{item.name}</span>
          <span className={`text-[11px] px-2 py-0.5 rounded-sm font-mono uppercase tracking-[0.03em] font-semibold ${
            isIncome ? 'bg-teal-50 text-teal-700' : 'bg-red-50 text-red-700'
          }`}>
            {isIncome ? '↑ Einnahme' : '↓ Ausgabe'}
          </span>
          <span className="text-xs px-2 py-0.5 rounded-sm font-mono uppercase tracking-[0.03em] bg-well text-ink-2 font-medium">
            {INTERVAL_LABELS[item.interval] ?? item.interval}
          </span>
          {item.mode === 'invoice' && (
            <span className="text-xs px-2 py-0.5 rounded-sm font-mono uppercase tracking-[0.03em] bg-blue-50 text-blue-700 font-medium">
              Rechnung
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-1 flex-wrap">
          {partner && (
            <>
              <span className="text-xs text-ink-2 font-medium">{partner}</span>
              <span className="text-xs text-ink-3">·</span>
            </>
          )}
          <span className="text-xs text-ink-3">{item.categories?.name ?? '—'}</span>
          <span className="text-xs text-ink-3">·</span>
          <span className="text-xs text-ink-3">Nächste Ausführung: <span className="text-ink-2 font-medium">{formatDate(item.next_run_date)}</span></span>
          {item.end_date && (
            <>
              <span className="text-xs text-ink-3">·</span>
              <span className="text-xs text-ink-3">endet am {formatDate(item.end_date)}</span>
            </>
          )}
        </div>
        {fehler && item.is_active && (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-red-700">
            <AlertTriangle size={13} strokeWidth={2} className="mt-0.5 shrink-0" />
            <span>Letzter Versuch fehlgeschlagen: {fehler}</span>
          </p>
        )}
      </div>

      {/* Betrag */}
      <div className="text-right shrink-0">
        <div className={`text-sm font-bold ${isIncome ? 'text-income' : 'text-expense'}`}>
          {isIncome ? '+' : '−'} {eur(item.amount_net)}
        </div>
        <div className="text-xs text-ink-3">
          Netto · {item.vat_rate} % USt
        </div>
      </div>

      {/* Reine Icon-Knöpfe (mit title/aria-label), einheitlich mit Kunden, Lieferanten und Buchungen */}
      <div className="flex items-center gap-1.5 shrink-0">
        <Link
          href={`/dauerauftraege/${item.id}`}
          title="Bearbeiten"
          aria-label={`${item.name} bearbeiten`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line-2 text-ink-2 hover:text-navy hover:bg-row transition-colors"
        >
          <Pencil size={15} strokeWidth={2} />
        </Link>
        <button
          onClick={() => onToggle(item)}
          disabled={loading}
          title={item.is_active ? 'Pausieren' : 'Aktivieren'}
          aria-label={`${item.name} ${item.is_active ? 'pausieren' : 'aktivieren'}`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line-2 text-ink-2 hover:text-navy hover:bg-row transition-colors disabled:opacity-40"
        >
          {item.is_active
            ? <Pause size={15} strokeWidth={2} />
            : <Play size={15} strokeWidth={2} />}
        </button>
        <button
          onClick={() => onDelete(item)}
          disabled={loading}
          title="Löschen"
          aria-label={`${item.name} löschen`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line-2 text-ink-2 hover:text-expense hover:border-expense/30 hover:bg-expense/5 transition-colors disabled:opacity-40"
        >
          <X size={15} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
