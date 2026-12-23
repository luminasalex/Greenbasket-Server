import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

interface ErrorResponse extends Error {
  statusCode?: number;
}

export const errorHandler = (
  err: ErrorResponse,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const statusCode = err.statusCode || 500;

  // Zod validation errors
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: 'Validation error',
      details: err.issues.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      })),
    });
    return;
  }

  // MongoDB duplicate key error (code 11000)
  if ('code' in err && (err as ErrorResponse & { code?: number }).code === 11000) {
    res.status(409).json({
      success: false,
      error: 'This value already exists',
      message: 'A record with this name or unique value already exists. Please choose a different name or identifier.',
    });
    return;
  }

  // MongoDB database connection / offline errors
  const mongoErrorNames = [
    'MongoNetworkError',
    'MongoServerSelectionError',
    'MongoConnectionError',
    'MongoTimeoutError',
  ];
  const isOfflineError =
    mongoErrorNames.includes(err.name) ||
    err.message.includes('Database not connected') ||
    err.message.includes('MongoDB client not connected') ||
    err.message.includes('Auth not initialized');
  if (isOfflineError) {
    res.status(503).json({
      success: false,
      error: 'Database connection error',
      message: 'Unable to connect to the database',
      ...(process.env.NODE_ENV === 'development' && {
        details: err.message,
      }),
    });
    return;
  }

  res.status(statusCode).json({
    success: false,
    error: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};
