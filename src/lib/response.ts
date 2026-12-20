import type { Response } from 'express';

export interface SuccessResponse<T = unknown> {
  success: true;
  data: T;
  message?: string;
}

export interface ErrorResponse {
  success: false;
  error: string;
  message?: string;
  details?: unknown;
}

export type ApiResponse<T = unknown> = SuccessResponse<T> | ErrorResponse;

/**
 * Build a standardized success response body.
 */
export function createSuccess<T>(data: T, message?: string): SuccessResponse<T> {
  const response: SuccessResponse<T> = { success: true, data };
  if (message) {
    response.message = message;
  }
  return response;
}

/**
 * Build a standardized error response body.
 */
export function createError(
  error: string,
  options?: { message?: string; details?: unknown }
): ErrorResponse {
  return {
    success: false,
    error,
    ...(options?.message ? { message: options.message } : {}),
    ...(options?.details !== undefined ? { details: options.details } : {}),
  };
}

/**
 * Send a standardized success JSON response.
 */
export function sendSuccess<T>(
  res: Response,
  data: T,
  message?: string,
  statusCode = 200
): Response {
  return res.status(statusCode).json(createSuccess(data, message));
}

/**
 * Send a standardized error JSON response.
 */
export function sendError(
  res: Response,
  error: string,
  statusCode = 500,
  options?: { message?: string; details?: unknown }
): Response {
  return res.status(statusCode).json(createError(error, options));
}
