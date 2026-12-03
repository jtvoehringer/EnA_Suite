// Kategorien für Auswahllisten: ohne die vom Mandanten ausgeblendeten.
//
// Ausblenden (Tabelle hidden_categories) wirkt nur auf die Auswahl beim
// Erfassen. Bestehende Buchungen behalten ihre Kategorie – deshalb
// bleibt eine bereits zugeordnete Kategorie beim Bearbeiten wählbar
// (Parameter "behalten").
import type { SupabaseClient } from '@supabase/supabase-js';

export async function ausgeblendeteKategorien(
  supabase: SupabaseClient,
  clientId: string,
): Promise<Set<string>> {
  const { data } = await supabase
    .from('hidden_categories')
    .select('category_id')
    .eq('client_id', clientId);
  return new Set((data ?? []).map(z => z.category_id as string));
}

export function ohneAusgeblendete<T extends { id: string }>(
  kategorien: T[] | null | undefined,
  ausgeblendet: Set<string>,
  behalten: (string | null | undefined)[] = [],
): T[] {
  return (kategorien ?? []).filter(k => !ausgeblendet.has(k.id) || behalten.includes(k.id));
}

/** Lädt die ausgeblendeten Kategorien und filtert die Liste in einem Schritt. */
export async function auswaehlbareKategorien<T extends { id: string }>(
  supabase: SupabaseClient,
  clientId: string,
  kategorien: T[] | null | undefined,
  behalten: (string | null | undefined)[] = [],
): Promise<T[]> {
  return ohneAusgeblendete(kategorien, await ausgeblendeteKategorien(supabase, clientId), behalten);
}
