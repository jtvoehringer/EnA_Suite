// Dauerauftrag bearbeiten – /dauerauftraege/[id]
import { createClient } from '@/lib/supabase/server';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import DauerauftragForm from '../neu/DauerauftragForm';
import { getMyClientId } from '@/lib/supabase/get-my-client';
import { formatCurrency } from '@/lib/utils';
import { auswaehlbareKategorien } from '@/lib/kategorien';

function datum(d: string) {
  return new Date(d).toLocaleDateString('de-AT');
}

export default async function DauerauftragBearbeitenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const clientId = await getMyClientId(supabase, user.id);
  const { data: client } = !clientId ? { data: null } : await supabase
    .from('clients')
    .select('id, booking_mode')
    .eq('id', clientId)
    .maybeSingle();

  if (!client) redirect('/dashboard');

  const { data: auftrag } = await supabase
    .from('recurring_transactions')
    .select('id, name, type, category_id, amount_net, vat_rate, interval, next_run_date, mode, customer_id, supplier_id, item_text, end_date')
    .eq('id', id)
    .eq('client_id', client.id)
    .maybeSingle();

  if (!auftrag) notFound();

  const [{ data: categories }, { data: customers }, { data: suppliers }, { data: laeufe }] = await Promise.all([
    supabase
      .from('categories')
      .select('id, name, type, vat_rate')
      .order('type')
      .order('sort_order'),
    // Auch inaktive Partner laden, wenn sie am Auftrag hängen – sonst
    // ginge die Zuordnung beim Speichern stillschweigend verloren.
    supabase.from('customers').select('id, name, is_active')
      .eq('client_id', client.id).order('name'),
    supabase.from('suppliers').select('id, name, is_active')
      .eq('client_id', client.id).order('name'),
    supabase
      .from('recurring_runs')
      .select('id, run_date, status, message, invoice_id, transaction_id, invoices(invoice_number, total_gross, status, sent_at)')
      .eq('recurring_id', id)
      .order('run_date', { ascending: false })
      .limit(24),
  ]);

  const kunden      = (customers ?? []).filter(c => c.is_active || c.id === auftrag.customer_id);
  const lieferanten = (suppliers ?? []).filter(s => s.is_active || s.id === auftrag.supplier_id);

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/dauerauftraege" className="text-ink-3 hover:text-navy transition-colors text-sm">
          ← Daueraufträge
        </Link>
        <span className="text-ink-3">/</span>
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">{auftrag.name}</h1>
      </div>

      <DauerauftragForm
        clientId={client.id}
        bookingMode={client.booking_mode ?? 'netto'}
        categories={await auswaehlbareKategorien(supabase, client.id, categories, [auftrag.category_id])}
        customers={kunden}
        suppliers={lieferanten}
        existing={{ ...auftrag, amount_net: Number(auftrag.amount_net) }}
      />

      <div className="card p-6 mt-5 space-y-4">
        <h2 className="font-semibold text-ink">Bisherige Ausführungen</h2>
        {(laeufe ?? []).length === 0 ? (
          <p className="text-sm text-ink-3 py-4 text-center">Dieser Dauerauftrag wurde noch nicht ausgeführt.</p>
        ) : (
          <ul className="divide-y divide-line">
            {(laeufe ?? []).map(l => {
              const re = l.invoices;
              return (
                <li key={l.id} className="py-2.5 flex items-start gap-3 text-sm">
                  <span className="text-ink-2 w-24 shrink-0 num">{datum(l.run_date)}</span>
                  <div className="flex-1 min-w-0">
                    {l.status === 'error' ? (
                      <>
                        <span className="text-[11px] px-2 py-0.5 rounded-sm font-mono uppercase tracking-[0.03em] font-medium bg-red-50 text-red-700">Fehler</span>
                        <p className="text-xs text-ink-2 mt-1">{l.message}</p>
                        <p className="text-xs text-ink-3 mt-0.5">Wird beim nächsten Tageslauf erneut versucht.</p>
                      </>
                    ) : re && l.invoice_id ? (
                      <Link href={`/rechnungen/${l.invoice_id}`} className="text-ink hover:text-navy hover:underline">
                        Rechnung <span className="font-mono text-xs">{re.invoice_number}</span>
                        <span className="text-ink-3">
                          {' · '}{formatCurrency(Number(re.total_gross))}
                          {' · '}{re.status === 'paid' ? 'bezahlt' : re.status === 'cancelled' ? 'storniert' : re.sent_at ? 'versendet' : 'noch nicht versendet'}
                        </span>
                      </Link>
                    ) : l.transaction_id ? (
                      <Link href={`/buchungen/${l.transaction_id}/bearbeiten`} className="text-ink hover:text-navy hover:underline">
                        Buchung angelegt
                      </Link>
                    ) : (
                      <span className="text-ink-2">Ausgeführt</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
