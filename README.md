# Partiu — Collaborative Trip, Booking & Expense Manager

**Live app:** [https://sistema-viagens-dusky.vercel.app/](https://sistema-viagens-dusky.vercel.app/)

A full-stack travel management application for organizing trips, bookings, itineraries, shopping lists, receipts, and multi-currency/miles costs — with real-time collaboration and hardened Postgres Row Level Security (RLS).

## Tech Stack

- **Frontend:** React 19, Next.js / Vinext, TypeScript
- **Backend & Database:** Supabase (Auth, PostgreSQL, Row Level Security, Private Storage), Drizzle ORM
- **Authentication:** Email/password and Google OAuth
- **Deployment:** Compatible with Vercel, Cloudflare/OpenAI Sites, and local Node.js (`>=22.13.0`)
- **Testing & Ops:** Automated test suite (auth, storage, read-only guards, backup/restore verification) + encrypted off-browser backup CLI

## Key Features

- **Trip Management:** Create, edit, soft-delete/recover, and filter trips by status and sharing state.
- **Bookings & Cost Tracking:** Categorized reservations and expenses supporting both fiat currency and loyalty miles (including cost-per-thousand miles, taxes, and free cancellation deadlines).
- **Private Attachments:** Optional receipt uploads (PDF, JPG, PNG) protected by hardened Supabase Storage policies.
- **City-by-City Itinerary:** Daily agenda with restaurants, shops, attractions, map links, notes, and automatic city suggestions derived from lodging dates.
- **Multi-Currency Shopping Lists:** Track planned purchases per trip with private images, sources, and currency summaries.
- **Role-Based Collaboration:** Invite travelers by email with `viewer` or `editor` permissions enforced via audited RPCs and Postgres RLS.
- **Encrypted Backup & Restore CLI:** Read-only, passphrase-encrypted backup and verification tooling outside the browser.

## Architecture Overview

```text
app/            # App routes, layouts, and top-level views
features/       # Modular domain slices (auth, bookings, collaboration, itinerary, shopping, trips)
components/     # Reusable UI primitives and error boundaries
lib/            # Pure utilities (finance, dates, idempotent mutations, drafts, sorting)
db/             # Drizzle schema and database helpers
supabase/       # Sequential SQL migrations with RLS & integrity hardening
tests/          # Automated unit, integration, and security/backup test suites
docs/           # MVP requirements, architectural plan, and QA matrix
```

## Local Development

Requires Node.js `>=22.13.0`.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Configure `.env.local` with your Supabase project credentials:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

## Database & Security Hardening

All schema and security migrations live in `supabase/migrations/`:

- **Initial schema & RLS (`202607260001`):** Core tables, Row Level Security policies, and private storage bucket.
- **Security & integrity hardening (`202607260002`–`202607260004`, `202608230001`–`202608230003`):** Least-privilege grants, secure RPC-based invites, profile protection, authorship/concurrency guards on edits, and strict storage attachment policies.
- **Domain extensions (`202607270001`–`202608130001`):** External booking URLs, city itineraries, multi-currency shopping lists, lodging-linked itinerary items, invite expiration, and trip period integrity.

## Verification & Testing

```bash
npm run lint
npm run typecheck
npm test
npm run build:vercel
```

`npm test` runs typechecking, production build checks, trip/booking/itinerary validations, auth & storage integration tests, and database security assertions.

## Encrypted Operational Backups

Full backups are intentionally kept out of the web UI. Using `pg_dump` and environment-only credentials, you can generate and verify an encrypted backup artifact:

```bash
export PARTIU_BACKUP_DATABASE_URL='postgresql://...'
export PARTIU_BACKUP_SUPABASE_URL='https://your-project.supabase.co'
export PARTIU_BACKUP_SERVICE_ROLE_KEY='keep-out-of-git'
export PARTIU_BACKUP_PASSPHRASE='long-passphrase-stored-outside-git'
export PARTIU_BACKUP_ALLOW_REMOTE=1

npm run backup:create -- --confirm CREATE_ENCRYPTED_BACKUP --output /secure/path/partiu.partiu-backup
npm run backup:verify -- --input /secure/path/partiu.partiu-backup
```

The CLI is strictly read-only, never overwrites existing files, and never exports passwords, hashes, sessions, or auth tokens.
