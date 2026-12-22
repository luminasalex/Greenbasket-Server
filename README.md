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
