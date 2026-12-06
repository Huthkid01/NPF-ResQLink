# NPF ResQLink architecture

NPF ResQLink is a multi-tenant web platform for citizen emergency reporting and police coordination. The visible product name is the `APP_NAME` environment variable and defaults to NPF ResQLink. The interface uses the Nigeria Police Force lockup published on the Force website and keeps a proposed-platform notice until `VITE_BRANDING_MODE=approved`.

Citizens use a mobile browser. Dispatchers, station administrators, officers, command administrators, and platform administrators use the same web application with different permissions. There is no native mobile client in this phase.

The first deployment runs in simulation mode. Stations, response units, and incidents created while `SIMULATION_MODE=true` are marked simulated. The platform does not claim a connection to Nigeria Police command-and-control systems.

## Project structure

```text
apps/api/src
  modules/auth            sign-in, refresh sessions, guards, role catalog check
  modules/tenants         command tenants and settings
  modules/users           staff accounts
  modules/stations        commands and stations
  modules/units           response units and location
  modules/incidents       SOS, status, tracking, export
  modules/geolocation     PostGIS nearest station and point writes
  modules/dispatch        unit assignment
  modules/notifications   in-app alerts
  modules/audit           append-only audit writes and read API
  modules/analytics       operational counts
  modules/contacts        citizen emergency contacts
  modules/system          health, readiness, monitoring
  modules/integrations    command-integration boundary
  jobs                    BullMQ escalation queue
  realtime                websocket rooms
apps/web/src
  features/citizen        SOS and tracking
  features/incidents      dispatch board and live map
  features/admin          stations, units, users, audit, tenants, reports, monitoring
packages/shared           permission matrix, transitions, phone rules, Zod schemas
```

The API is a modular monolith. Modules call each other in process. They are not separate deployable services. A module owns its routes and the queries for its tables. Cross-module writes go through exported functions, not through HTTP calls inside the process.

## System architecture

```text
Browser
  |  HTTPS
  v
Nginx
  |-- /            static React app
  |-- /api         Fastify
  |-- /ws          Fastify websocket
  v
Fastify modular monolith
  |-- Prisma --> PostgreSQL + PostGIS
  |-- ioredis --> Redis (pubsub + BullMQ)
  |-- BullMQ worker in the same process for escalation
```

One API process is enough for the foundation. Websocket fan-out is local and also published on Redis channel `resqlink:realtime`, with an instance id so the publisher does not deliver the event twice. A second API process can subscribe to the same channel later without changing the event names.

Background work is one queue, `incident-escalation`. The worker no-ops when the incident has already moved past `reported` or `acknowledged`.

The citizen UI and the operations UI are one Vite application. Vite proxies `/api` and `/ws` in development so the refresh cookie stays on the same origin.

## Data model

Every command that contracts for the platform is a `Tenant`. Platform administrators have `tenant_id` null. Citizens also have `tenant_id` null. An incident always belongs to exactly one tenant: the tenant that owns the nearest active station at creation time.

```text
Tenant 1--1 TenantSettings
Tenant 1--* PoliceCommand
PoliceCommand 1--* PoliceCommand          (parent command)
PoliceCommand 1--* PoliceStation
PoliceStation 1--* ResponseUnit
Tenant 1--* User
Role 1--* User
Role *--* Permission                      (RolePermission)
User 1--* RefreshSession
User 0--1 PoliceStation
User 0--1 ResponseUnit
Incident *--1 Tenant
Incident *--0..1 PoliceStation
Incident *--0..1 User                     (reporter)
Incident 1--* IncidentStatusHistory
Incident 1--* IncidentAssignment
IncidentAssignment *--1 ResponseUnit
Incident 1--* CitizenLocationUpdate
User 1--* Notification
User 1--* EmergencyContact
AuditLog *--0..1 Tenant
AuditLog *--0..1 User
```

`PoliceStation`, `ResponseUnit`, and `Incident` store latitude and longitude for the API, and a PostGIS `geography(Point,4326)` column for distance and nearest-neighbour search. Prisma does not read the geography column. The API writes it with parameterized SQL after insert.

Station and unit call signs are unique inside a tenant, not globally. Email is unique globally so sign-in does not need a tenant slug.

Indexes used for access checks:

- incidents `(tenant_id, status, created_at)` and `(tenant_id, station_id)`
- users `(tenant_id, role_key)`
- notifications `(user_id, read_at, created_at)`
- audit logs `(tenant_id, created_at)`
- GiST indexes on the three geography columns

## Authentication and authorization

Passwords are hashed with Argon2id (19 MiB memory, time cost 2, parallelism 1).

Sign-in returns a short-lived JWT access token in the response body and sets an HttpOnly refresh cookie scoped to `/api/v1/auth`. The REST API is versioned under `/api/v1`. OpenAPI is served at `/docs`. The browser holds the access token in memory only. Refresh rotates the session: the presented token is revoked, a new hash is stored, and reuse of a revoked token revokes every active session for that user.

The access token carries the user id. Every authenticated request reloads the user. A disabled user or a suspended tenant is rejected even if the JWT has not expired. The role on the token is not trusted over the database role.

Authorization has two layers:

1. Permission gate on the route, from the shared `ROLE_PERMISSIONS` matrix.
2. Row scope inside the service. Tenant id, station id, assignment, and reporter id are taken from the authenticated user. A tenant id in the query string is ignored for anyone except a platform administrator, where it only narrows the query.

The same matrix is seeded into `roles`, `permissions`, and `role_permissions`. The API refuses to start when the database catalog does not match the code, so the tables cannot drift from the checks.

| Role | Label | Scope |
| --- | --- | --- |
| platform_admin | SaaS Super Admin | All tenants. Cannot be created through the public API. |
| tenant_admin | Tenant Admin | One tenant. Stations, units, users, incidents, audit, reports. |
| command_admin | Command Administrator | One command area inside the tenant. |
| station_admin | Station Administrator | One station. Units and station users. |
| dispatcher | Dispatcher | Incidents and assignment. Station-scoped when `station_id` is set, otherwise command-wide. |
| officer | Police Officer | Incidents assigned to that officer or their unit. Own unit location. |
| auditor | Read-Only Auditor | Read incidents, stations, users, audit, and reports in one tenant. |
| citizen | Citizen | Own reports, own tracking updates, own emergency contacts. Public registration only. |

Active role assignments live in `user_roles`. `users.role_key` is the primary role used for the session. Permissions are the union of active assignments, checked on the server for every route. A query, route, or body `tenantId` that does not match the caller's tenant is rejected before the handler reads data.

A citizen listing incidents always filters `reporter_user_id` to themselves. A dispatcher who asks for another tenant receives 403. A user who asks for another tenant's incident id receives 404, so the response does not reveal that the id exists.

## Emergency alert workflow

1. The citizen opens the web app. No install and no account are required.
2. The browser requests a GPS fix. If that fails, the person can type coordinates or choose the labelled Ikeja demo location. The demo choice is described as not being device GPS.
3. `POST /api/v1/incidents/sos` validates the body, normalizes the phone to `+234`, and refuses the call when `SIMULATION_MODE` is false. Live reporting stays disabled until an authorized integration exists. The first coordinates stay on the incident. Later GPS updates write the last-known location.
4. PostGIS selects the nearest active station whose tenant is active. The incident is stored in that station's tenant with `is_simulated = true` while simulation mode is on.
5. The API stores a SHA-256 hash of a tracking token and returns the raw token once. Status polling and websocket tracking use that token. It is not a general login.
6. Dispatchers, station administrators for that station, command-wide dispatchers, and tenant administrators receive an in-app notification. SMS and email are recorded as not configured. No message is marked sent.
7. An audit row is written. A delayed escalation job is queued for the tenant's `escalation_minutes` (seeded at 5).
8. If the incident is still `reported` or `acknowledged` when the job runs, status becomes `escalated` and the staff are notified again.

Severity is chosen by the server from the category. Crime, fire, and SOS are critical. Medical and accident are high. Other is medium. A client cannot downgrade a crime report.

## Dispatch workflow

Allowed status moves live in `packages/shared` and are tested:

```text
reported      -> acknowledged, cancelled, escalated
acknowledged  -> dispatched, cancelled, escalated
dispatched    -> en_route, cancelled, escalated
en_route      -> on_scene, cancelled
on_scene      -> resolved, escalated
escalated     -> acknowledged, dispatched, cancelled
resolved      -> terminal
cancelled     -> terminal
```

Assignment is a separate action. A dispatcher can assign an available unit in the same tenant while the incident is `reported`, `acknowledged`, or `escalated`. That action sets the incident to `dispatched`, writes status history, creates `IncidentAssignment`, and marks the unit `dispatched`. The first active officer linked to the unit is stored on the assignment and notified.

Officers move their assigned incident through `en_route`, `on_scene`, and `resolved`. Those moves update the unit status. Resolve and cancel complete or cancel open assignments and return the unit to `available` when it has no other open assignment.

Citizens can cancel only their own incident, and only while it is `reported`.

## GPS tracking workflow

- The SOS request writes the first `CitizenLocationUpdate` and the incident geography.
- The tracking page, or a signed-in citizen who owns the incident, can post later fixes while the incident is not resolved or cancelled.
- Each fix appends a location row and moves the incident point. The websocket event carries the incident id and status, not the phone number. Clients refetch the record.
- Officers post unit locations with `POST /api/units/:id/location`. An officer can update only their own unit unless they also have unit-management permission. The unit geography and `last_location_at` are updated, and the tenant map room receives `unit.location`.

Nearest-station search is:

```sql
ORDER BY geom::geometry <-> ST_SetSRID(ST_MakePoint(lng, lat), 4326)
```

Distance in metres uses `ST_Distance` on geography. The GiST index supports the nearest-neighbour ordering.

## WebSocket events

Clients connect to `/ws` and must send `auth` with an access token, or `track` with a tracking token, within 8 seconds.

Rooms:

- `user:{userId}` for that person's notifications
- `tenant:{tenantId}` for staff in the command
- `platform` for platform administrators
- `incident:{incidentId}` for a tracking token

Events:

| Event | Purpose |
| --- | --- |
| `incident.created` | New SOS. Payload is id, tenant, status, reference. |
| `incident.updated` | Status, assignment, or citizen location changed. |
| `unit.location` | Unit coordinates changed. |
| `unit.updated` | Unit status changed. |
| `notification.created` | In-app notification created for one user. |

The operations UI invalidates TanStack Query caches when those events arrive and also polls, so a dropped socket does not freeze the board. The tracking page does the same with its token.

## Security model

- Tenant isolation is enforced in the query, not by filtering a shared response in the browser.
- Access tokens are bearer tokens in memory. Refresh tokens are hashed at rest and are HttpOnly cookies.
- Login and SOS routes have stricter rate limits than the global limit.
- Unknown errors return a request id and no stack trace. Validation errors return field messages.
- Audit writes record actor, tenant, action, and entity. Failed audit writes are logged and do not block an emergency create.
- CSV cells that start with `=`, `+`, `-`, or `@` are prefixed so spreadsheet applications do not treat an export as a formula.
- Secrets are read from the environment. The web bundle does not receive database, Redis, or JWT secrets. `GET /api/public/config` returns only the product name, simulation flag, and integration status.
- `.env.example` contains development placeholders. The seed will not run in production.
- The authorized command adapter is a function that throws `INTEGRATION_NOT_CONFIGURED`. Simulation reads local stations. Nothing in the codebase returns a fake police-system success.

Citizen responses repeat that the deployment is a simulation. The tracking page states that no live police unit has been contacted.

## Development phases

Completed in this foundation:

- Monorepo, Docker Compose, Nginx gateway, environment template, health and readiness checks
- Schema for the entities above, including PostGIS points
- Auth, RBAC, tenant scoping, audit, in-app notifications
- Citizen SOS, tracking, and emergency contacts
- Dispatch board, live map, assignment, officer progress, unit location
- Station, unit, user, and tenant administration
- Escalation job, analytics summary, monitoring, CSV export
- Tests for tenant scope, permissions, transitions, phone normalization, Argon2id, tokens, CSV safety, and the command-integration boundary

Next, in order:

1. Hardening: integration tests against PostGIS, refresh-reuse tests, station-scoped audit views, password reset, and account recovery.
2. Richer operations: multi-unit assignment, officer decline, command-wide queues, and saved map filters.
3. Notification providers: a real SMS or email adapter behind the existing channel field, still recorded as delivered only after the provider accepts the message.
4. Analytics: time-to-dispatch, station workload, and export of the summary itself.
5. Authorized command integration: an explicit adapter, credentials outside the repo, and a written agreement on which system is the source of truth. Until that adapter is implemented and configured, `SIMULATION_MODE` stays on and live SOS stays disabled.
6. Production hosting: TLS, managed Postgres with PostGIS, managed Redis, separate worker process, backups, and log shipping.

Native mobile applications are out of scope. The citizen flow is the mobile browser.
