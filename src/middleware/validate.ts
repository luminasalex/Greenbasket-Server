import { NextFunction, Request, Response } from 'express';
import { ZodTypeAny } from 'zod';

type ValidationSource = 'body' | 'params' | 'query';

interface ValidateSchema {
  body?: ZodTypeAny;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
}

/**
 * Zod v4 request validation middleware.
 *
 * Accepts an object with optional `body`, `params`, and `query` Zod schemas.
 * On validation failure, forwards the ZodError to `next()` so the
 * centralized errorHandler returns a 400 with issue details.
 */
export const validate = (schema: ValidateSchema) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const sources: ValidationSource[] = ['body', 'params', 'query'];

    for (const source of sources) {
      const zodSchema = schema[source];
      if (!zodSchema) continue;

      const result = zodSchema.safeParse(req[source as keyof Request]);
      if (!result.success) {
        next(result.error);
        return;
      }
    }

    next();
  };
};
