const crypto = require('crypto');
const db = require('../db');
const config = require('../config');

const MAX_CONTENT_LENGTH = 3000; // LinkedIn limit for post commentary

class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ValidationError';
    this.status = status;
  }
}

function hashContent(content) {
  // collapse whitespace so "hello  world" and "hello world" count as the same post
  const normalized = content.trim().replace(/\s+/g, ' ').toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function validatePostInput({ accountId, content, scheduledAt, idempotencyKey }) {
  if (!accountId) throw new ValidationError('accountId is required');
  if (!content || !content.trim()) throw new ValidationError('Post content is required');
  if (content.length > MAX_CONTENT_LENGTH) {
    throw new ValidationError(`Post content can't be longer than ${MAX_CONTENT_LENGTH} characters`);
  }
  if (!idempotencyKey || idempotencyKey.length > 64) {
    throw new ValidationError('A valid idempotencyKey is required');
  }

  const date = new Date(scheduledAt);
  if (!scheduledAt || Number.isNaN(date.getTime())) {
    throw new ValidationError('scheduledAt must be a valid date');
  }
  // small grace period for clock differences between browser and server
  if (date.getTime() < Date.now() - 60 * 1000) {
    throw new ValidationError('Scheduled time must be in the future');
  }
  return date;
}

async function createPost(input) {
  const scheduledAt = validatePostInput(input);
  const content = input.content.trim();

  // Same idempotency key = the client is retrying the same submit, just return what we have
  const existing = await db.query('SELECT * FROM scheduled_posts WHERE idempotency_key = $1', [
    input.idempotencyKey,
  ]);
  if (existing.rows.length) {
    return { post: existing.rows[0], created: false };
  }

  try {
    const { rows } = await db.query(
      `INSERT INTO scheduled_posts
         (account_id, content, content_hash, idempotency_key, scheduled_at, next_attempt_at, max_attempts)
       VALUES ($1, $2, $3, $4, $5, $5, $6)
       RETURNING *`,
      [input.accountId, content, hashContent(content), input.idempotencyKey, scheduledAt, config.worker.maxAttempts]
    );
    return { post: rows[0], created: true };
  } catch (err) {
    if (err.code === '23505') {
      // unique violation - either a parallel request with the same key or duplicate content
      if (err.constraint === 'uq_posts_account_content_active') {
        throw new ValidationError('This exact post is already scheduled or published for this account', 409);
      }
      const again = await db.query('SELECT * FROM scheduled_posts WHERE idempotency_key = $1', [
        input.idempotencyKey,
      ]);
      if (again.rows.length) return { post: again.rows[0], created: false };
    }
    if (err.code === '23503') {
      throw new ValidationError('LinkedIn account not found', 404);
    }
    throw err;
  }
}

async function listPosts({ status } = {}) {
  const params = [];
  let where = '';
  if (status) {
    params.push(status);
    where = 'WHERE p.status = $1';
  }

  const { rows } = await db.query(
    `SELECT p.id, p.account_id, p.content, p.scheduled_at, p.status, p.attempts, p.max_attempts,
            p.next_attempt_at, p.linkedin_post_urn, p.last_error, p.published_at, p.created_at,
            a.name AS account_name
       FROM scheduled_posts p
       JOIN linkedin_accounts a ON a.id = p.account_id
       ${where}
      ORDER BY p.scheduled_at DESC
      LIMIT 100`,
    params
  );
  return rows;
}

async function getPostWithAttempts(id) {
  const { rows } = await db.query('SELECT * FROM scheduled_posts WHERE id = $1', [id]);
  if (!rows.length) return null;

  const attempts = await db.query(
    'SELECT * FROM post_attempts WHERE post_id = $1 ORDER BY attempt_number',
    [id]
  );
  return { ...rows[0], attempt_log: attempts.rows };
}

// Only allow cancelling posts the worker hasn't picked up yet
async function cancelPost(id) {
  const { rowCount } = await db.query(
    "DELETE FROM scheduled_posts WHERE id = $1 AND status = 'scheduled' AND attempts = 0",
    [id]
  );
  return rowCount > 0;
}

module.exports = {
  ValidationError,
  hashContent,
  validatePostInput,
  createPost,
  listPosts,
  getPostWithAttempts,
  cancelPost,
};
