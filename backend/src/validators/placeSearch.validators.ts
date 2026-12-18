import { z } from 'zod';

const single = (message: string) => z.string({ error: message });

export const placeSearchQuerySchema = z.object({
  q: single('Must be a search text of 2-100 characters')
    .trim()
    .min(2, 'Must be at least 2 characters')
    .max(100, 'Must be at most 100 characters')
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Must not contain control characters'),
  near: single('Must be a destination id')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Must be a destination id')
    .max(120)
    .optional(),
  limit: single('Must be a number between 1 and 10')
    .regex(/^\d{1,2}$/, 'Must be a number between 1 and 10')
    .transform(Number)
    .pipe(z.number().int().min(1, 'Must be at least 1').max(10, 'Must be at most 10'))
    .default(5),
});
