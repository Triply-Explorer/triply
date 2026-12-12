import type { Response } from 'express';

/** Public catalog responses may be cached for 5 minutes (api-contract §1). */
export function setPublicCatalogCache(res: Response): void {
  res.set('Cache-Control', 'public, max-age=300');
}
