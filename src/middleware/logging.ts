import { NextFunction, Request, Response } from 'express';

/**
 * Lightweight request logging middleware.
 *
 * Logs method, path, status code, response time, and client IP for every
 * request. Can be used instead of or alongside morgan.
 */
export const requestLogger = (req: Request, _res: Response, next: NextFunction): void => {
  const startTime = Date.now();
  const { method, originalUrl, ip } = req;

  _res.on('finish', () => {
    const duration = Date.now() - startTime;
    const { statusCode } = _res;
    console.log(
      `${new Date().toISOString()} ${method} ${originalUrl} ${statusCode} ${duration}ms ${ip}`
    );
  });

  next();
};
