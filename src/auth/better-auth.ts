import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { toNodeHandler } from "better-auth/node";
import { google } from "better-auth/social-providers";
import { Db, MongoClient } from "mongodb";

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
 */
export function createAuth(db: Db, client?: MongoClient) {
  return betterAuth({
    database: mongodbAdapter(db, { client }),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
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
      google: google({
        clientId: process.env.GOOGLE_CLIENT_ID || "",
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
      }),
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
      process.env.BETTER_AUTH_URL || "http://localhost:4000",
      process.env.CORS_ORIGIN || "http://localhost:3000",
    ],
    logging: {
      level: process.env.NODE_ENV === "development" ? "debug" : "error",
    },
  });
}

/**
 * Express handler for Better Auth routes.
 * Created after auth instance is initialized; mount at /api/auth/*
 * BEFORE express.json() in src/app.ts.
 */
export let authHandler: ReturnType<typeof toNodeHandler> | null = null;

/**
 * Initialize the auth handler. Call this after createAuth() in src/index.ts.
 */
export function initAuthHandler(authInstance: ReturnType<typeof createAuth>): void {
  authHandler = toNodeHandler(authInstance);
}
