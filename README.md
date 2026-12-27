# WhatsApp CRM Lite

A backend API for a service-business WhatsApp CRM. It captures leads, stores inbound and outbound
conversations, tracks a sales pipeline, schedules follow-ups, and sends WhatsApp messages through the
official Meta Cloud API.

**Stack:** Node.js, Express, MySQL, JWT, Zod, node-cron, and the WhatsApp Cloud API.

> **Scope:** This repository contains a backend API only. It does not include a React/Vue frontend or
> browser dashboard. Use the REST Client examples, Postman, curl, or your own frontend to interact with it.

> **Project context:** The functional requirements originated from a Yoga & Wellness venture where I
> defined the CRM workflows and handed them to an external vendor. I no longer have access to that vendor's
> code. This repository is my own implementation of those requirements, written in December 2026.

## Features

- JWT-authenticated staff APIs
- Lead capture from website, Instagram, Facebook, walk-ins, referrals, WhatsApp, and other sources
- Automatic contact creation from verified WhatsApp webhook messages
- Inbound/outbound conversation history
- Pipeline stages: `new`, `contacted`, `trial_booked`, `member`, and `lost`
- Consent checks before sending messages
- 24-hour WhatsApp service-window enforcement
- Approved template messages outside the 24-hour window
- Follow-ups with due-date listing and once-only reminders
- Pipeline and source conversion statistics
- Idempotent webhook message processing

## Architecture

![WhatsApp CRM Lite architecture](docs/architecture.svg)

The Express API uses a MySQL InnoDB schema with parameterized queries. WhatsApp webhook requests are verified
against the raw request body using `X-Hub-Signature-256`. The WhatsApp sender is injected into the app factory,
which allows tests to use a fake sender without network calls.

## API overview

All `/api/*` routes except health and login require a Bearer token.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check |
| `POST` | `/api/auth/login` | Login and receive a JWT |
| `GET` | `/api/contacts` | List/filter contacts |
| `POST` | `/api/contacts` | Create a contact |
| `GET` | `/api/contacts/:id` | Contact detail, messages, and follow-ups |
| `PATCH` | `/api/contacts/:id` | Update contact fields or stage |
| `POST` | `/api/contacts/:id/messages` | Send a free-text WhatsApp message |
| `POST` | `/api/contacts/:id/template` | Send an approved template |
| `POST` | `/api/contacts/:id/followups` | Create a follow-up |
| `GET` | `/api/followups?due=true` | List open follow-ups that are due |
| `PATCH` | `/api/followups/:id/done` | Mark a follow-up done |
| `GET` | `/api/stats/pipeline` | Pipeline, source, conversion, and overdue statistics |
| `GET` | `/webhook/whatsapp` | Meta webhook verification handshake |
| `POST` | `/webhook/whatsapp` | Receive verified WhatsApp messages |

See [`backend/requests.http`](backend/requests.http) for REST Client request examples.

## Local setup

### Prerequisites

- Node.js 20 or newer
- MySQL 8
- A Meta WhatsApp Cloud API app for real message sending

### 1. Start MySQL

The included Docker Compose file starts MySQL:

```bash
docker compose up -d
```

The default Docker credentials are:

- Database: `wa_crm`
- User: `crm_user`
- Password: `change_me`

You can also use an existing MySQL server.

### 2. Configure the backend

```bash
cd backend
cp .env.example .env
npm ci
```

Update `.env` with your database, JWT, and WhatsApp credentials. Never commit `.env`.

### 3. Initialize and seed

```bash
npm run db:init
npm run seed
```

`npm run seed` creates the first staff/admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

For demo data:

```bash
npm run seed:demo
```

Demo login:

- Email: `staff@demo.com`
- Password: `Demo@12345`

### 4. Run the API

```bash
npm run dev
```

The API runs at `http://localhost:4000`.

## Tests

The test suite uses a separate MySQL database and fake WhatsApp sender:

```bash
cd backend
DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=yourpass DB_NAME=wa_crm_test JWT_SECRET=test npm test
```

The suite covers authentication, signature verification, webhook handshake, forged requests, duplicate
deliveries, validation, consent and 24-hour-window guards, templates, stage updates, follow-up reminders,
pipeline statistics, and the WhatsApp Cloud API client.

## Security and reliability

- Raw-body HMAC verification for WhatsApp webhooks
- Constant-time signature comparison
- JWT authentication
- Zod request validation
- Parameterized SQL queries
- Helmet security headers
- CORS allow-list
- Centralized error handling
- Unique phone numbers and WhatsApp message IDs
- Idempotent webhook inserts
- InnoDB foreign keys and indexed filter columns
- Injectable WhatsApp sender for network-free tests

## Database

The schema is defined in [`backend/sql/schema.sql`](backend/sql/schema.sql):

- `users`
- `contacts`
- `messages`
- `follow_ups`

Run `npm run db:init` to create the database and tables.

## WhatsApp configuration

For a real WhatsApp connection:

1. Create a Meta for Developers app and add the WhatsApp product.
2. Set the webhook URL to `https://<public-host>/webhook/whatsapp`.
3. Use the `WA_VERIFY_TOKEN` value from `.env` for webhook verification.
4. Subscribe to `messages`.
5. Set `WA_APP_SECRET`, `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID`, and `WA_API_VERSION`.

Use a tunnel such as ngrok while testing locally.

## Project structure

```text
backend/
  sql/schema.sql
  src/
    jobs/
    middleware/
    routes/
    scripts/
    whatsapp/
  tests/
docs/
docker-compose.yml
```

## Future work

- React or Next.js frontend
- Media-message support
- Template management UI
- Staff assignment and role-specific authorization
- Additional dashboard and reporting views

## License

MIT. See [`LICENSE`](LICENSE).
