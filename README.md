# TaxVault API (`taxvault-api`)

Backend REST API for **TaxVault**, a multi-tenant tax audit evidence vault for
multinational companies in Bangladesh. Built per the TaxVault SRS (v1.1).

Phase 1 delivers authentication, role-based access control, organization user
management, the contact form, dashboard summary, audit trail and the LLM
adapter. Vault features (documents, cases, search, RAG Q&A) arrive in Phase 2.

## Stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js 22+ (pinned in `.nvmrc`) |
| Framework | Express 5, TypeScript (ESM) |
| Database | PostgreSQL (local dev / Neon in production) with Drizzle ORM |
| Auth | JWT access tokens (15 min) + httpOnly refresh cookies (rotation) |
| Validation | Zod schemas on every input |
| Logging | Pino structured logs with request ids |
| Docs | OpenAPI 3.1 + Swagger UI at `/api/docs` |
| Tests | Vitest + Supertest |

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
#    then edit .env: set DATABASE_URL (and optionally GEMINI_API_KEY)

# 3. Create schema + demo data
npm run db:migrate     # or: npm run db:seed (auto-creates schema on a fresh DB)

# 4. Develop
npm run dev            # http://localhost:4000
```

Without `DATABASE_URL` the API still boots in **degraded mode**: `/health`
reports `db: "unconfigured"` and data endpoints return a clear 503.

### Demo accounts (created by `npm run db:seed`)

| Role | Email | Password |
| --- | --- | --- |
| Org Admin | `admin@taxvault.test` | `DemoPass123!` |
| Tax Manager | `manager@taxvault.test` | `DemoPass123!` |
| Tax Analyst | `analyst@taxvault.test` | `DemoPass123!` |

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Watch-mode development server |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server (`node dist/server.js`) |
| `npm run typecheck` | TypeScript type check (no emit) |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |
| `npm test` | Vitest unit tests (integration tests run when `DATABASE_URL` is set) |
| `npm run db:generate` | Generate a new SQL migration from schema changes |
| `npm run db:migrate` | Apply pending migrations (DEP-09) |
| `npm run db:seed` | Seed the demo workspace |

## API surface

Base path: `/api/v1` · Interactive docs: `/api/docs` · Health: `/health`

| Method | Endpoint | Purpose | Access |
| --- | --- | --- | --- |
| POST | `/auth/register` | Create workspace + Org Admin | Public |
| POST | `/auth/login` | Sign in (generic errors, lockout) | Public |
| POST | `/auth/refresh` | Rotate refresh token | Refresh cookie |
| POST | `/auth/logout` | Revoke session | Public |
| GET | `/auth/me` | Current profile | Signed in |
| POST | `/auth/forgot-password` | Reset link (always 202) | Public |
| POST | `/auth/reset-password` | Set new password | Public |
| POST | `/auth/verify-email` | Confirm email | Public |
| POST | `/auth/resend-verification` | Resend link | Signed in |
| POST | `/auth/invites` | Invite a teammate | Org Admin |
| POST | `/auth/accept-invite` | Accept invitation | Public |
| POST | `/contact` | Contact form | Public (rate limited) |
| GET | `/dashboard/summary` | Counts + recent activity | Signed in |
| GET | `/users` | List members | Org Admin |
| PATCH | `/users/:id` | Change role/status | Org Admin |
| GET | `/audit-logs` | Query audit trail | Org Admin |

## Architecture

```
src/
├── config/          # zod-validated env, pino logger
├── db/              # drizzle client, schema, ensure-schema
├── middleware/      # auth (JWT), rbac, rateLimit, validate, errorHandler
├── modules/         # auth, users, contact, dashboard, audit-log, health
│   └── <module>/    #   routes -> controller -> service -> repository
├── integrations/
│   ├── email/       # adapter interface + console adapter (dev)
│   └── llm/         # adapter interface + Gemini + deterministic mock
└── utils/           # jwt, password (bcrypt), tokens, audit, errors
```

**Layering rules (SRS 3.6):** routes call controllers, controllers call
services, services call repositories; only repositories touch the database.
Every provider (email, LLM) sits behind an adapter so it can be swapped by
changing configuration.

## Security highlights

- bcrypt password hashing (cost 12), generic login errors (FR-WEB-09)
- Refresh token **rotation**; only SHA-256 hashes are stored (SRS 7.2)
- Refresh cookie: `httpOnly`, `Secure` in production, scoped to `/api/v1/auth`
- Access token held **in memory** on the client, never localStorage
- Rate limits on auth (10/15 min), register (3/h), contact (5/h)
- Account lockout after 5 failed sign-ins for 15 minutes (FR-AUTH-07)
- CORS restricted to one explicit origin, never a wildcard (DEP-04)
- Zod validation on every body and query; helmet security headers
- Append-only audit log: sign-ins, role changes, invitations, contact messages
- Tenant id attached to every protected request; all queries tenant-scoped

## Environment

See `.env.example` for the full annotated list. Required in production:
`DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FRONTEND_ORIGIN`.

## Deployment (SRS section 3.5)

Plain Node.js service, no containers:

```bash
npm ci && npm run build && npm run db:migrate && npm start
```

- Pin Node in `.nvmrc` / `engines`
- `/health` returns version + commit for smoke tests (DEP-11)
- Migrations are versioned SQL in `drizzle/`, run before each release (DEP-09)
