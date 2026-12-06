# NPF ResQLink

Nigeria Police Force Emergency Alert & Response Coordination System. This repository is a proposed platform. It does not claim Nigeria Police Force endorsement or a live command connection.

The visible product name comes from `APP_NAME` and defaults to NPF ResQLink. Set `VITE_BRANDING_MODE=approved` only after formal approval. Until then the interface states that it is a proposed platform.

This repository starts in **simulation mode**. Demo stations and response units are stored in PostgreSQL. No Nigeria Police command-and-control system is connected, and the API will not accept live SOS reports while `SIMULATION_MODE=false` until a real integration exists.

## Stack

- Web: React, TypeScript, Vite, React Router, Tailwind, TanStack Query, React Hook Form, Zod, Leaflet
- API: Fastify, Prisma, PostgreSQL/PostGIS, Redis, BullMQ, WebSockets, JWT, Argon2id
- Shared domain rules: `packages/shared`

## Local setup

Requirements: Node.js 22+, PostgreSQL 16 with PostGIS, Redis.

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

- Citizen alert: http://localhost:5173
- Staff sign-in: http://localhost:5173/login
- API health: http://localhost:4000/health

`npm run dev` starts the API on port 4000 and the web app on port 5173. The web dev server proxies `/api` and `/ws`.

### Database without Docker

```bash
createuser resqlink --pwprompt
createdb --owner=resqlink resqlink
psql --dbname=resqlink --command="CREATE EXTENSION IF NOT EXISTS postgis;"
```

Use the same user, password, and database name in `DATABASE_URL`.

### Database with Docker

Docker Compose runs PostGIS and Redis. The development password inside Compose is `resqlink` and is for local use only.

```bash
docker compose up postgres redis -d
```

The packaged web and API profile is:

```bash
docker compose --profile full up --build
```

That profile is served at http://localhost:8080. Keep `COOKIE_SECURE=false` when the gateway is plain HTTP.

The Compose gateway listens on HTTP only. A shared or production deployment must terminate HTTPS in front of it, set `COOKIE_SECURE=true`, and keep the API port off the public network. Production rate limits trust `X-Forwarded-For`, and the gateway sets that header from the connecting address.

## Backup and recovery

```bash
pg_dump --format=custom --file=resqlink.dump "$DATABASE_URL"
pg_restore --clean --if-exists --dbname="$DATABASE_URL" resqlink.dump
```

Take a dump before `npm run db:migrate`. Redis holds refresh-adjacent queues and short-lived tracking-token copies. The incident rows in PostgreSQL are the source of truth. After restoring the database, restart the API so the workers reconnect.

## Data that is kept

Incident rows, location history, and audit rows stay until an operator deletes them. There is no automatic purge. Tracking tokens are stored as SHA-256 hashes. The general incident CSV does not include coordinates or phone numbers. Analytics exports omit description, phone, and GPS. Browser location is sent only while the tracking page is open and the person has granted permission. Closing the page stops it.

## Readiness

This repository is not a production deployment. Live Nigeria Police command systems are not connected, and SOS is refused when `SIMULATION_MODE=false`. SMS and Web Push stay unsent until their environment variables are set, and a provider failure is stored as failed. A dashboard publication is not a dispatcher acknowledgement. Acknowledgement is the incident `acknowledgedAt` time.

## Demo accounts

`npm run db:seed` creates simulation commands, stations, units, and users. The shared password is `SEED_PASSWORD` from `.env`. The seed refuses to run when `NODE_ENV=production`.

- `platform.admin@resqlink.test` — SaaS super admin
- `lagos.admin@resqlink.test` — Lagos tenant admin
- `ikeja.command@resqlink.test` — Ikeja command administrator
- `ikeja.dispatch@resqlink.test` — Ikeja dispatcher
- `ikeja.officer@resqlink.test` — Ikeja officer, unit `LGS-RRS-01`
- `lagos.audit@resqlink.test` — Lagos read-only auditor
- `fct.dispatch@resqlink.test` — FCT dispatcher
- `citizen@resqlink.test` — citizen

Seeded incidents `RQ-SEED01` and `RQ-SEED02` are simulated reports. Re-running the seed restores them.

## Checks

```bash
npm test
npm run lint
```

## What is real, and what is simulated

Real in this foundation: accounts, Argon2id passwords, refresh-token rotation, password reset, role checks, tenant-scoped `/api/v1` queries, SOS routing to the nearest station with PostGIS, incident status changes, unit assignment, citizen location updates, in-app notifications, escalation jobs, audit rows, CSV export, and websocket invalidation. OpenAPI is at `/docs`.

Simulated: every seeded station and unit, SMS, email, and any police command connection. Monitoring reports those gateways as `not_configured`. There is no client that pretends to call an external police API.

## Layout

```text
apps/api          Fastify modular monolith
apps/web          React operations and citizen UI
packages/shared   Roles, permissions, incident rules, Zod schemas
docker/nginx      Gateway for the full Compose profile
docs/ARCHITECTURE.md
```

The architecture, workflows, and delivery phases are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
