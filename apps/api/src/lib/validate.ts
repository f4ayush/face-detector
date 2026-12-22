import type { ZodType } from 'zod';
import { BadRequestError } from './errors.js';

/** Parse `input` with `schema`, converting Zod failures into a 400 with field details. */
export function parseOrThrow<T>(schema: ZodType<T>, input: unknown, what = 'request'): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new BadRequestError(
      `Invalid ${what}`,
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}
