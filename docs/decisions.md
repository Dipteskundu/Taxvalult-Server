# TaxVault Build Decisions and Environment Configuration

## Overview
This document records the confirmed build decisions and environment configuration for TaxVault Phase 0 implementation. All decisions are made in accordance with the SRS requirements and free-tier constraints.

## Technology Stack Decisions

| Component | Decision | Version/Details | Rationale |
|-----------|----------|-----------------|-----------|
| **Runtime** | Node.js LTS | 20.x (pinned in `.nvmrc` and `package.json#engines`) | Long-term support, matches free hosting requirements |
| **Language** | TypeScript | 5.5+ | Type safety, required by SRS |
| **Framework** | Express.js | 4.19+ | Lightweight, standard for REST APIs |
| **ORM** | Prisma | 5.17+ | Type-safe database access, migration management |
| **Database** | Neon PostgreSQL Free | PostgreSQL 16+ with pgvector | ACID, RLS, vector search in one DB |
| **Vector Dimension** | 768 | Fixed by `embedding-001` model | Required by pgvector schema |
| **Embedding Model** | Google `embedding-001` | 768 dimensions | Free tier via Google AI Studio API |
| **LLM (Primary)** | Gemini 1.5 Flash | 1M token context | Free tier, good quality/speed balance |
| **LLM (Bulk)** | Gemini 1.5 Flash-8B | Cost-effective for classification | Free tier |
| **Object Storage** | Backblaze B2 | S3-compatible, 10 GB free | Private bucket, application-level encryption |
| **File Encryption** | AES-256-GCM | Application-level before upload | Defense in depth |
| **Job Queue** | pg-boss | PostgreSQL-backed, 9.x | No separate Redis needed, uses existing DB |
| **Email** | Brevo Free | 300 emails/day via API | Transactional email, generous free tier |
| **Backend Hosting** | Render Free Web Service | Native Node.js, auto-deploy from Git | Free tier, health checks, custom start command |
| **Frontend Hosting** | Vercel Free | Next.js native, preview deployments | Optimal for Next.js |
| **Bangla Support** | English-only for MVP | Deferred to Phase 8 | Simpler embeddings, better quality |

## Free-Tier Limits and Constraints

| Service | Free Limit | Mitigation |
|---------|------------|------------|
| **Neon PostgreSQL** | 1 GB storage, 100 CU-hours/month, 5 GB egress | Scheduled pg_dump to B2 (6-hr restore window) |
| **Neon Idle** | Scales to zero after 5 min inactivity | `/health` wake-up call from login page; keep-alive ping |
| **Backblaze B2** | 10 GB storage, 3x avg stored/month free egress | Lifecycle rules for old versions |
| **Gemini API** | RPM/TPM caps, HTTP 429 on limit | Queue with retry/backoff; cache repeated queries |
| **Render** | Sleeps after 15 min idle | Keep-alive cron (GitHub Actions) before demos |
| **Brevo** | 300 emails/day | Sufficient for MVP verification/invites |

## Environment Variables

See `.env.example` for complete list. Key variables:

### Required for Backend Startup
- `NODE_ENV` - `development` | `production`
- `PORT` - Server port (default 3001)
- `FRONTEND_ORIGIN` - CORS origin (e.g., `http://localhost:3000`)
- `DATABASE_URL` - Neon pooled connection string
- `DATABASE_URL_DIRECT` - Neon direct connection for migrations
- `JWT_ACCESS_SECRET` - Min 32 chars, `openssl rand -base64 32`
- `JWT_REFRESH_SECRET` - Min 32 chars, different from access secret
- `B2_ENDPOINT`, `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET` - B2 credentials
- `FILE_ENCRYPTION_KEY` - 32-byte base64 for AES-256-GCM
- `GEMINI_API_KEY` - Google AI Studio API key
- `BREVO_API_KEY` - Brevo API key
- `EMAIL_FROM` - Verified sender email

### Optional
- `RUN_WORKER` - Set `true` to run pg-boss worker in API process (MVP)
- `LOG_LEVEL` - `debug` | `info` | `warn` | `error`

## Unresolved Appendix C Items (Deferred)

| Item | Status | Target Phase |
|------|--------|--------------|
| Brand/logo direction | Pending | Phase 1 (Design System) |
| Read-only synthetic demo account (FR-WEB-14) | Pending | Phase 1 (Public Auth) |
| Full OpenAPI/Swagger UI | Pending | Phase 8 (DEP-03) |
| Backend hosting final choice | **Resolved: Render** | Phase 0 |
| Email provider final choice | **Resolved: Brevo** | Phase 0 |

## Wake-Up Strategy

1. **Frontend Login Page**: Calls `GET /api/v1/health` on mount; shows "Waking up..." progress if >2s
2. **Keep-Alive**: GitHub Actions cron every 10 minutes pings `/health` before scheduled demos
3. **Database**: Neon scales to zero after 5 min; first query triggers wake-up (0.3-2s)
4. **Backend**: Render sleeps after 15 min; first request triggers wake-up (30-60s)

## Security Notes

- All secrets in environment variables only
- `.env` never committed (in `.gitignore`)
- `.env.example` committed with placeholder values
- Application-level file encryption (AES-256-GCM) before B2 upload
- JWT access tokens short-lived (15 min), refresh tokens in HttpOnly cookies
- CORS restricted to `FRONTEND_ORIGIN` only (no wildcard)
- Helmet security headers enabled
- Rate limiting on auth endpoints

## Data Governance

- **Synthetic data only** while free-tier LLM is active
- No real taxpayer, company, or personal records in any environment
- Demo mode UI clearly states synthetic-data limits
- Document retention/export/deletion policies documented for Phase 7

## Migration Path

- Prisma migrations versioned in `prisma/migrations/`
- Backward-compatible migrations for rollback (DEP-09)
- Vector dimension (768) fixed until embedding model change requires re-embedding
- Model/prompt/embedding versions recorded for evaluation