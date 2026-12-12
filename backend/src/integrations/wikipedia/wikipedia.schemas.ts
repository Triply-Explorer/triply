import { z } from 'zod';

/**
 * The parts of a MediaWiki Action API `action=query` response (formatversion=2) that TRIPLY
 * uses: prop=extracts|coordinates|pageprops|info with redirects resolved. Extra fields are ignored.
 */
const titleMapping = z.object({ from: z.string(), to: z.string(), tofragment: z.string().optional() });

const page = z.object({
  title: z.string().min(1),
  ns: z.number().int().optional(),
  pageid: z.number().int().positive().optional(),
  missing: z.boolean().optional(),
  invalid: z.boolean().optional(),
  extract: z.string().optional(),
  coordinates: z
    .array(
      z.object({
        lat: z.number().min(-90).max(90),
        lon: z.number().min(-180).max(180),
        primary: z.boolean().optional(),
        globe: z.string().optional(),
      }),
    )
    .optional(),
  pageprops: z
    .object({
      wikibase_item: z.string().regex(/^Q[1-9]\d*$/).optional(),
      disambiguation: z.string().optional(),
    })
    .optional(),
  fullurl: z
    .string()
    .url()
    .refine((url) => url.startsWith('https://en.wikipedia.org/wiki/'), 'must be an English Wikipedia article URL')
    .optional(),
});

export const wikipediaQuerySchema = z.object({
  query: z
    .object({
      normalized: z.array(titleMapping).optional(),
      redirects: z.array(titleMapping).optional(),
      pages: z.array(page).optional(),
    })
    .optional(),
});

export type WikipediaQuery = z.infer<typeof wikipediaQuerySchema>;
export type WikipediaPage = z.infer<typeof page>;
