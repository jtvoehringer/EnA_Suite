// Neuen Dauerauftrag anlegen – /dauerauftraege/neu
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import DauerauftragForm from './DauerauftragForm';
import { getMyClientId } from '@/lib/supabase/get-my-client';
import { auswaehlbareKategorien } from '@/lib/kategorien';

export default async function DauerauftragNeuPage() {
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

  const [{ data: categories }, { data: customers }, { data: suppliers }] = await Promise.all([
    supabase
      .from('categories')
      .select('id, name, type, vat_rate')
      .order('type')
      .order('sort_order'),
    supabase.from('customers').select('id, name')
      .eq('client_id', client.id).eq('is_active', true).order('name'),
    supabase.from('suppliers').select('id, name')
      .eq('client_id', client.id).eq('is_active', true).order('name'),
  ]);

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">Neuer Dauerauftrag</h1>
        <p className="text-ink-2 text-sm mt-0.5">
          Wiederkehrende Buchung oder Rechnung – wird automatisch täglich verarbeitet
        </p>
      </div>
      <DauerauftragForm
        clientId={client.id}
        bookingMode={client.booking_mode ?? 'netto'}
        categories={await auswaehlbareKategorien(supabase, client.id, categories)}
        customers={customers ?? []}
        suppliers={suppliers ?? []}
      />
    </div>
  );
}
