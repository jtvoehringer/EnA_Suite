// Aktivitätenliste am Kunden- und Lieferanten-Stammsatz.
//
// Gespeichert werden nur Notizen (partner_notes). Alles andere –
// Rechnung erstellt, versendet, bezahlt, storniert, Datei hochgeladen,
// Buchung aus Dauerauftrag – wird hier aus den Fachtabellen abgeleitet,
// damit die Liste nie von den Belegen abweichen kann.

export type AktivitaetArt =
  | 'rechnung' | 'versand' | 'zahlung' | 'storno' | 'datei' | 'notiz' | 'buchung';

export type Aktivitaet = {
  key: string;
  art: AktivitaetArt;
  /** ISO-Datum oder ISO-Zeitstempel – maßgeblich für die Sortierung */
  zeit: string;
  text: string;
  detail?: string;
  href?: string;
  /** Nur bei Notizen: Zeile in partner_notes (zum Löschen) */
  noteId?: string;
};

type Rechnung = {
  id: string;
  invoice_number: string | null;
  invoice_date: string;
  status: string;
  total_gross: number | string;
  paid_date: string | null;
  sent_at: string | null;
  sent_to: string | null;
  updated_at: string;
  recurring_id?: string | null;
};

type Eingangsrechnung = {
  id: string;
  invoice_number: string | null;
  invoice_date: string;
  status: string;
  amount_gross: number | string;
  paid_date: string | null;
};

type Buchung = {
  id: string;
  booking_date: string;
  description: string | null;
  amount_gross: number | string | null;
};

type Dokument = { id: string; doc_type: string; file_name: string; created_at: string };
type Notiz    = { id: string; note_date: string; body: string; created_at: string };

export const DOKUMENT_ARTEN: Record<string, string> = {
  vertrag: 'Vertrag', auftrag: 'Auftrag', angebot: 'Angebot', sonstiges: 'Sonstiges',
};

function eur(v: number | string | null) {
  return new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' }).format(Number(v ?? 0));
}

function gemeinsam(dokumente: Dokument[], notizen: Notiz[]): Aktivitaet[] {
  return [
    ...dokumente.map<Aktivitaet>(d => ({
      key: `d-${d.id}`, art: 'datei', zeit: d.created_at,
      text: `${DOKUMENT_ARTEN[d.doc_type] ?? 'Datei'} hochgeladen`, detail: d.file_name,
    })),
    ...notizen.map<Aktivitaet>(n => ({
      // Tagesdatum der Notiz, Uhrzeit der Erfassung nur als Reihenfolge am selben Tag
      key: `n-${n.id}`, art: 'notiz', zeit: `${n.note_date}T${n.created_at.slice(11, 19) || '00:00:00'}`,
      text: n.body, noteId: n.id,
    })),
  ];
}

/** Neueste zuerst. Reine Datumswerte zählen als Tagesbeginn. */
function sortiert(liste: Aktivitaet[]): Aktivitaet[] {
  const schluessel = (z: string) => (z.length === 10 ? `${z}T00:00:00` : z).slice(0, 19);
  return [...liste].sort((a, b) => schluessel(b.zeit).localeCompare(schluessel(a.zeit)));
}

export function kundenAktivitaeten(
  rechnungen: Rechnung[], dokumente: Dokument[], notizen: Notiz[],
): Aktivitaet[] {
  const liste: Aktivitaet[] = gemeinsam(dokumente, notizen);

  for (const r of rechnungen) {
    const nr   = r.invoice_number ?? 'Entwurf';
    const href = `/rechnungen/${r.id}`;
    liste.push({
      key: `r-${r.id}`, art: 'rechnung', zeit: r.invoice_date, href,
      text: r.invoice_number ? `Rechnung ${nr} erstellt` : 'Rechnungsentwurf angelegt',
      detail: `${eur(r.total_gross)}${r.recurring_id ? ' · aus Dauerauftrag' : ''}`,
    });
    if (r.sent_at) {
      liste.push({
        key: `s-${r.id}`, art: 'versand', zeit: r.sent_at, href,
        text: `Rechnung ${nr} versendet`, detail: r.sent_to ?? undefined,
      });
    }
    if (r.status === 'paid' && r.paid_date) {
      liste.push({
        key: `z-${r.id}`, art: 'zahlung', zeit: r.paid_date, href,
        text: `Rechnung ${nr} bezahlt`, detail: eur(r.total_gross),
      });
    }
    if (r.status === 'cancelled') {
      liste.push({
        key: `x-${r.id}`, art: 'storno', zeit: r.updated_at, href,
        text: `Rechnung ${nr} storniert`,
      });
    }
  }
  return sortiert(liste);
}

export function lieferantenAktivitaeten(
  rechnungen: Eingangsrechnung[], buchungen: Buchung[], dokumente: Dokument[], notizen: Notiz[],
): Aktivitaet[] {
  const liste: Aktivitaet[] = gemeinsam(dokumente, notizen);

  for (const r of rechnungen) {
    const nr = r.invoice_number ? ` ${r.invoice_number}` : '';
    liste.push({
      key: `r-${r.id}`, art: 'rechnung', zeit: r.invoice_date,
      text: `Eingangsrechnung${nr} erfasst`, detail: eur(r.amount_gross),
      href: r.status === 'open' ? '/offene-posten' : undefined,
    });
    if (r.status === 'paid' && r.paid_date) {
      liste.push({
        key: `z-${r.id}`, art: 'zahlung', zeit: r.paid_date,
        text: `Eingangsrechnung${nr} bezahlt`, detail: eur(r.amount_gross),
      });
    }
  }
  for (const b of buchungen) {
    liste.push({
      key: `b-${b.id}`, art: 'buchung', zeit: b.booking_date,
      text: b.description ?? 'Buchung', detail: eur(b.amount_gross),
      href: `/buchungen/${b.id}/bearbeiten`,
    });
  }
  return sortiert(liste);
}
