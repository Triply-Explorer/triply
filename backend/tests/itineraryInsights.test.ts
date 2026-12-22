import { describe, expect, it } from 'vitest';
import { daySections, partOfDay, transferHint, travelHint } from '../src/services/itineraryInsights.js';

describe('itinerary insights', () => {
  it('places a start time in a part of the day', () => {
    expect(partOfDay('08:00')).toBe('morning');
    expect(partOfDay('11:59')).toBe('morning');
    expect(partOfDay('12:00')).toBe('afternoon');
    expect(partOfDay('16:59')).toBe('afternoon');
    expect(partOfDay('17:00')).toBe('evening');
    expect(partOfDay(null)).toBe('anytime');
    expect(partOfDay('not a time')).toBe('anytime');
  });

  it('groups consecutive stops without reordering them', () => {
    const stops = [{ startTime: '09:00' }, { startTime: '10:00' }, { startTime: '14:00' }, { startTime: '09:30' }];
    expect(daySections(stops).map((section) => [section.part, section.stops.length])).toEqual([
      ['morning', 2],
      ['afternoon', 1],
      ['morning', 1],
    ]);
    expect(daySections([])).toEqual([]);
  });

  it('suggests how to get around from the distance only', () => {
    expect(travelHint(null)).toBeNull();
    expect(travelHint(2.5)?.mode).toBe('walk');
    expect(travelHint(8)?.mode).toBe('mixed');
    expect(travelHint(25)?.mode).toBe('transit');
    expect(transferHint(40)).toMatch(/\w/);
    expect(transferHint(400)).not.toBe(transferHint(40));
    expect(transferHint(2000)).not.toBe(transferHint(400));
  });
});
