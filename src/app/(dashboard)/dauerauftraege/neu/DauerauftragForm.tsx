'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { alsDatum } from '@/lib/fehler';
import { dauerauftragText, DAUERAUFTRAG_PLATZHALTER } from '@/lib/dauerauftrag';

type Category = { id: string; name: string; type: string; vat_rate: number };
type Partner  = { id: string; name: string };
type Interval = 'monthly' | 'quarterly' | 'semi-annual' | 'annual';

export type DauerauftragBestand = {
  id: string;
  name: string;
  type: 'income' | 'expense';
  category_id: string;
  amount_net: number;
  vat_rate: number;
  interval: Interval;
  next_run_date: string;
  mode: 'booking' | 'invoice';
  customer_id: string | null;
  supplier_id: string | null;
  item_text: string | null;
  end_date: string | null;
};

const INTERVAL_OPTIONS: { value: Interval; label: string }[] = [
  { value: 'monthly',     label: 'Monatlich' },
  { value: 'quarterly',   label: 'Vierteljährlich' },
  { value: 'semi-annual', label: 'Halbjährlich' },
  { value: 'annual',      label: 'Jährlich' },
];

const inputCls = 'w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30';

export default function DauerauftragForm({
  clientId,
  bookingMode,
  categories,
  customers,
  suppliers,
  existing,
}: {
  clientId: string;
  bookingMode: string;
  categories: Category[];
  customers: Partner[];
  suppliers: Partner[];
  existing?: DauerauftragBestand;
}) {
  const router = useRouter();
  const supabase = createClient();
  const isBrutto = bookingMode === 'brutto';

  // Standardmäßig nächster Monatserster
  const firstOfNextMonth = (() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    return alsDatum(d);
  })();

  // Vorbelegung mit der ersten Ausgaben-Kategorie samt ihrem Steuersatz
  const ersteAusgabe = categories.find(c => c.type === 'expense');

  const [type, setType]             = useState<'income' | 'expense'>(existing?.type ?? 'expense');
  const [name, setName]             = useState(existing?.name ?? '');
  const [categoryId, setCategoryId] = useState(existing?.category_id ?? ersteAusgabe?.id ?? '');
  const [vatRate, setVatRate]       = useState(existing?.vat_rate ?? ersteAusgabe?.vat_rate ?? 20);
  const [amount, setAmount]         = useState(() => {
    if (!existing) return '';
    const wert = isBrutto ? existing.amount_net * (1 + existing.vat_rate / 100) : existing.amount_net;
    return wert.toFixed(2);
  });
  const [interval, setInterval]     = useState<Interval>(existing?.interval ?? 'monthly');
  const [nextRunDate, setNextRunDate] = useState(existing?.next_run_date ?? firstOfNextMonth);
  const [endDate, setEndDate]       = useState(existing?.end_date ?? '');
  const [mode, setMode]             = useState<'booking' | 'invoice'>(existing?.mode ?? 'booking');
  const [customerId, setCustomerId] = useState(existing?.customer_id ?? '');
  const [supplierId, setSupplierId] = useState(existing?.supplier_id ?? '');
  const [itemText, setItemText]     = useState(existing?.item_text ?? '');
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState('');

  const filteredCategories = categories.filter(c => c.type === type);
  const alsRechnung = type === 'income' && mode === 'invoice';

  // Kategorie bestimmt den Steuersatz; beim Wechsel der Buchungsart
  // springt die Auswahl auf die erste passende Kategorie.
  function kategorieWaehlen(id: string) {
    setCategoryId(id);
    const cat = categories.find(c => c.id === id);
    if (cat) setVatRate(cat.vat_rate);
  }

  function typWechseln(t: 'income' | 'expense') {
    if (t === type) return;
    setType(t);
    const first = categories.find(c => c.type === t);
    if (first) kategorieWaehlen(first.id);
    // Einnahmen laufen üblicherweise über eine Rechnung (Buchung erst
    // bei Zahlung), Ausgaben werden am Stichtag direkt gebucht.
    setMode(t === 'income' && customers.length > 0 ? 'invoice' : 'booking');
  }

  const inputNum = parseFloat(amount.replace(',', '.')) || 0;
  const netNum   = isBrutto ? inputNum / (1 + vatRate / 100) : inputNum;
  const grossNum = isBrutto ? inputNum : inputNum * (1 + vatRate / 100);
  const vatAmt   = grossNum - netNum;

  const vorschau = dauerauftragText(itemText.trim() || name.trim() || '…', nextRunDate);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Bitte einen Namen eingeben.'); return; }
    if (inputNum <= 0) { setError('Bitte einen gültigen Betrag eingeben.'); return; }
    if (!nextRunDate) { setError('Bitte ein Datum für die nächste Ausführung wählen.'); return; }
    if (alsRechnung && !customerId) { setError('Bitte den Kunden wählen, an den die Rechnung geht.'); return; }
    if (endDate && endDate < nextRunDate) { setError('Das Enddatum liegt vor der nächsten Ausführung.'); return; }

    const dayOfMonth = new Date(nextRunDate).getDate();
    if (dayOfMonth > 28) {
      setError('Bitte einen Tag zwischen 1 und 28 wählen, damit alle Monate abgedeckt sind.');
      return;
    }

    setLoading(true);
    setError('');

    const payload = {
      client_id:     clientId,
      category_id:   categoryId,
      name:          name.trim(),
      type,
      amount_net:    Math.round(netNum * 100) / 100,
      vat_rate:      vatRate as 0 | 10 | 13 | 20,
      interval,
      day_of_month:  dayOfMonth,
      next_run_date: nextRunDate,
      end_date:      endDate || null,
      mode:          (alsRechnung ? 'invoice' : 'booking') as 'invoice' | 'booking',
      // Kunde nur bei Einnahmen, Lieferant nur bei Ausgaben – die
      // Datenbank lehnt die jeweils andere Kombination ab.
      customer_id:   type === 'income'  ? (customerId || null) : null,
      supplier_id:   type === 'expense' ? (supplierId || null) : null,
      item_text:     alsRechnung ? (itemText.trim() || null) : null,
    };

    const { error: dbError } = existing
      ? await supabase.from('recurring_transactions').update(payload).eq('id', existing.id)
      : await supabase.from('recurring_transactions').insert({ ...payload, is_active: true });

    if (dbError) {
      setError('Fehler: ' + dbError.message);
      setLoading(false);
    } else {
      router.push('/dauerauftraege');
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card p-6 space-y-5">

      {/* Modus-Hinweis */}
      <div className={`text-xs px-3 py-2 rounded-lg font-medium ${isBrutto ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
        {isBrutto ? 'Brutto-Modus' : 'Netto-Modus'}
        <span className="ml-2 font-normal opacity-70">· in Einstellungen änderbar</span>
      </div>

      {/* Name */}
      <div>
        <label htmlFor="dauerauftragForm-0" className="block text-sm font-medium text-ink mb-1">
          Bezeichnung <span className="text-red-400">*</span>
        </label>
        <input id="dauerauftragForm-0"
          type="text"
          required
          placeholder="z.B. Büromiete, Supportvertrag Gemeinde …"
          value={name}
          onChange={e => setName(e.target.value)}
          className={inputCls}
        />
      </div>

      {/* Typ */}
      <div>
        <span id="gruppe-buchungsart" className="block text-sm font-medium text-ink mb-2">Art</span>
        <div role="group" aria-labelledby="gruppe-buchungsart" className="flex gap-3">
          <button
            type="button"
            onClick={() => typWechseln('income')}
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold border-2 transition-colors ${
              type === 'income'
                ? 'bg-income text-white border-income'
                : 'bg-white text-ink-2 border-line-2 hover:border-income'
            }`}
          >
            ↑ Einnahme
          </button>
          <button
            type="button"
            onClick={() => typWechseln('expense')}
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold border-2 transition-colors ${
              type === 'expense'
                ? 'bg-expense text-white border-expense'
                : 'bg-white text-ink-2 border-line-2 hover:border-expense'
            }`}
          >
            ↓ Ausgabe
          </button>
        </div>
      </div>

      {/* Einnahme: Rechnung oder Direktbuchung */}
      {type === 'income' && (
        <div className="space-y-4 rounded-lg border border-line-2 p-4">
          <div>
            <span id="gruppe-weg" className="block text-sm font-medium text-ink mb-2">Was passiert am Stichtag?</span>
            <div role="group" aria-labelledby="gruppe-weg" className="grid grid-cols-2 gap-2">
              {([
                { value: 'invoice', label: 'Rechnung erstellen' },
                { value: 'booking', label: 'Direkt buchen' },
              ] as const).map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMode(opt.value)}
                  className={`py-2.5 rounded-lg text-sm font-medium border-2 transition-colors ${
                    mode === opt.value
                      ? 'bg-navy text-white border-navy'
                      : 'bg-white text-ink-2 border-line-2 hover:border-navy/40'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-ink-3 mt-2">
              {alsRechnung
                ? 'Am Stichtag entsteht eine Rechnung mit Nummer und steht als offener Posten bereit. Am Dashboard wirst du zum Versenden aufgefordert; als Einnahme gebucht wird erst bei Zahlungseingang.'
                : 'Am Stichtag wird die Einnahme sofort gebucht – ohne Rechnung. Nur sinnvoll, wenn das Geld an diesem Tag verlässlich eingeht.'}
            </p>
          </div>

          <div>
            <label htmlFor="dauerauftragForm-kunde" className="block text-sm font-medium text-ink mb-1">
              Kunde {alsRechnung && <span className="text-red-400">*</span>}
            </label>
            <select id="dauerauftragForm-kunde"
              value={customerId}
              onChange={e => setCustomerId(e.target.value)}
              className={inputCls}
            >
              <option value="">{alsRechnung ? '— Kunden auswählen —' : '— kein Kunde —'}</option>
              {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {customers.length === 0 && (
              <p className="text-xs text-ink-3 mt-1">
                Noch kein Kunde angelegt. <Link href="/kunden/neu" className="text-navy underline">Kunden anlegen</Link>
              </p>
            )}
          </div>

          {alsRechnung && (
            <div>
              <label htmlFor="dauerauftragForm-text" className="block text-sm font-medium text-ink mb-1">
                Positionstext der Rechnung
              </label>
              <input id="dauerauftragForm-text"
                type="text"
                placeholder="z.B. Supportvertrag {MONAT} {JAHR}"
                value={itemText}
                onChange={e => setItemText(e.target.value)}
                className={inputCls}
              />
              <p className="text-xs text-ink-3 mt-1">
                Platzhalter:{' '}
                {DAUERAUFTRAG_PLATZHALTER.map((p, i) => (
                  <span key={p.token} title={p.bedeutung}>
                    {i > 0 && ', '}
                    <code className="font-mono">{p.token}</code>
                  </span>
                ))}
                . Leer = Bezeichnung.
              </p>
              <p className="text-xs text-ink-2 mt-1">
                Nächste Rechnung: <span className="font-medium">{vorschau}</span>
              </p>
            </div>
          )}
        </div>
      )}

      {/* Ausgabe: Lieferant */}
      {type === 'expense' && (
        <div>
          <label htmlFor="dauerauftragForm-lieferant" className="block text-sm font-medium text-ink mb-1">
            Lieferant <span className="text-ink-3 font-normal">(optional)</span>
          </label>
          <select id="dauerauftragForm-lieferant"
            value={supplierId}
            onChange={e => setSupplierId(e.target.value)}
            className={inputCls}
          >
            <option value="">— kein Lieferant —</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {suppliers.length === 0 && (
            <p className="text-xs text-ink-3 mt-1">
              Noch kein Lieferant angelegt. <Link href="/lieferanten/neu" className="text-navy underline">Lieferanten anlegen</Link>
            </p>
          )}
        </div>
      )}

      {/* Kategorie */}
      <div>
        <label htmlFor="dauerauftragForm-1" className="block text-sm font-medium text-ink mb-1">Kategorie</label>
        <select id="dauerauftragForm-1"
          required
          value={categoryId}
          onChange={e => kategorieWaehlen(e.target.value)}
          className={inputCls}
        >
          {filteredCategories.map(c => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      {/* Betrag */}
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor="dauerauftragForm-2" className="block text-sm font-medium text-ink mb-1">
            {isBrutto ? 'Brutto (€)' : 'Netto (€)'}
          </label>
          <input id="dauerauftragForm-2"
            type="number"
            required
            min="0.01"
            step="0.01"
            placeholder="0,00"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="dauerauftragForm-3" className="block text-sm font-medium text-ink mb-1">USt %</label>
          <select id="dauerauftragForm-3"
            value={vatRate}
            onChange={e => setVatRate(Number(e.target.value))}
            className={inputCls}
          >
            {[0, 10, 13, 20].map(r => <option key={r} value={r}>{r} %</option>)}
          </select>
        </div>
        <div>
          <p className="block text-sm font-medium text-ink mb-1">
            {isBrutto ? 'Netto (€)' : 'Brutto (€)'}
          </p>
          <div className="w-full border border-line-2 bg-row rounded-lg px-4 py-2.5 text-sm text-ink font-medium">
            {inputNum > 0 ? (isBrutto ? netNum.toFixed(2) : grossNum.toFixed(2)) : '—'}
          </div>
        </div>
      </div>

      {vatAmt > 0 && (
        <p className="text-xs text-ink-2">
          USt-Betrag: <span className="font-medium">€ {vatAmt.toFixed(2)}</span>
        </p>
      )}

      {/* Intervall */}
      <div>
        <span id="gruppe-intervall" className="block text-sm font-medium text-ink mb-2">Wiederholungsintervall</span>
        <div role="group" aria-labelledby="gruppe-intervall" className="grid grid-cols-2 gap-2">
          {INTERVAL_OPTIONS.map(opt => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setInterval(opt.value)}
              className={`py-2.5 rounded-lg text-sm font-medium border-2 transition-colors ${
                interval === opt.value
                  ? 'bg-navy text-white border-navy'
                  : 'bg-white text-ink-2 border-line-2 hover:border-navy/40'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ausführung und Ende */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="dauerauftragForm-4" className="block text-sm font-medium text-ink mb-1">
            {existing ? 'Nächste Ausführung' : 'Erste Ausführung'}
          </label>
          <input id="dauerauftragForm-4"
            type="date"
            required
            value={nextRunDate}
            onChange={e => setNextRunDate(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="dauerauftragForm-5" className="block text-sm font-medium text-ink mb-1">
            Endet am <span className="text-ink-3 font-normal">(optional)</span>
          </label>
          <input id="dauerauftragForm-5"
            type="date"
            value={endDate}
            onChange={e => setEndDate(e.target.value)}
            className={inputCls}
          />
        </div>
        <p className="col-span-2 text-xs text-ink-3 -mt-1">
          Der Tag des Monats ({nextRunDate ? new Date(nextRunDate).getDate() : '—'}) wird als Stichtag verwendet. Bitte Tag 1–28 wählen.
          Nach dem Enddatum wird der Dauerauftrag automatisch inaktiv.
        </p>
      </div>

      {error && <p className="text-red-600 text-sm bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={() => router.push('/dauerauftraege')}
          className="flex-1 py-2.5 rounded-lg text-sm font-medium border border-line-2 text-ink-2 hover:bg-row transition-colors"
        >
          Abbrechen
        </button>
        <button
          type="submit"
          disabled={loading}
          className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-white bg-navy hover:bg-[#152d54] transition-colors disabled:opacity-50"
        >
          {loading ? 'Speichern…' : existing ? 'Änderungen speichern' : 'Dauerauftrag anlegen'}
        </button>
      </div>
    </form>
  );
}
