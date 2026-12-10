-- LinkedIn scheduler schema
-- Safe to re-run (everything uses IF NOT EXISTS)

CREATE TABLE IF NOT EXISTS linkedin_accounts (
  id                  SERIAL PRIMARY KEY,
  linkedin_member_id  VARCHAR(64)  NOT NULL UNIQUE,   -- "sub" from OpenID userinfo
  name                VARCHAR(255),
  email               VARCHAR(255),
  picture_url         TEXT,
  access_token_enc    TEXT         NOT NULL,          -- AES-256-GCM, see utils/crypto.js
  refresh_token_enc   TEXT,
  token_expires_at    TIMESTAMPTZ  NOT NULL,
  scopes              TEXT,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- CSRF protection for the OAuth redirect
CREATE TABLE IF NOT EXISTS oauth_states (
  state       VARCHAR(64) PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scheduled_posts (
  id                 SERIAL PRIMARY KEY,
  account_id         INTEGER      NOT NULL REFERENCES linkedin_accounts(id) ON DELETE CASCADE,
  content            TEXT         NOT NULL,
  content_hash       CHAR(64)     NOT NULL,           -- sha256 of normalized content
  idempotency_key    VARCHAR(64)  NOT NULL UNIQUE,    -- sent by the client, blocks double submits
  scheduled_at       TIMESTAMPTZ  NOT NULL,
  status             VARCHAR(20)  NOT NULL DEFAULT 'scheduled'
                     CHECK (status IN ('scheduled', 'processing', 'published', 'failed')),
  attempts           INTEGER      NOT NULL DEFAULT 0,
  max_attempts       INTEGER      NOT NULL DEFAULT 5,
  next_attempt_at    TIMESTAMPTZ  NOT NULL,           -- = scheduled_at at first, pushed forward on retry
  locked_at          TIMESTAMPTZ,
  linkedin_post_urn  VARCHAR(255) UNIQUE,             -- set once LinkedIn accepts the post
  last_error         TEXT,
  published_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- same text can't be queued/published twice for the same account
-- (failed ones are excluded so the user can schedule it again)
CREATE UNIQUE INDEX IF NOT EXISTS uq_posts_account_content_active
  ON scheduled_posts (account_id, content_hash)
  WHERE status <> 'failed';

-- the worker query hits this one
CREATE INDEX IF NOT EXISTS idx_posts_due
  ON scheduled_posts (status, next_attempt_at);

-- one row per publish attempt, useful for debugging retries
CREATE TABLE IF NOT EXISTS post_attempts (
  id              SERIAL PRIMARY KEY,
  post_id         INTEGER     NOT NULL REFERENCES scheduled_posts(id) ON DELETE CASCADE,
  attempt_number  INTEGER     NOT NULL,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at     TIMESTAMPTZ,
  success         BOOLEAN     NOT NULL DEFAULT FALSE,
  http_status     INTEGER,
  error_message   TEXT,
  retryable       BOOLEAN
);

CREATE INDEX IF NOT EXISTS idx_attempts_post ON post_attempts (post_id);
