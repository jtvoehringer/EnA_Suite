'use client';

// Aktivitätenliste am Kunden- oder Lieferanten-Stammsatz. Die Einträge
// kommen fertig vom Server (src/lib/stammsatz-aktivitaeten.ts); hier
// werden nur Notizen angelegt und gelöscht.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Ban, CheckCircle2, FileText, Paperclip, Receipt, Send, StickyNote, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { heute } from '@/lib/fehler';
import type { Aktivitaet, AktivitaetArt } from '@/lib/stammsatz-aktivitaeten';

const ICONS: Record<AktivitaetArt, React.ReactNode> = {
  rechnung: <FileText size={15} strokeWidth={2} />,
  versand:  <Send size={15} strokeWidth={2} />,
  zahlung:  <CheckCircle2 size={15} strokeWidth={2} />,
  storno:   <Ban size={15} strokeWidth={2} />,
  datei:    <Paperclip size={15} strokeWidth={2} />,
  notiz:    <StickyNote size={15} strokeWidth={2} />,
  buchung:  <Receipt size={15} strokeWidth={2} />,
};

const FARBE: Record<AktivitaetArt, string> = {
  rechnung: 'bg-well text-ink-2',
  versand:  'bg-blue-50 text-blue-700',
  zahlung:  'bg-green-100 text-green-700',
  storno:   'bg-red-50 text-red-500',
  datei:    'bg-well text-ink-2',
  notiz:    'bg-amber-50 text-amber-700',
  buchung:  'bg-well text-ink-2',
};

export default function StammsatzAktivitaeten({
  clientId,
  partner,
  aktivitaeten,
}: {
  clientId: string;
  partner: { art: 'kunde' | 'lieferant'; id: string };
  aktivitaeten: Aktivitaet[];
}) {
  const router = useRouter();
  const supabase = createClient();
  const [text, setText]       = useState('');
  const [datum, setDatum]     = useState(heute());
  const [laedt, setLaedt]     = useState(false);
  const [fehler, setFehler]   = useState('');
  const [alle, setAlle]       = useState(false);

  async function notizSpeichern(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setLaedt(true);
    setFehler('');
    const { error } = await supabase.from('partner_notes').insert({
      client_id:   clientId,
      customer_id: partner.art === 'kunde'     ? partner.id : null,
      supplier_id: partner.art === 'lieferant' ? partner.id : null,
      note_date:   datum || heute(),
      body:        text.trim(),
    });
    setLaedt(false);
    if (error) { setFehler(`Speichern fehlgeschlagen: ${error.message}`); return; }
    setText('');
    router.refresh();
  }

  async function notizLoeschen(id: string) {
    if (!confirm('Notiz wirklich löschen?')) return;
    setFehler('');
    const { error } = await supabase.from('partner_notes').delete().eq('id', id);
    if (error) { setFehler(`Löschen fehlgeschlagen: ${error.message}`); return; }
    router.refresh();
  }

  const GRENZE = 15;
  const sichtbar = alle ? aktivitaeten : aktivitaeten.slice(0, GRENZE);

  return (
    <div className="card p-6 space-y-4">
      <h2 className="font-semibold text-ink">Aktivitäten</h2>

      <form onSubmit={notizSpeichern} className="flex items-start gap-2 flex-wrap">
        <label htmlFor={`notiz-datum-${partner.id}`} className="sr-only">Datum der Notiz</label>
        <input
          id={`notiz-datum-${partner.id}`}
          type="date" value={datum} onChange={e => setDatum(e.target.value)}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm focus:outline-hidden focus:border-signal"
        />
        <label htmlFor={`notiz-text-${partner.id}`} className="sr-only">Notiz</label>
        <input
          id={`notiz-text-${partner.id}`}
          type="text" value={text} onChange={e => setText(e.target.value)}
          placeholder="Notiz hinzufügen – z. B. Telefonat, Vereinbarung …"
          className="flex-1 min-w-48 border border-line-2 rounded-lg px-3 py-2 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30"
        />
        <button
          type="submit" disabled={laedt || !text.trim()}
          className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy hover:bg-[#152d54] transition-colors disabled:opacity-50"
        >
          {laedt ? 'Speichern…' : 'Hinzufügen'}
        </button>
      </form>

      {fehler && <p className="text-red-600 text-sm bg-red-50 px-3 py-2 rounded-lg">{fehler}</p>}

      {aktivitaeten.length === 0 ? (
        <p className="text-sm text-ink-3 py-4 text-center">
          Noch keine Aktivitäten. Rechnungen, Zahlungen und Dateien erscheinen hier automatisch.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {sichtbar.map(a => (
            <li key={a.key} className="py-2.5 flex items-start gap-3 text-sm">
              <span className={`mt-0.5 inline-flex items-center justify-center w-7 h-7 rounded-full shrink-0 ${FARBE[a.art]}`}>
                {ICONS[a.art]}
              </span>
              <div className="flex-1 min-w-0">
                {a.href ? (
                  <Link href={a.href} className="text-ink hover:text-navy hover:underline underline-offset-2">{a.text}</Link>
                ) : (
                  <p className="text-ink whitespace-pre-wrap break-words">{a.text}</p>
                )}
                {a.detail && <p className="text-xs text-ink-3 truncate">{a.detail}</p>}
              </div>
              <span className="text-xs text-ink-3 shrink-0 num mt-0.5">
                {new Date(a.zeit).toLocaleDateString('de-AT')}
              </span>
              {a.noteId && (
                <button
                  type="button"
                  onClick={() => void notizLoeschen(a.noteId!)}
                  title="Notiz löschen"
                  aria-label="Notiz löschen"
                  className="text-ink-3 hover:text-expense transition-colors shrink-0 mt-0.5"
                >
                  <X size={15} strokeWidth={2} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {aktivitaeten.length > GRENZE && (
        <button
          type="button" onClick={() => setAlle(v => !v)}
          className="text-xs text-navy hover:underline"
        >
          {alle ? 'Weniger anzeigen' : `Alle ${aktivitaeten.length} Aktivitäten anzeigen`}
        </button>
      )}
    </div>
  );
}
