import { describe, expect, it } from 'vitest';
import {
  buildCitySearchName,
  matchesSearchText,
  normalizeSearchText,
} from '../src/utils/searchNormalization.js';

describe('normalizeSearchText', () => {
  it.each([
    ['İzmir', 'izmir'],
    ['IZMIR', 'izmir'],
    ['İstanbul', 'istanbul'],
    ['Istanbul', 'istanbul'],
    ['Türkiye', 'turkiye'],
    ['São Paulo', 'sao paulo'],
    ['München', 'munchen'],
    ['Zürich', 'zurich'],
    ['Çeşme', 'cesme'],
  ])('required case: %s → %s', (input, expected) => {
    expect(normalizeSearchText(input)).toBe(expected);
  });

  describe('Turkish I/İ/ı/i', () => {
    it.each([
      ['ı', 'i'],
      ['I', 'i'],
      ['İ', 'i'],
      ['i', 'i'],
      ['ISPARTA', 'isparta'],
      ['Diyarbakır', 'diyarbakir'],
      ['DİYARBAKIR', 'diyarbakir'],
      ['Ağrı Dağı', 'agri dagi'],
      ['ŞANLIURFA', 'sanliurfa'],
      ['Gümüşhane', 'gumushane'],
    ])('%s → %s', (input, expected) => {
      expect(normalizeSearchText(input)).toBe(expected);
    });

    it('does not leave a combining dot after lower-casing İ', () => {
      expect(normalizeSearchText('İ')).toHaveLength(1);
      expect(normalizeSearchText('i̇zmir')).toBe('izmir');
    });
  });

  describe('international characters', () => {
    it.each([
      ['Kraków', 'krakow'],
      ['Łódź', 'lodz'],
      ['Tromsø', 'tromso'],
      ['Straße', 'strasse'],
      ['Ærøskøbing', 'aeroskobing'],
      ['Reykjavík', 'reykjavik'],
      ['Montréal', 'montreal'],
      ['Đà Nẵng', 'da nang'],
      ['Αθήνα', 'αθηνα'],
      ['Москва', 'москва'],
    ])('%s → %s', (input, expected) => {
      expect(normalizeSearchText(input)).toBe(expected);
    });

    it.each(['東京', '서울', 'القاهرة', 'दिल्ली', 'กรุงเทพ', 'が'])(
      'keeps non-Latin text intact: %s',
      (input) => {
        expect(normalizeSearchText(input)).toBe(input.normalize('NFC'));
        expect(normalizeSearchText(input)).not.toBe('');
      },
    );

    it('folds full-width Latin letters', () => {
      expect(normalizeSearchText('ＴＯＫＹＯ')).toBe('tokyo');
    });
  });

  describe('whitespace and case', () => {
    it('trims and collapses whitespace, including tabs, newlines and non-breaking spaces', () => {
      expect(normalizeSearchText('  New \t\n  York  City  ')).toBe('new york city');
    });

    it('returns an empty string for blank input', () => {
      expect(normalizeSearchText('')).toBe('');
      expect(normalizeSearchText(' \t ')).toBe('');
    });

    it('is idempotent', () => {
      const once = normalizeSearchText('  São   PAULO ');
      expect(normalizeSearchText(once)).toBe(once);
    });
  });

  it('does not mutate the original display name', () => {
    const displayName = 'İzmir';
    normalizeSearchText(displayName);
    expect(displayName).toBe('İzmir');
  });

  it('rejects non-string input', () => {
    expect(() => normalizeSearchText(null as unknown as string)).toThrow(TypeError);
    expect(() => normalizeSearchText(42 as unknown as string)).toThrow(TypeError);
  });
});

describe('buildCitySearchName', () => {
  it('combines the display name and the native spelling', () => {
    expect(buildCitySearchName('Tokyo', '東京')).toBe('tokyo 東京');
  });

  it('stores identical normalized parts only once', () => {
    expect(buildCitySearchName('Izmir', 'İzmir')).toBe('izmir');
  });

  it('works without a local name', () => {
    expect(buildCitySearchName('Cape Town')).toBe('cape town');
    expect(buildCitySearchName('Cape Town', null)).toBe('cape town');
    expect(buildCitySearchName('Cape Town', '   ')).toBe('cape town');
  });

  it('rejects a blank display name', () => {
    expect(() => buildCitySearchName('   ', '東京')).toThrow(RangeError);
  });
});

describe('matchesSearchText', () => {
  const izmir = buildCitySearchName('Izmir', 'İzmir');
  const saoPaulo = buildCitySearchName('São Paulo');
  const tokyo = buildCitySearchName('Tokyo', '東京');

  it.each([
    [izmir, 'İZM'],
    [izmir, 'izmir'],
    [izmir, '  IZMIR '],
    [saoPaulo, 'sao'],
    [saoPaulo, 'SÃO  paulo'],
    [tokyo, '東京'],
    [tokyo, 'tok'],
  ])('%s matches query %s', (searchName, query) => {
    expect(matchesSearchText(searchName, query)).toBe(true);
  });

  it('does not match unrelated text', () => {
    expect(matchesSearchText(izmir, 'paris')).toBe(false);
  });

  it('treats a blank query as "match all"', () => {
    expect(matchesSearchText(izmir, '   ')).toBe(true);
  });
});
