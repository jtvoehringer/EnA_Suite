// POST /api/ocr/process
// Lädt einen Beleg aus Supabase Storage, schickt ihn an Claude Vision,
// speichert das Ergebnis als ocr_data in der receipts-Tabelle.

import { NextRequest, NextResponse } from 'next/server';
import Anthropic                      from '@anthropic-ai/sdk';
import { createClient }               from '@/lib/supabase/server';
import { createAdminClient }          from '@/lib/supabase/admin';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Ohne explizite Grenze greift der Vercel-Default. Läuft die Function in
// den Timeout, wird der catch-Block unten NICHT mehr erreicht – der Beleg
// bliebe dann dauerhaft auf 'processing' stehen und wäre in der Oberfläche
// weder anklickbar noch wiederholbar.
export const maxDuration = 60;

const OCR_PROMPT = `Du bist ein Buchhalter-Assistent. Analysiere diesen österreichischen Beleg (Rechnung, Kassenbon oder Quittung) und extrahiere folgende Felder als JSON.

Antworte NUR mit validem JSON, kein erklärender Text davor oder danach.

Format:
{
  "datum": "YYYY-MM-DD",
  "betrag_brutto": 0.00,
  "mwst_satz": 20,
  "mwst_betrag": 0.00,
  "betrag_netto": 0.00,
  "beschreibung": "Kurze Beschreibung max. 80 Zeichen",
  "lieferant": "Name des Ausstellers/Lieferanten",
  "typ": "ausgabe"
}

Regeln:
- datum: Belegdatum im Format YYYY-MM-DD; falls kein Datum sichtbar, verwende null
- betrag_brutto: Gesamtbetrag inkl. MwSt als Dezimalzahl; Einnahmen und Ausgaben immer positiv
- mwst_satz: Österreichischer MwSt-Satz (0, 10, 13 oder 20); falls mehrere Sätze, den dominanten verwenden
- mwst_betrag: MwSt-Betrag als Dezimalzahl
- betrag_netto: Nettobetrag = betrag_brutto − mwst_betrag
- beschreibung: Kurze sachliche Beschreibung des Beleginhalts
- lieferant: Name des Unternehmens / Ausstellers
- typ: "ausgabe" wenn Kostenbeleg, "einnahme" wenn Einnahmenbeleg (z.B. eigene Ausgangsrechnung)`;

export async function POST(req: NextRequest) {
  // Auth-Check
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });

  const { receiptId } = await req.json();
  if (!receiptId) return NextResponse.json({ error: 'receiptId fehlt' }, { status: 400 });

  const admin = createAdminClient();

  // Beleg laden + Zugriff prüfen
  const { data: receipt, error: fetchErr } = await admin
    .from('receipts')
    .select('id, client_id, file_url, file_name, file_type')
    .eq('id', receiptId)
    .maybeSingle();

  if (fetchErr || !receipt) {
    return NextResponse.json({ error: 'Beleg nicht gefunden' }, { status: 404 });
  }

  // Membership-Check (User darf auf diesen Client zugreifen)
  const { data: membership } = await admin
    .from('client_memberships')
    .select('client_id')
    .eq('user_id', user.id)
    .eq('client_id', receipt.client_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
  }

  // Der Pfad im Storage muss im Ordner des eigenen Mandanten liegen.
  // Geladen wird hier mit dem Service-Role-Schlüssel, der die
  // Storage-Policies umgeht – ohne diese Prüfung könnte ein
  // selbst angelegter receipts-Datensatz mit fremdem file_url den
  // Beleg eines anderen Mandanten durch die Texterkennung schicken
  // und das Ergebnis zurückliefern.
  const pfad = String(receipt.file_url ?? '');
  if (!pfad || !pfad.startsWith(`${receipt.client_id}/`) || pfad.includes('..')) {
    return NextResponse.json({ error: 'Der Beleg liegt nicht im Ordner dieses Betriebs.' }, { status: 400 });
  }

  // Nur Formate, die die Texterkennung auch verarbeitet.
  const ERLAUBT = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'] as const;
  if (!ERLAUBT.includes(receipt.file_type as typeof ERLAUBT[number])) {
    return NextResponse.json({
      error: `Dateityp "${receipt.file_type}" wird nicht unterstützt. Bitte JPG, PNG, WEBP oder PDF hochladen.`,
    }, { status: 400 });
  }

  // Status → processing
  await admin.from('receipts').update({ status: 'processing' }).eq('id', receiptId);

  try {
    // Datei aus Supabase Storage als Blob laden
    const { data: fileData, error: storageErr } = await admin.storage
      .from('belege')
      .download(pfad);

    if (storageErr || !fileData) {
      throw new Error(`Storage-Fehler: ${storageErr?.message ?? 'Datei nicht gefunden'}`);
    }

    // Blob → base64
    const arrayBuffer = await fileData.arrayBuffer();
    const base64      = Buffer.from(arrayBuffer).toString('base64');

    // MIME-Typ für Claude bestimmen
    type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
    type PdfMediaType   = 'application/pdf';
    const mimeType = receipt.file_type as ImageMediaType | PdfMediaType;
    const isPdf    = mimeType === 'application/pdf';

    // Claude Vision aufrufen
    const message = await anthropic.messages.create({
      model:      'claude-haiku-4-5-20251001',
      max_tokens: 512,
      messages: [
        {
          role: 'user',
          content: isPdf
            ? [
                {
                  type:   'document' as const,
                  source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: base64 },
                },
                { type: 'text' as const, text: OCR_PROMPT },
              ]
            : [
                {
                  type:   'image' as const,
                  source: { type: 'base64' as const, media_type: mimeType as ImageMediaType, data: base64 },
                },
                { type: 'text' as const, text: OCR_PROMPT },
              ],
        },
      ],
    });

    // JSON aus Antwort extrahieren
    const raw  = message.content[0].type === 'text' ? message.content[0].text : '';
    const json = raw.match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error('Keine JSON-Antwort von Claude');

    const ocrData = JSON.parse(json);

    // Plausibilität prüfen, bevor das Ergebnis als verwertbar gilt.
    // Die Buchungsmaske übernahm netto/USt/Satz bisher ungeprüft – bei
    // einem Mischbeleg (z.B. Speisen 10 %, Getränke 20 %) liefert das
    // Modell einen "dominanten" Satz, der zu keiner der beiden Summen passt.
    const brutto = Number(ocrData?.betrag_brutto);
    const netto  = Number(ocrData?.betrag_netto);
    const ust    = Number(ocrData?.mwst_betrag);
    const satz   = Number(ocrData?.mwst_satz);
    const hinweise: string[] = [];

    if (Number.isFinite(brutto) && Number.isFinite(netto) && Number.isFinite(ust)) {
      if (Math.abs(netto + ust - brutto) > 0.02) {
        hinweise.push(`Netto (${netto.toFixed(2)}) + USt (${ust.toFixed(2)}) ergibt nicht den Bruttobetrag (${brutto.toFixed(2)}).`);
      }
    }
    if (Number.isFinite(netto) && Number.isFinite(ust) && Number.isFinite(satz) && satz > 0) {
      const erwartet = Math.round((Math.round(netto * 100) * satz) / 100) / 100;
      if (Math.abs(erwartet - ust) > 0.02) {
        hinweise.push(`Die USt passt nicht zum erkannten Satz von ${satz} % – möglicherweise ein Beleg mit mehreren Steuersätzen.`);
      }
    }
    if (Number.isFinite(satz) && ![0, 10, 13, 20].includes(satz)) {
      hinweise.push(`Steuersatz ${satz} % ist in Österreich nicht vorgesehen – bitte vor dem Verbuchen korrigieren.`);
    }

    if (hinweise.length > 0) {
      ocrData.pruefhinweise = hinweise;
    }

    // Ergebnis speichern
    await admin.from('receipts').update({
      status:   'processed',
      ocr_data: ocrData,
      ocr_error: null,
    }).eq('id', receiptId);

    return NextResponse.json({ ok: true, ocrData });

  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unbekannter Fehler';
    await admin.from('receipts').update({
      status:    'error',
      ocr_error: msg,
    }).eq('id', receiptId);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
