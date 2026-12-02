'use client';

// Dateien am Kunden- oder Lieferanten-Stammsatz: Verträge, Aufträge,
// Angebote. Die Dateien liegen im Bucket "belege" unter
// {client_id}/stammsatz/…, die Metadaten in partner_documents.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Paperclip, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { DOKUMENT_ARTEN } from '@/lib/stammsatz-aktivitaeten';
import type { PartnerDocType } from '@/lib/supabase/database.types';

export type StammsatzDatei = {
  id: string;
  doc_type: string;
  file_name: string;
  storage_path: string;
  file_size: number | null;
  created_at: string;
};

// Der Bucket "belege" nimmt nur diese Typen bis 10 MB an.
const TYPEN = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

function groesse(bytes: number | null) {
  if (bytes == null) return '';
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function StammsatzDateien({
  clientId,
  partner,
  dateien,
}: {
  clientId: string;
  partner: { art: 'kunde' | 'lieferant'; id: string };
  dateien: StammsatzDatei[];
}) {
  const router = useRouter();
  const supabase = createClient();
  const [docType, setDocType] = useState<PartnerDocType>('vertrag');
  const [laedt, setLaedt]     = useState(false);
  const [fehler, setFehler]   = useState('');

  async function hochladen(files: FileList | null) {
    if (!files || files.length === 0) return;
    setLaedt(true);
    setFehler('');
    try {
      for (const file of Array.from(files)) {
        if (!TYPEN.includes(file.type)) throw new Error(`${file.name}: Nur PDF, JPG, PNG oder WEBP.`);
        if (file.size > MAX_BYTES) throw new Error(`${file.name}: Maximal 10 MB je Datei.`);

        // Nur ASCII im Speicherpfad; der Originalname steht in der Tabelle.
        const sauber = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_');
        // eslint-disable-next-line react-hooks/purity -- läuft im Upload-Handler, nicht beim Rendern
        const pfad = `${clientId}/stammsatz/${partner.art}/${partner.id}/${Date.now()}_${sauber}`;
        const { error: upErr } = await supabase.storage
          .from('belege')
          .upload(pfad, file, { contentType: file.type });
        if (upErr) throw new Error(`${file.name}: ${upErr.message}`);

        const { error: dbErr } = await supabase.from('partner_documents').insert({
          client_id:    clientId,
          customer_id:  partner.art === 'kunde'     ? partner.id : null,
          supplier_id:  partner.art === 'lieferant' ? partner.id : null,
          doc_type:     docType,
          file_name:    file.name,
          storage_path: pfad,
          mime_type:    file.type,
          file_size:    file.size,
        });
        if (dbErr) {
          // Datei nicht verwaist liegenlassen
          await supabase.storage.from('belege').remove([pfad]);
          throw new Error(`${file.name}: ${dbErr.message}`);
        }
      }
    } catch (e: unknown) {
      setFehler(e instanceof Error ? e.message : 'Upload fehlgeschlagen.');
    } finally {
      setLaedt(false);
      router.refresh();
    }
  }

  async function oeffnen(d: StammsatzDatei) {
    setFehler('');
    const { data, error } = await supabase.storage.from('belege').createSignedUrl(d.storage_path, 300);
    if (error || !data?.signedUrl) {
      setFehler(`Öffnen fehlgeschlagen: ${error?.message ?? 'unbekannter Fehler'}`);
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  async function loeschen(d: StammsatzDatei) {
    if (!confirm(`„${d.file_name}“ wirklich löschen?`)) return;
    setFehler('');
    const { error } = await supabase.from('partner_documents').delete().eq('id', d.id);
    if (error) {
      setFehler(`Löschen fehlgeschlagen: ${error.message}`);
      return;
    }
    // Verwaiste Datei ist unkritisch – Fehler hier nicht blockieren lassen.
    await supabase.storage.from('belege').remove([d.storage_path]);
    router.refresh();
  }

  return (
    <div className="card p-6 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-semibold text-ink">Dateien</h2>
        <div className="flex items-center gap-2">
          <label htmlFor={`dateiart-${partner.id}`} className="sr-only">Art der Datei</label>
          <select
            id={`dateiart-${partner.id}`}
            value={docType}
            onChange={e => setDocType(e.target.value as PartnerDocType)}
            className="border border-line-2 rounded-lg px-2 py-1.5 text-xs focus:outline-hidden focus:border-signal"
          >
            {Object.entries(DOKUMENT_ARTEN).map(([wert, label]) => (
              <option key={wert} value={wert}>{label}</option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-navy hover:bg-[#152d54] transition-colors cursor-pointer">
            <Paperclip size={13} strokeWidth={2} />
            {laedt ? 'Lädt…' : 'Datei hochladen'}
            <input
              type="file" multiple className="hidden"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              disabled={laedt}
              onChange={e => { void hochladen(e.target.files); e.target.value = ''; }}
            />
          </label>
        </div>
      </div>

      {fehler && <p className="text-red-600 text-sm bg-red-50 px-3 py-2 rounded-lg">{fehler}</p>}

      {dateien.length === 0 ? (
        <p className="text-sm text-ink-3 py-4 text-center">
          Noch keine Dateien – z. B. Supportvertrag oder Auftrag als PDF hochladen (max. 10 MB).
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {dateien.map(d => (
            <li key={d.id} className="py-2.5 flex items-center gap-3 text-sm">
              <span className="text-[11px] px-2 py-0.5 rounded-sm font-mono uppercase tracking-[0.03em] font-medium bg-well text-ink-2 shrink-0">
                {DOKUMENT_ARTEN[d.doc_type] ?? d.doc_type}
              </span>
              <button
                type="button"
                onClick={() => void oeffnen(d)}
                title="Datei öffnen"
                className="flex-1 min-w-0 truncate text-left text-ink hover:text-navy hover:underline underline-offset-2"
              >
                {d.file_name}
              </button>
              <span className="text-xs text-ink-3 shrink-0 num">
                {new Date(d.created_at).toLocaleDateString('de-AT')}
                {d.file_size != null && ` · ${groesse(d.file_size)}`}
              </span>
              <button
                type="button"
                onClick={() => void loeschen(d)}
                title="Löschen"
                aria-label={`${d.file_name} löschen`}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line-2 text-ink-2 hover:text-expense hover:border-expense/30 hover:bg-expense/5 transition-colors shrink-0"
              >
                <X size={15} strokeWidth={2} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
