import { describe, it, expect } from 'vitest';
import { ohneAusgeblendete } from './kategorien';

const liste = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('ohneAusgeblendete', () => {
  it('entfernt ausgeblendete Kategorien', () => {
    expect(ohneAusgeblendete(liste, new Set(['b'])).map(k => k.id)).toEqual(['a', 'c']);
  });

  it('behält die bereits zugeordnete Kategorie beim Bearbeiten', () => {
    expect(ohneAusgeblendete(liste, new Set(['b', 'c']), ['c', null]).map(k => k.id)).toEqual(['a', 'c']);
  });

  it('kommt mit fehlender Liste zurecht', () => {
    expect(ohneAusgeblendete(null, new Set(['a']))).toEqual([]);
  });
});
