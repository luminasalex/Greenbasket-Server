export class ServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly technicalCause?: unknown
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}
