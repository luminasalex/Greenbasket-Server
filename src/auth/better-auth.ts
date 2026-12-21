import { betterAuth } from 'better-auth';
import { mongodbAdapter } from '@better-auth/mongo-adapter';
import { toNodeHandler } from 'better-auth/node';
import { Db, MongoClient } from 'mongodb';
import { ProfileRepository } from '../db/repositories/profileRepository.js';
import { ImageUrlSchema } from '../validators/schemas.js';
import { Profile, UserRole } from '../types/database.js';

/**
 * Roles that may be selected during public (self-service) registration.
 * `admin` is intentionally excluded and can only be assigned by an admin
 * through the admin API (`PATCH /api/admin/users/:id/role`).
 */
const PUBLIC_REGISTRATION_ROLES: UserRole[] = ['customer', 'store_manager'];

/**
 * Validate and normalize a role submitted during public registration.
 * Returns `undefined` when no role is provided (defaults to `customer`).
 * @throws {Error} when an unsupported role (e.g. `admin`) is requested.
 */
function validatePublicRegistrationRole(role: unknown): UserRole | undefined {
  if (role === undefined || role === null) return undefined;
  if (PUBLIC_REGISTRATION_ROLES.includes(role as UserRole)) {
    return role as UserRole;
  }
  throw new Error(`The "${String(role)}" role is not available for public registration.`);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

/**
 * Create the Better Auth instance with the official MongoDB adapter.
 *
 * Must be called after the MongoDB connection is established (in src/index.ts).
 * Better Auth manages its own auth collections (`user`, `session`,
 * `account`, `verification`) in MongoDB. Business profiles remain in the
 * existing `profiles` collection, linked via `betterAuthId`.
 *
 * @param db - Connected MongoDB Db instance
 * @param client - Optional MongoClient for transactions
 * @returns Better Auth instance (use `toNodeHandler(auth)` for Express mounting)
 */
export function createAuth(db: Db, client?: MongoClient) {
  const profileRepository = new ProfileRepository();

  return betterAuth({
    database: mongodbAdapter(db, { client }),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL ? `${process.env.BETTER_AUTH_URL}/api/auth` : undefined,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      sendResetPassword: async ({ user, url }) => {
        // Email sending is intentionally not implemented yet.
        // Configure a transport (e.g. Nodemailer) before enabling in production.
        console.log(`Password reset URL for ${user.email}: ${url}`);
      },
    },
    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID || '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      },
    },
    databaseHooks: {
      user: {
        create: {
          /**
           * Gate public registration before the Better Auth user record is
           * created. The role is read from the untrusted request body and is
           * never trusted without server-side validation: `admin` (and any
           * role other than `customer`/`store_manager`) causes the request
           * to be rejected, so no user and no profile are created.
           */
          before: async (user, context) => {
            const body = (context as { body?: { role?: unknown; image?: unknown } } | null)?.body;
            const role = body?.role;
            validatePublicRegistrationRole(role);

            if (!ImageUrlSchema.safeParse(body?.image ?? user.image).success) {
              throw new Error('A valid HTTP(S) avatar image URL is required.');
            }
          },
          /**
           * Create the linked business profile after a user registers, using
           * `betterAuthId` to reference the Better Auth user. Runs for every
           * user creation, so OAuth sign-ups also receive a profile.
           *
           * Idempotent: an existing profile for the same `betterAuthId` is
           * left untouched, and duplicate-key races are tolerated, so
           * retries never create duplicate profiles.
           */
          after: async (user, context) => {
            const body = (context as { body?: { role?: unknown; image?: unknown } } | null)?.body;
            const rawRole = body?.role;
            const image = ImageUrlSchema.parse(body?.image ?? user.image);
            // `before` already rejected unsupported roles; anything else
            // (including `admin` or a missing role) defaults to `customer`.
            const role = PUBLIC_REGISTRATION_ROLES.includes(rawRole as UserRole)
              ? (rawRole as UserRole)
              : 'customer';

            const existing = await profileRepository.findByBetterAuthId(user.id);
            if (existing) return;

            const profile = {
              betterAuthId: user.id,
              email: user.email,
              name: user.name ?? user.email,
              image,
              role,
              isActive: true,
              isApproved: role === 'customer',
              createdAt: new Date(),
              updatedAt: new Date(),
            } satisfies Omit<Profile, '_id'>;

            try {
              await profileRepository.create(profile);
            } catch (error) {
              if (isDuplicateKeyError(error)) return;
              // Do not fail registration when profile creation fails: the
              // auth user already exists and can still sign in. Log for ops.
              console.error('Failed to create business profile after registration:', error);
            }
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh cache after 1 day
      freshAge: 60 * 60 * 24, // session considered fresh for 1 day
      cookieCache: {
        enabled: true,
        maxAge: 60 * 60 * 24 * 7,
      },
    },
    trustedOrigins: [
      process.env.BETTER_AUTH_URL || 'http://localhost:4000',
      process.env.CORS_ORIGIN || 'http://localhost:3000',
    ],
    logging: {
      level: process.env.NODE_ENV === 'development' ? 'debug' : 'error',
    },
  });
}

export { toNodeHandler };

let authInstance: ReturnType<typeof createAuth> | null = null;

/**
 * Register the Better Auth instance after it has been created in src/index.ts.
 * Required by authentication middleware to access `auth.api.getSession`.
 */
export function setAuthInstance(instance: ReturnType<typeof createAuth>): void {
  authInstance = instance;
}

/**
 * Return the initialized Better Auth instance.
 * @throws {Error} if `setAuthInstance` has not been called yet.
 */
export function getAuth(): ReturnType<typeof createAuth> {
  if (!authInstance) {
    throw new Error(
      'Auth not initialized. Call setAuthInstance() after createAuth() in src/index.ts.'
    );
  }
  return authInstance;
}
