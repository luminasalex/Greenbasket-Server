# GreenBasket Architecture

## Overview

GreenBasket is a full-stack online grocery marketplace with two independent repositories:
- `greenbasket-client` — Next.js 16 frontend
- `greenbasket-server` — Express.js backend

## Communication

Client → Server via HTTPS REST API calls using `fetch` with `credentials: "include"`. Base URL from `NEXT_PUBLIC_API_URL`.

## Repositories

See folder structure in the implementation plan (Section 4).

## Database

MongoDB Atlas accessed via the official MongoDB Node.js Driver (`mongodb`). No Mongoose/ODM.

Collections: profiles, stores, categories, products, carts, orders, payments, addresses. Better Auth manages user, session, account, verification.

## Authentication

Better Auth with `@better-auth/mongo-adapter`, Express handler at `/api/auth/*`, React client via `createAuthClient` from `better-auth/react`.
