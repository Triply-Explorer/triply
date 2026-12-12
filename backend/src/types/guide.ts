import type { Attribution } from './weather.js';

export type OverviewSource = 'wikipedia' | 'curated' | 'generated';

export interface GuideOverview {
  /** English introduction; never empty. */
  text: string;
  source: OverviewSource;
  /** Wikipedia article URL when source is "wikipedia", otherwise null. */
  sourceUrl: string | null;
  /** Wikipedia article title when source is "wikipedia", otherwise null. */
  title: string | null;
  wikidataId: string | null;
  language: 'en';
}

export interface DestinationGuide {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  overview: GuideOverview;
}

export interface GuideMeta {
  /** ok: Wikipedia text used; no_match: no verified article; unavailable: Wikipedia failed (fallback used). */
  wikipedia: 'ok' | 'no_match' | 'unavailable';
  attribution: Attribution[];
}
