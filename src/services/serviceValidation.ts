import { ObjectId } from 'mongodb';
import { ObjectIdSchema } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';

export function toObjectId(value: ObjectId | string, fieldName = 'ID'): ObjectId {
  if (value instanceof ObjectId) return value;

  const parsed = ObjectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new ServiceError(`${fieldName} is invalid`, 400);
  }

  return new ObjectId(parsed.data);
}

export function positiveInteger(value: unknown, fieldName = 'Quantity'): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new ServiceError(`${fieldName} must be a positive integer`, 400);
  }

  return Number(value);
}

export function nonNegativeInteger(value: unknown, fieldName = 'Quantity'): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new ServiceError(`${fieldName} must be a non-negative integer`, 400);
  }

  return Number(value);
}
