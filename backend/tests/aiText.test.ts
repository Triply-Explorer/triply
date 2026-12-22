/**
 * Regression tests: Triply AI's internal reference codes (P… places, F… dishes, S… stops) must
 * never reach the traveller. They become the names; all other text is left exactly as it was.
 */
import { describe, expect, it } from 'vitest';
import { refNames, withoutRefs } from '../src/services/ai/aiText.js';

const names = refNames(
  new Map([
    ['F5', { name: 'Döner' }],
    ['F7', { name: 'Lahmacun' }],
    ['F12', { name: 'Tire Şiş Köfte' }],
    ['P3', { name: 'Kemeraltı Bazaar' }],
  ]),
  new Map([['S2', { name: 'Clock Tower' }]]),
);
const clean = (text: string) => withoutRefs(text, names);

describe('internal reference codes in model text', () => {
  it('drops a code written right before or after its name', () => {
    expect(clean('Stop for lunch, and perhaps try some F5 Döner or F7 Lahmacun.')).toBe(
      'Stop for lunch, and perhaps try some Döner or Lahmacun.',
    );
    expect(clean('Enjoy a kebab lunch, perhaps with F12 Tire Şiş Köfte.')).toBe(
      'Enjoy a kebab lunch, perhaps with Tire Şiş Köfte.',
    );
    expect(clean('Try Döner (F5) or Lahmacun [F7].')).toBe('Try Döner or Lahmacun.');
    expect(clean('F5: Döner, then F7 - Lahmacun, then (F12) Tire Şiş Köfte.')).toBe(
      'Döner, then Lahmacun, then Tire Şiş Köfte.',
    );
  });

  it('replaces a bare code with its name', () => {
    expect(clean('Remember to try F5 and F7.')).toBe('Remember to try Döner and Lahmacun.');
    expect(clean('A local dish (F12) is a must.')).toBe('A local dish (Tire Şiş Köfte) is a must.');
    expect(clean('Walk from S2 to P3.')).toBe('Walk from Clock Tower to Kemeraltı Bazaar.');
  });

  it('leaves numbers, prices, dates, times and unknown codes alone', () => {
    const text = 'Open 09:00–17:30 on 2027-05-01, entry 150 TL (about 5 €), 3 km. F1 race, gate P99, F50, F123, AF5, F5x.';
    expect(clean(text)).toBe(text);
  });

  it('keeps the name exactly as the data spells it, Turkish letters included', () => {
    expect(clean('Taste F12.')).toBe('Taste Tire Şiş Köfte.');
    expect(clean('F12 tire şiş köfte is grilled.')).toBe('tire şiş köfte is grilled.');
  });

  it('treats special characters in names literally', () => {
    const odd = refNames(new Map([['P1', { name: 'Café $1 (Old) [Bar]' }]]));
    expect(withoutRefs('Meet at P1.', odd)).toBe('Meet at Café $1 (Old) [Bar].');
    expect(withoutRefs('Café $1 (Old) [Bar] (P1) opens late.', odd)).toBe('Café $1 (Old) [Bar] opens late.');
  });

  it('changes nothing when the request listed no codes', () => {
    expect(withoutRefs('Try F5 Döner.', new Map())).toBe('Try F5 Döner.');
  });
});
