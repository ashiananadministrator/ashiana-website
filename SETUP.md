# Ashiana Society Zero-Trust Portal — Setup & Deployment Guide

## 1. Environment & Secrets
Copy `.env.example` to `.env.local` and populate all 32-byte (64-char hex) cryptographic secrets:
```bash
openssl rand -hex 32
```
Never prefix `WHATSAPP_*`, `JWT_*`, `CSRF_*`, `FILE_*`, `GATE_PASS_*`, `PII_*`, or `AUDIT_*` variables with `NEXT_PUBLIC_`.

## 2. Database Schema, RLS & Seed
1. Provision PostgreSQL 15+ and create a least-privilege application role `ashiana_app`:
   ```sql
   CREATE ROLE ashiana_app WITH LOGIN PASSWORD 'STRONG_PASSWORD';
   ```
2. Push the Prisma schema (using `DIRECT_URL`):
   ```bash
   npm run db:push
   ```
3. Apply Row-Level Security (`FORCE ROW LEVEL SECURITY` on all 18 tables), immutable `audit_logs` trigger, and atomic double-booking trigger:
   ```bash
   npm run db:rls
   ```
4. Enforce database-level append-only privileges for `ashiana_app`:
   ```sql
   REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM ashiana_app;
   GRANT SELECT, INSERT ON audit_logs TO ashiana_app;
   ```
5. Seed initial Ashiana CHS flats, Managing Committee, Resident, and Gate Guard accounts:
   ```bash
   npm run db:seed
   ```

## 3. Bi-Directional WhatsApp Integration
- **Outbound (`ashianasociety.com` -> WhatsApp Group):** Configure `WHATSAPP_PROVIDER` (`waha` | `evolution` | `n8n`), `WHATSAPP_GATEWAY_URL` (internal HTTPS), `WHATSAPP_API_KEY`, and `WHATSAPP_GROUP_JID`.
- **Inbound (`WhatsApp` -> `ashianasociety.com/api/webhooks/whatsapp`):** Point your WAHA / Evolution / n8n webhook to `POST https://ashianasociety.com/api/webhooks/whatsapp` signed with `X-Hub-Signature-256: sha256=<HMAC-SHA256(rawBody, WHATSAPP_WEBHOOK_SECRET)>`.
- Committee commands in WhatsApp Group (restricted to `ADMIN`, `SECRETARY`, `CHAIRMAN` phone numbers):
  - `#inprogress ASH-2026-0412 Plumber assigned`
  - `#resolve ASH-2026-0412 Gasket replaced`
  - `#reject ASH-2026-0412 Duplicate ticket`

## 4. Verification
- TypeScript strict check: `npm run typecheck`
- Security & integration unit suite: `npm test`
- Production build: `npm run build`
