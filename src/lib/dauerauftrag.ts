// Daueraufträge – Platzhalter im Positionstext der Rechnung.
//
// Die Rechnung selbst entsteht im Tageslauf der Datenbank
// (process_recurring_transactions → dauerauftrag_text). Diese Funktion
// bildet dieselbe Ersetzung nach, damit das Formular eine Vorschau
// zeigen kann. Beide Fassungen müssen gleich bleiben.

const MONATE = [
  'Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli',
  'August', 'September', 'Oktober', 'November', 'Dezember',
];

export const DAUERAUFTRAG_PLATZHALTER = [
  { token: '{MONAT}',         bedeutung: 'Monat des Stichtags' },
  { token: '{JAHR}',          bedeutung: 'Jahr des Stichtags' },
  { token: '{QUARTAL}',       bedeutung: 'Quartal des Stichtags (Q1–Q4)' },
  { token: '{VORMONAT}',      bedeutung: 'Monat vor dem Stichtag' },
  { token: '{VORMONAT_JAHR}', bedeutung: 'Jahr des Vormonats' },
] as const;

/** Ersetzt die Platzhalter für den Stichtag (ISO-Datum JJJJ-MM-TT). */
export function dauerauftragText(text: string, stichtag: string): string {
  const [jahr, monat] = stichtag.split('-').map(Number);
  if (!jahr || !monat || monat < 1 || monat > 12) return text;

  const vorMonat = monat === 1 ? 12 : monat - 1;
  const vorJahr  = monat === 1 ? jahr - 1 : jahr;

  return text
    .replaceAll('{VORMONAT_JAHR}', String(vorJahr))
    .replaceAll('{VORMONAT}',      MONATE[vorMonat - 1])
    .replaceAll('{MONAT}',         MONATE[monat - 1])
    .replaceAll('{QUARTAL}',       `Q${Math.ceil(monat / 3)}`)
    .replaceAll('{JAHR}',          String(jahr));
}
