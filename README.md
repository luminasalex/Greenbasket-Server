# GreenBasket Server

Express.js backend for the GreenBasket online grocery marketplace.

## Tech Stack

- Node.js 22 LTS
- Express.js
- TypeScript
- MongoDB Atlas (native `mongodb` driver — no Mongoose/ODM)
- Better Auth (authentication)
- Zod (validation)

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

Checkout accepts SSLCommerz only. A verified successful payment automatically
moves an order to `confirmed`; managers cannot advance unpaid orders. Active
orders that remain unpaid for one hour are cancelled by the server's periodic
expiry job, pending payment attempts are failed, and reserved inventory is
restored. COD is unavailable at checkout. Run `npm run db:ensure-indexes` after
deployment to apply the unpaid-order expiry index.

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
