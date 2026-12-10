# LinkedIn Post Scheduler

A small app that connects a LinkedIn account through OAuth, stores a post with a date/time,
and publishes it automatically at that time from a background worker.

**Stack:** Node.js + Express, PostgreSQL, React + TypeScript (Vite)

## Features

- LinkedIn OAuth 2.0 (OpenID Connect + `w_member_social`) with a CSRF `state` check
- Access tokens encrypted at rest with AES-256-GCM, never returned to the browser
- Background worker that polls Postgres for due posts
- Automatic retries with exponential backoff (30s, 60s, 120s, ... plus jitter) for temporary errors (network, 429, 5xx)
- Duplicate-post protection at several levels (see below)
- Post statuses: `scheduled`, `processing`, `published`, `failed`
- A row per publish attempt in `post_attempts`, plus structured logs (winston) in `backend/logs/`
- Simple UI to connect an account, schedule a post, and watch its status and attempt history

## Architecture

```mermaid
flowchart LR
    U[User / Browser<br/>React app] -- REST /api --> A[Express API]
    U -- OAuth redirect --> L[(LinkedIn OAuth)]
    L -- callback ?code --> A
    A -- encrypted tokens,<br/>posts --> DB[(PostgreSQL)]
    W[Worker process] -- claim due posts<br/>FOR UPDATE SKIP LOCKED --> DB
    W -- POST /v2/ugcPosts --> LA[(LinkedIn API)]
    W -- status, attempts,<br/>next_attempt_at --> DB
```

The API and the worker are two separate Node processes that share the database. Postgres is the queue.
I chose that over Redis/BullMQ to keep the setup to one dependency: for a scheduler at this scale a
polling query with `SKIP LOCKED` is enough. It also means a post and its job state can never get out of sync.

## Database schema

Full DDL: [`backend/src/db/schema.sql`](backend/src/db/schema.sql)

## Setup

### Prerequisites

- Node.js 20+
- PostgreSQL 14+
- A LinkedIn developer app

### 1. LinkedIn app

1. Create an app at https://www.linkedin.com/developers/apps (it needs a LinkedIn company page).
2. Under **Products**, add **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn**.
3. Under **Auth**, add the redirect URL `http://localhost:4000/api/auth/linkedin/callback`.
4. Copy the Client ID and Client Secret.

### 2. Database

```bash
createdb ai_assignment        # or: CREATE DATABASE ai_assignment;
```

### 3. Backend

```bash
cd backend
npm install
cp .env.example .env          # then fill in DB + LinkedIn values
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # paste into TOKEN_ENCRYPTION_KEY
npm run migrate
```

Run the API and the worker in two terminals:

```bash
npm run dev        # API on http://localhost:4000
npm run worker     # background publisher
```

### 4. Frontend

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000 (proxies /api to :4000)
```

Open http://localhost:3000, click **Connect LinkedIn account**, write a post, pick a time, and watch the status change.

### Tests

```bash
cd backend
npm test
```