import { describe, it, expect } from 'vitest';
import { dauerauftragText } from './dauerauftrag';

describe('dauerauftragText', () => {
  it('ersetzt Monat, Jahr und Quartal des Stichtags', () => {
    expect(dauerauftragText('Supportvertrag {MONAT} {JAHR} ({QUARTAL})', '2026-12-01'))
      .toBe('Supportvertrag Dezember 2026 (Q4)');
  });

  it('schreibt den Jänner österreichisch', () => {
    expect(dauerauftragText('{MONAT}', '2027-01-15')).toBe('Jänner');
  });

  it('rechnet den Vormonat über den Jahreswechsel', () => {
    expect(dauerauftragText('Support {VORMONAT} {VORMONAT_JAHR}', '2027-01-01'))
      .toBe('Support Dezember 2026');
  });

  it('verwechselt {VORMONAT_JAHR} nicht mit {VORMONAT}', () => {
    expect(dauerauftragText('{VORMONAT_JAHR}/{VORMONAT}', '2026-03-01')).toBe('2026/Februar');
  });

  it('lässt Text ohne Platzhalter und bei ungültigem Datum unverändert', () => {
    expect(dauerauftragText('Büromiete', '2026-05-01')).toBe('Büromiete');
    expect(dauerauftragText('{MONAT}', '')).toBe('{MONAT}');
  });
});
