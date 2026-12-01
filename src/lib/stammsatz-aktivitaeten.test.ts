import { describe, it, expect } from 'vitest';
import { kundenAktivitaeten, lieferantenAktivitaeten } from './stammsatz-aktivitaeten';

const rechnung = {
  id: 'r1', invoice_number: 'AR-003/26', invoice_date: '2026-12-01', status: 'paid',
  total_gross: 180, paid_date: '2026-12-10', sent_at: '2026-12-01T08:30:00+00:00',
  sent_to: 'kunde@example.com', updated_at: '2026-12-10T09:00:00+00:00', recurring_id: 'd1',
};

describe('kundenAktivitaeten', () => {
  it('leitet erstellt, versendet und bezahlt aus einer Rechnung ab – neueste zuerst', () => {
    const a = kundenAktivitaeten([rechnung], [], []);
    expect(a.map(x => x.art)).toEqual(['zahlung', 'versand', 'rechnung']);
    expect(a[2].detail).toContain('aus Dauerauftrag');
    expect(a.every(x => x.href === '/rechnungen/r1')).toBe(true);
  });

  it('zeigt eine offene Rechnung nicht als bezahlt und einen Storno eigens', () => {
    const offen = { ...rechnung, status: 'open', paid_date: null, sent_at: null, recurring_id: null };
    expect(kundenAktivitaeten([offen], [], []).map(x => x.art)).toEqual(['rechnung']);
    const storno = { ...offen, status: 'cancelled' };
    expect(kundenAktivitaeten([storno], [], []).map(x => x.art)).toEqual(['storno', 'rechnung']);
  });

  it('reiht Dateien und Notizen nach Datum ein', () => {
    const a = kundenAktivitaeten(
      [{ ...rechnung, status: 'open', paid_date: null, sent_at: null }],
      [{ id: 'd1', doc_type: 'vertrag', file_name: 'Supportvertrag.pdf', created_at: '2026-11-15T10:00:00+00:00' }],
      [{ id: 'n1', note_date: '2026-12-05', body: 'Telefonat wegen Verlängerung', created_at: '2026-12-05T14:00:00+00:00' }],
    );
    expect(a.map(x => x.art)).toEqual(['notiz', 'rechnung', 'datei']);
    expect(a[0].noteId).toBe('n1');
    expect(a[2].text).toBe('Vertrag hochgeladen');
  });
});

describe('lieferantenAktivitaeten', () => {
  it('führt Eingangsrechnungen, Zahlungen und Dauerauftrags-Buchungen zusammen', () => {
    const a = lieferantenAktivitaeten(
      [{ id: 'e1', invoice_number: 'K-77', invoice_date: '2026-11-03', status: 'paid', amount_gross: 48, paid_date: '2026-11-20' }],
      [{ id: 'b1', booking_date: '2026-12-01', description: 'Dauerauftrag: Kabelplus', amount_gross: 48 }],
      [], [],
    );
    expect(a.map(x => x.art)).toEqual(['buchung', 'zahlung', 'rechnung']);
    expect(a[0].href).toBe('/buchungen/b1/bearbeiten');
  });
});
