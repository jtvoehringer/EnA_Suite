// Kategorienverwaltung – /buchungen/kategorien
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import NeueKategorieForm from './NeueKategorieForm';
import KategorieListe from './KategorieListe';
import { getMyClientId } from '@/lib/supabase/get-my-client';
import { ausgeblendeteKategorien } from '@/lib/kategorien';
import { Tags, ArrowLeft, ArrowUpCircle, ArrowDownCircle } from 'lucide-react';
import type { Category } from '@/lib/supabase/database.types';

export default async function KategorienPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Rolle + Tenant prüfen
  const { data: me } = await supabase
    .from('users')
    .select('role, tenant_id, full_name')
    .eq('id', user.id)
    .maybeSingle();

  if (!me) redirect('/dashboard');

  // Welle 7: Einzelanwender – Kategorien darf jeder Angemeldete pflegen
  const canManage = true;

  // Kategorien laden: System-Kategorien (tenant_id IS NULL) + eigene Kanzlei-Kategorien
  const { data: categories } = await supabase
    .from('categories')
    .select('*')
    .or(me.tenant_id ? `tenant_id.is.null,tenant_id.eq.${me.tenant_id}` : 'tenant_id.is.null')
    .order('type')
    .order('sort_order');

  const clientId = await getMyClientId(supabase, user.id);
  const ausgeblendet = clientId ? [...await ausgeblendeteKategorien(supabase, clientId)] : [];

  const all = (categories ?? []) as Category[];
  const income  = all.filter(c => c.type === 'income');
  const expense = all.filter(c => c.type === 'expense');

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="mb-6">
        <Link
          href="/buchungen"
          className="inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-navy transition-colors mb-3"
        >
          <ArrowLeft size={14} strokeWidth={2} />
          Zurück zu Buchungen
        </Link>
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em] flex items-center gap-2">
          <Tags size={24} strokeWidth={1.75} className="text-navy" />
          Kategorien
        </h1>
        <p className="text-ink-2 text-sm mt-0.5">
          Einnahmen- und Ausgabenkategorien für die Buchungserfassung. Eigene Kategorien lassen sich bearbeiten
          und löschen; nicht benötigte – auch System-Kategorien – blendest du aus den Auswahllisten aus.
        </p>
      </div>

      {canManage && (
        <div className="mb-6">
          <NeueKategorieForm tenantId={me.tenant_id} />
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <KategorieListe
          title="Einnahmen"
          icon={<ArrowUpCircle size={18} strokeWidth={1.75} className="text-income" />}
          categories={income}
          accentClass="text-income"
          ausgeblendet={ausgeblendet}
          clientId={clientId}
        />
        <KategorieListe
          title="Ausgaben"
          icon={<ArrowDownCircle size={18} strokeWidth={1.75} className="text-expense" />}
          categories={expense}
          accentClass="text-expense"
          ausgeblendet={ausgeblendet}
          clientId={clientId}
        />
      </div>
    </div>
  );
}
