import { z } from 'zod';
import { AppError, type ErrorDetail } from '../utils/AppError.js';

/** Parses request input with a Zod schema, or throws 400 VALIDATION_ERROR with one detail per field. */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown, message: string): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }

  const details: ErrorDetail[] = [];
  const seen = new Set<string>();
  for (const issue of result.error.issues) {
    const field = issue.path.map(String).join('.') || '(root)';
    if (!seen.has(field)) {
      seen.add(field);
      details.push({ field, message: issue.message });
    }
  }
  throw new AppError(message, 400, 'VALIDATION_ERROR', details);
}
