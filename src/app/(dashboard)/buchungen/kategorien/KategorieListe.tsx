'use client';

// Kategorienliste mit Bearbeiten, Löschen und Ausblenden.
//
// - Eigene Kategorien: bearbeiten und löschen. Löschen geht nur, solange
//   keine Buchung daran hängt – sonst bleibt nur das Ausblenden.
// - System-Kategorien gelten für alle Kanzleien und werden teils vom
//   Code vorausgesetzt (AfA, Anlagenkauf …): nur ausblenden.
// Ausgeblendete Kategorien fehlen in den Auswahllisten, bestehende
// Buchungen behalten sie.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Eye, EyeOff, Pencil, ShieldCheck, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { Category, VatRate } from '@/lib/supabase/database.types';

const VAT_RATES: VatRate[] = [0, 10, 13, 20];
const knopf = 'inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line-2 text-ink-2 transition-colors disabled:opacity-40';

export default function KategorieListe({
  title,
  icon,
  accentClass,
  categories,
  ausgeblendet,
  clientId,
}: {
  title: string;
  icon: React.ReactNode;
  accentClass: string;
  categories: Category[];
  /** IDs der für diesen Mandanten ausgeblendeten Kategorien */
  ausgeblendet: string[];
  clientId: string | null;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [editId, setEditId]   = useState<string | null>(null);
  const [name, setName]       = useState('');
  const [vatRate, setVatRate] = useState<VatRate>(20);
  const [kontoNr, setKontoNr] = useState('');
  const [busyId, setBusyId]   = useState<string | null>(null);
  const [fehler, setFehler]   = useState('');

  function bearbeiten(c: Category) {
    setFehler('');
    setEditId(c.id);
    setName(c.name);
    setVatRate(c.vat_rate);
    setKontoNr(c.konto_nr ?? '');
  }

  async function speichern(c: Category) {
    if (!name.trim()) { setFehler('Bitte einen Namen eingeben.'); return; }
    setBusyId(c.id);
    setFehler('');
    const { data, error } = await supabase
      .from('categories')
      .update({ name: name.trim(), vat_rate: vatRate, konto_nr: kontoNr.trim() || null })
      .eq('id', c.id)
      .eq('is_system', false)
      .select('id');
    setBusyId(null);
    if (error) { setFehler(`Speichern fehlgeschlagen: ${error.message}`); return; }
    // Ohne Schreibrecht meldet die Datenbank keinen Fehler, ändert aber nichts.
    if (!data || data.length === 0) { setFehler('Keine Berechtigung, diese Kategorie zu ändern.'); return; }
    setEditId(null);
    router.refresh();
  }

  async function loeschen(c: Category) {
    if (!confirm(`Kategorie „${c.name}“ wirklich löschen?`)) return;
    setBusyId(c.id);
    setFehler('');
    const { data, error } = await supabase
      .from('categories')
      .delete()
      .eq('id', c.id)
      .eq('is_system', false)
      .select('id');
    setBusyId(null);
    if (error) {
      // 23503: es hängen Buchungen, Daueraufträge oder Eingangsrechnungen daran
      setFehler(error.code === '23503'
        ? `„${c.name}“ wird bereits verwendet und kann nicht gelöscht werden. Blende die Kategorie stattdessen aus.`
        : `Löschen fehlgeschlagen: ${error.message}`);
      return;
    }
    if (!data || data.length === 0) { setFehler('Keine Berechtigung, diese Kategorie zu löschen.'); return; }
    router.refresh();
  }

  async function umschalten(c: Category, istAusgeblendet: boolean) {
    if (!clientId) return;
    setBusyId(c.id);
    setFehler('');
    const { error } = istAusgeblendet
      ? await supabase.from('hidden_categories').delete().eq('client_id', clientId).eq('category_id', c.id)
      : await supabase.from('hidden_categories').insert({ client_id: clientId, category_id: c.id });
    setBusyId(null);
    if (error) { setFehler(`Ändern fehlgeschlagen: ${error.message}`); return; }
    router.refresh();
  }

  const feld = 'border border-line-2 rounded-lg px-2 py-1.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30';

  return (
    <div className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-line flex items-center gap-2 bg-row">
        {icon}
        <h2 className={`font-semibold text-sm ${accentClass}`}>{title}</h2>
        <span className="ml-auto text-xs text-ink-3">{categories.length}</span>
      </div>

      {fehler && <p className="text-red-600 text-sm bg-red-50 px-4 py-2 border-b border-line">{fehler}</p>}

      {categories.length === 0 ? (
        <div className="text-center py-8 text-ink-3 text-sm">Keine Kategorien</div>
      ) : (
        <ul className="divide-y divide-line">
          {categories.map(c => {
            const versteckt = ausgeblendet.includes(c.id);
            const busy = busyId === c.id;

            if (editId === c.id) {
              return (
                <li key={c.id} className="px-4 py-3 space-y-2 bg-row/60">
                  <label htmlFor={`kat-name-${c.id}`} className="sr-only">Name</label>
                  <input
                    id={`kat-name-${c.id}`} type="text" value={name} autoFocus
                    onChange={e => setName(e.target.value)}
                    className={`${feld} w-full`}
                  />
                  <div className="flex items-center gap-2">
                    <label htmlFor={`kat-konto-${c.id}`} className="sr-only">Konto-Nr.</label>
                    <input
                      id={`kat-konto-${c.id}`} type="text" value={kontoNr} placeholder="Konto-Nr."
                      onChange={e => setKontoNr(e.target.value)}
                      className={`${feld} w-28`}
                    />
                    <label htmlFor={`kat-ust-${c.id}`} className="sr-only">USt %</label>
                    <select
                      id={`kat-ust-${c.id}`} value={vatRate}
                      onChange={e => setVatRate(Number(e.target.value) as VatRate)}
                      className={feld}
                    >
                      {VAT_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                    </select>
                    <span className="flex-1" />
                    <button
                      type="button" onClick={() => void speichern(c)} disabled={busy}
                      title="Speichern" aria-label={`${c.name} speichern`}
                      className={`${knopf} hover:text-income hover:border-income/30 hover:bg-income/5`}
                    >
                      <Check size={15} strokeWidth={2} />
                    </button>
                    <button
                      type="button" onClick={() => { setEditId(null); setFehler(''); }} disabled={busy}
                      title="Abbrechen" aria-label="Bearbeiten abbrechen"
                      className={`${knopf} hover:text-navy hover:bg-row`}
                    >
                      <X size={15} strokeWidth={2} />
                    </button>
                  </div>
                  <p className="text-xs text-ink-3">
                    Bestehende Buchungen behalten ihren Steuersatz. Die Konto-Nr. gilt im BMD-Export auch für bereits erfasste Buchungen.
                  </p>
                </li>
              );
            }

            return (
              <li key={c.id} className="px-4 py-2 flex items-center gap-2 text-sm">
                <span className={`flex-1 min-w-0 flex items-center gap-2 ${versteckt ? 'text-ink-3 line-through' : 'text-ink'}`}>
                  <span className="truncate">{c.name}</span>
                  {c.is_system && (
                    <span title="System-Kategorie – kann nur ausgeblendet werden" className="shrink-0">
                      <ShieldCheck size={13} strokeWidth={2} className="text-ink-3" />
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3 text-xs text-ink-3 shrink-0">
                  {c.konto_nr && <span>{c.konto_nr}</span>}
                  <span className="font-medium">{c.vat_rate}%</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {!c.is_system && (
                    <>
                      <button
                        type="button" onClick={() => bearbeiten(c)} disabled={busy}
                        title="Bearbeiten" aria-label={`${c.name} bearbeiten`}
                        className={`${knopf} hover:text-navy hover:bg-row`}
                      >
                        <Pencil size={15} strokeWidth={2} />
                      </button>
                      <button
                        type="button" onClick={() => void loeschen(c)} disabled={busy}
                        title="Löschen" aria-label={`${c.name} löschen`}
                        className={`${knopf} hover:text-expense hover:border-expense/30 hover:bg-expense/5`}
                      >
                        <X size={15} strokeWidth={2} />
                      </button>
                    </>
                  )}
                  {clientId && (
                    <button
                      type="button" onClick={() => void umschalten(c, versteckt)} disabled={busy}
                      title={versteckt ? 'Einblenden' : 'Ausblenden'}
                      aria-label={`${c.name} ${versteckt ? 'einblenden' : 'ausblenden'}`}
                      className={`${knopf} hover:text-navy hover:bg-row`}
                    >
                      {versteckt ? <EyeOff size={15} strokeWidth={2} /> : <Eye size={15} strokeWidth={2} />}
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
