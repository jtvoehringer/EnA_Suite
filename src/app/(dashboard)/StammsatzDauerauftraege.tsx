// Daueraufträge (und daraus entstandene Buchungen) auf den Kunden- und
// Lieferanten-Detailseiten. Server-Komponente – reine Anzeige.
import Link from 'next/link';
import { formatCurrency } from '@/lib/utils';

export type StammsatzDauerauftrag = {
  id: string;
  name: string;
  netto: number;
  ust: number;
  intervall: string;
  naechste: string;
  aktiv: boolean;
  /** true = am Stichtag entsteht eine Rechnung statt einer Buchung */
  rechnung: boolean;
};

export type StammsatzBuchung = {
  id: string;
  datum: string;
  text: string | null;
  brutto: number;
};

const INTERVALL: Record<string, string> = {
  monthly: 'monatlich', quarterly: 'vierteljährlich', 'semi-annual': 'halbjährlich', annual: 'jährlich',
};

function datum(d: string) {
  return new Date(d).toLocaleDateString('de-AT');
}

export default function StammsatzDauerauftraege({
  auftraege,
  buchungen,
  leerText,
}: {
  auftraege: StammsatzDauerauftrag[];
  /** Nur beim Lieferanten: Buchungen, die aus Daueraufträgen entstanden sind */
  buchungen?: StammsatzBuchung[];
  leerText: string;
}) {
  return (
    <div className="card p-6 space-y-4">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="font-semibold text-ink">Daueraufträge</h2>
        <Link href="/dauerauftraege/neu" className="text-xs text-navy hover:underline">＋ Neuer Dauerauftrag</Link>
      </div>

      {auftraege.length === 0 ? (
        <p className="text-sm text-ink-3 py-4 text-center">{leerText}</p>
      ) : (
        <ul className="divide-y divide-line">
          {auftraege.map(a => (
            <li key={a.id} className={`py-2.5 flex items-center gap-3 text-sm ${a.aktiv ? '' : 'opacity-60'}`}>
              <div className="flex-1 min-w-0">
                <Link href={`/dauerauftraege/${a.id}`} className="font-medium text-ink hover:text-navy hover:underline">
                  {a.name}
                </Link>
                <p className="text-xs text-ink-3">
                  {INTERVALL[a.intervall] ?? a.intervall}
                  {a.rechnung ? ' · Rechnung' : ' · Buchung'}
                  {a.aktiv ? ` · nächste Ausführung ${datum(a.naechste)}` : ' · inaktiv'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="font-medium text-ink num">{formatCurrency(a.netto)}</div>
                <div className="text-xs text-ink-3">netto · {a.ust} % USt</div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {buchungen && buchungen.length > 0 && (
        <div>
          <h3 className="label-mono mb-1">Letzte Buchungen</h3>
          <ul className="divide-y divide-line">
            {buchungen.map(b => (
              <li key={b.id} className="py-2 flex items-center gap-3 text-sm">
                <span className="text-ink-2 w-24 shrink-0 num">{datum(b.datum)}</span>
                <Link href={`/buchungen/${b.id}/bearbeiten`} className="flex-1 min-w-0 truncate text-ink hover:text-navy hover:underline">
                  {b.text ?? '—'}
                </Link>
                <span className="font-medium text-ink num shrink-0">{formatCurrency(b.brutto)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
