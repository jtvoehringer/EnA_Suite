// Daueraufträge – /dauerauftraege
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import DauerauftraegeClient from './DauerauftraegeClient';
import { getMyClientId } from '@/lib/supabase/get-my-client';

export default async function DauerauftraegePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const clientId = await getMyClientId(supabase, user.id);
  const { data: client } = !clientId ? { data: null } : await supabase
    .from('clients')
    .select('id, company_name, booking_mode')
    .eq('id', clientId)
    .maybeSingle();

  if (!client) redirect('/dashboard');

  const { data: recurring } = await supabase
    .from('recurring_transactions')
    .select(`
      id, name, type, amount_net, vat_rate,
      interval, day_of_month, next_run_date, is_active,
      category_id, mode, end_date,
      categories ( name ),
      customers ( name ),
      suppliers ( name )
    `)
    .eq('client_id', client.id)
    .order('name');

  // Fehlgeschlagene Termine, die noch fällig sind: der Tageslauf
  // versucht sie täglich erneut, bis die Ursache behoben ist.
  const { data: fehler } = await supabase
    .from('recurring_runs')
    .select('recurring_id, run_date, message')
    .eq('client_id', client.id)
    .eq('status', 'error');
  const fehlerJeAuftrag: Record<string, string> = {};
  for (const r of recurring ?? []) {
    const f = (fehler ?? []).find(x => x.recurring_id === r.id && x.run_date === r.next_run_date);
    if (f) fehlerJeAuftrag[r.id] = f.message ?? 'Unbekannter Fehler';
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">Daueraufträge</h1>
          <p className="text-ink-2 text-sm mt-0.5">
            Wiederkehrende Buchungen und Rechnungen – werden automatisch täglich verarbeitet
          </p>
        </div>
      </div>
      <DauerauftraegeClient
        recurring={recurring ?? []}
        fehler={fehlerJeAuftrag}
      />
    </div>
  );
}
