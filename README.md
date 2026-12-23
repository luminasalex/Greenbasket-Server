# GreenBasket Server

Express.js backend for the GreenBasket online grocery marketplace.

## Live Deployment

- Client: Not deployed.
- Server API: Not deployed.

## Features

- Better Auth session authentication and role-based API authorization.
- MongoDB-backed product discovery, category/store information, carts, and profiles.
- Admin product catalog and homepage banner APIs; approved managers are restricted to their own store.
- Checkout supports Cash on Delivery (COD) and SSLCommerz sandbox payment.
- Only unpaid SSLCommerz orders expire after one hour; COD is collected at delivery.
- Gemini integration keeps credentials server-side, retries temporary 429/503 responses with bounded backoff, and returns marked user-friendly fallbacks.
- Input validation, safe API response envelopes, and centralized error handling.

## Tech Stack

- Node.js 22 LTS
- Express.js
- TypeScript
- MongoDB Atlas (native `mongodb` driver — no Mongoose/ODM)
- Better Auth (authentication)
- Zod (validation)

## npm Packages

### Dependencies

`@better-auth/mongo-adapter`, `better-auth`, `cors`, `express`,
`express-mongo-sanitize`, `express-rate-limit`, `helmet`, `mongodb`, `morgan`,
`zod`.

### Development dependencies

`@types/cors`, `@types/express`, `@types/morgan`, `@types/node`, `eslint`,
`eslint-config-prettier`, `nodemon`, `prettier`, `tsx`, `typescript`,
`typescript-eslint`.

## Getting Started

### Prerequisites

- Node.js 22+
- MongoDB Atlas cluster

### Installation

```bash
npm install
```

### Configuration

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

If the configured port is already in use, set `PORT` in `.env` to another available port and update `BETTER_AUTH_URL` to match.

### Payment retries

An authenticated customer can request a new pending SSLCommerz attempt with
`POST /api/payments/orders/:id/retry`. The server derives the customer, order
amount, and store from trusted records; only one pending attempt per order is
allowed, and failed attempts remain in payment history. This endpoint does not
contact SSLCommerz or initiate a payment. Gateway credentials remain
environment-configured for a future sandbox integration. Run
`npm run db:ensure-indexes` against the configured database to apply the
active-attempt uniqueness index.

### Payment confirmation and unpaid orders

Checkout accepts COD or SSLCommerz. A verified successful online payment
automatically moves an order to `confirmed`; managers cannot advance unpaid
online orders. Active SSLCommerz orders that remain unpaid for one hour are
cancelled by the server's periodic expiry job, pending payment attempts are
failed, and reserved inventory is restored. COD orders are not auto-cancelled
by this online-payment expiry job, and cash is recorded at delivery. Run
`npm run db:ensure-indexes` after deployment to apply the unpaid-order expiry index.

### Dashboard APIs

Dashboard endpoints are mounted under `/api/dashboard`. Admin endpoints
provide platform statistics, user counts, and payment summaries. Store-manager
endpoints provide statistics, sales, and payment summaries for the manager's
own active store; the manager must be active and approved. Customer overview
and order endpoints are scoped to the authenticated customer and support
paginated recent orders.

### Homepage slider banners

`GET /api/banners` returns active banners ordered by display order. Admin-only
banner management is available under `/api/admin/banners` (list, create,
update, and delete). Image and click-through URLs must use HTTP or HTTPS.
Run `npm run db:ensure-indexes` after deployment to apply the banner listing
index.

### Scripts

| Script                      | Description                       |
| --------------------------- | --------------------------------- |
| `npm run dev`               | Start development server with tsx |
| `npm run build`             | Compile TypeScript to dist/       |
| `npm start`                 | Start production server           |
| `npm run lint`              | Run ESLint                        |
| `npm run type-check`        | Run TypeScript type checking      |
| `npm test`                  | Run server unit tests             |
| `npm run db:ensure-indexes` | Create MongoDB collection indexes |

### Project Structure

```
src/
├── index.ts              # Entry point
├── app.ts                # Express app + middleware
├── config/
│   └── db.ts             # MongoDB connection
├── auth/                 # Better Auth configuration
├── db/                   # Collections & repositories
├── types/                # TypeScript interfaces
├── controllers/          # Route controllers
├── routes/               # Express routes
├── middleware/           # Custom middleware
├── services/             # Business logic
├── lib/                  # Utility libraries
└── validators/           # Zod schemas
```

## License

MIT
