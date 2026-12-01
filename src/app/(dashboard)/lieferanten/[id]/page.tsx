export const dynamic = 'force-dynamic';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import LieferantForm from '../LieferantForm';
import StammsatzDauerauftraege, { type StammsatzDauerauftrag } from '../../StammsatzDauerauftraege';
import StammsatzDateien from '../../StammsatzDateien';
import StammsatzAktivitaeten from '../../StammsatzAktivitaeten';
import { lieferantenAktivitaeten } from '@/lib/stammsatz-aktivitaeten';
import StammsatzRechnungen, { type StammsatzRechnung } from '../../StammsatzRechnungen';

export default async function LieferantBearbeitenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const admin = createAdminClient();
  const { data: membership } = await admin
    .from('client_memberships')
    .select('client_id')
    .eq('user_id', user.id)
    .order('created_at')
    .limit(1)
    .maybeSingle();

  if (!membership?.client_id) redirect('/dashboard');

  const { data: supplier } = await admin
    .from('suppliers')
    .select('*')
    .eq('id', id)
    .eq('client_id', membership.client_id)
    .maybeSingle();

  if (!supplier) notFound();

  // Alle Eingangsrechnungen dieses Lieferanten
  const { data: rechnungen } = await admin
    .from('incoming_invoices')
    .select('id, invoice_number, invoice_date, due_date, status, amount_gross, paid_date')
    .eq('client_id', membership.client_id)
    .eq('supplier_id', id)
    .order('invoice_date', { ascending: false });

  const zeilen: StammsatzRechnung[] = (rechnungen ?? []).map(r => ({
    id:      r.id,
    nummer:  r.invoice_number,
    datum:   r.invoice_date,
    faellig: r.due_date,
    status:  r.status,
    brutto:  Number(r.amount_gross),
    // Eingangsrechnungen haben keine eigene Detailseite
    href:    r.status === 'open' ? '/offene-posten' : undefined,
  }));


  // Daueraufträge dieses Lieferanten
  const { data: dauer } = await admin
    .from('recurring_transactions')
    .select('id, name, amount_net, vat_rate, interval, next_run_date, is_active, mode')
    .eq('client_id', membership.client_id)
    .eq('supplier_id', id)
    .order('name');

  const auftraege: StammsatzDauerauftrag[] = (dauer ?? []).map(d => ({
    id: d.id, name: d.name, netto: Number(d.amount_net), ust: d.vat_rate,
    intervall: d.interval, naechste: d.next_run_date, aktiv: d.is_active,
    rechnung: d.mode === 'invoice',
  }));

  // Buchungen, die der Tageslauf für diesen Lieferanten angelegt hat
  const { data: buchungen } = await admin
    .from('transactions')
    .select('id, booking_date, description, amount_gross')
    .eq('client_id', membership.client_id)
    .eq('supplier_id', id)
    .order('booking_date', { ascending: false })
    .limit(12);


  // Dateien und Notizen am Stammsatz
  const [{ data: dateien }, { data: notizen }] = await Promise.all([
    admin.from('partner_documents')
      .select('id, doc_type, file_name, storage_path, file_size, created_at')
      .eq('client_id', membership.client_id).eq('supplier_id', id)
      .order('created_at', { ascending: false }),
    admin.from('partner_notes')
      .select('id, note_date, body, created_at')
      .eq('client_id', membership.client_id).eq('supplier_id', id),
  ]);
  const aktivitaeten = lieferantenAktivitaeten(rechnungen ?? [], buchungen ?? [], dateien ?? [], notizen ?? []);

  const initial = {
    id:           supplier.id,
    name:         supplier.name          ?? '',
    contact_person: supplier.contact_person ?? '',
    street:       supplier.street        ?? '',
    zip:          supplier.zip           ?? '',
    city:         supplier.city          ?? '',
    country:      supplier.country       ?? 'Österreich',
    email:        supplier.email         ?? '',
    phone:        supplier.phone         ?? '',
    uid_number:   supplier.uid_number    ?? '',
    iban:         supplier.iban          ?? '',
    notes:        supplier.notes         ?? '',
  };

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/lieferanten" className="text-ink-3 hover:text-navy transition-colors text-sm">
          ← Lieferanten
        </Link>
        <span className="text-ink-3">/</span>
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">{supplier.name}</h1>
      </div>
      <LieferantForm clientId={membership.client_id} initial={initial} />

      <div className="mt-5">
        <StammsatzDateien
          clientId={membership.client_id}
          partner={{ art: 'lieferant', id }}
          dateien={dateien ?? []}
        />
      </div>

      <div className="mt-5">
        <StammsatzAktivitaeten
          clientId={membership.client_id}
          partner={{ art: 'lieferant', id }}
          aktivitaeten={aktivitaeten}
        />
      </div>

      <div className="mt-5">
        <StammsatzRechnungen
          titel="Eingangsrechnungen"
          zeilen={zeilen}
          leerText="Für diesen Lieferanten wurde noch keine Eingangsrechnung erfasst."
        />
      </div>

      <div className="mt-5">
        <StammsatzDauerauftraege
          auftraege={auftraege}
          buchungen={(buchungen ?? []).map(b => ({
            id: b.id, datum: b.booking_date, text: b.description, brutto: Number(b.amount_gross),
          }))}
          leerText="Für diesen Lieferanten läuft kein Dauerauftrag – z. B. für eine monatliche Abbuchung."
        />
      </div>
    </div>
  );
}
