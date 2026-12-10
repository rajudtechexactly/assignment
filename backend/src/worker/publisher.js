const db = require('../db');
const config = require('../config');
const logger = require('../utils/logger');
const linkedin = require('../services/linkedin');
const accounts = require('../services/accounts');
const { getRetryDelay } = require('../utils/retry');

const BATCH_SIZE = 5;

// Atomically move due posts to "processing".
// FOR UPDATE SKIP LOCKED means two workers running at the same time
// will never grab the same row -> no double publishing from our side.
async function claimDuePosts() {
  const { rows } = await db.query(
    `UPDATE scheduled_posts
        SET status = 'processing',
            locked_at = NOW(),
            attempts = attempts + 1,
            updated_at = NOW()
      WHERE id IN (
        SELECT id FROM scheduled_posts
         WHERE status = 'scheduled'
           AND next_attempt_at <= NOW()
           AND linkedin_post_urn IS NULL
         ORDER BY next_attempt_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING *`,
    [BATCH_SIZE]
  );
  return rows;
}

// If the worker crashed in the middle of a publish the row stays in "processing" forever.
// Put it back in the queue. If LinkedIn did get the post before the crash, the retry
// gets a 422 duplicate and we mark it published instead of posting again.
async function recoverStalePosts() {
  const { rows } = await db.query(
    `UPDATE scheduled_posts
        SET status = 'scheduled',
            locked_at = NULL,
            next_attempt_at = NOW(),
            last_error = 'Recovered after worker interruption',
            updated_at = NOW()
      WHERE status = 'processing'
        AND locked_at < NOW() - ($1 || ' milliseconds')::interval
      RETURNING id`,
    [config.worker.staleAfterMs]
  );
  if (rows.length) {
    logger.warn('Recovered stale processing posts', { postIds: rows.map((r) => r.id) });
  }
}

async function startAttempt(post) {
  const { rows } = await db.query(
    'INSERT INTO post_attempts (post_id, attempt_number) VALUES ($1, $2) RETURNING id',
    [post.id, post.attempts]
  );
  return rows[0].id;
}

async function finishAttempt(attemptId, { success, httpStatus = null, error = null, retryable = null }) {
  await db.query(
    `UPDATE post_attempts
        SET finished_at = NOW(), success = $2, http_status = $3, error_message = $4, retryable = $5
      WHERE id = $1`,
    [attemptId, success, httpStatus, error, retryable]
  );
}

async function markPublished(post, urn, note = null) {
  await db.query(
    `UPDATE scheduled_posts
        SET status = 'published', linkedin_post_urn = $2, published_at = NOW(),
            locked_at = NULL, last_error = $3, updated_at = NOW()
      WHERE id = $1 AND status = 'processing'`,
    [post.id, urn, note]
  );
}

async function markForRetry(post, errorMessage) {
  const delay = getRetryDelay(post.attempts, config.worker.retryBaseDelay);
  const nextAttempt = new Date(Date.now() + delay);

  await db.query(
    `UPDATE scheduled_posts
        SET status = 'scheduled', next_attempt_at = $2, locked_at = NULL,
            last_error = $3, updated_at = NOW()
      WHERE id = $1 AND status = 'processing'`,
    [post.id, nextAttempt, errorMessage]
  );
  return nextAttempt;
}

async function markFailed(post, errorMessage) {
  await db.query(
    `UPDATE scheduled_posts
        SET status = 'failed', locked_at = NULL, last_error = $2, updated_at = NOW()
      WHERE id = $1 AND status = 'processing'`,
    [post.id, errorMessage]
  );
}

async function publishPost(post) {
  const log = { postId: post.id, attempt: post.attempts };
  logger.info('Publishing post', log);

  const attemptId = await startAttempt(post);

  const auth = await accounts.getAccessToken(post.account_id);
  if (!auth) {
    await finishAttempt(attemptId, { success: false, error: 'Account not found', retryable: false });
    await markFailed(post, 'LinkedIn account not found');
    return;
  }
  if (new Date(auth.expiresAt).getTime() <= Date.now()) {
    const msg = 'LinkedIn token expired, please reconnect the account';
    await finishAttempt(attemptId, { success: false, error: msg, retryable: false });
    await markFailed(post, msg);
    logger.warn('Post failed - token expired', log);
    return;
  }

  try {
    const { urn } = await linkedin.createTextPost(auth.accessToken, auth.memberId, post.content);
    await finishAttempt(attemptId, { success: true, httpStatus: 201 });
    await markPublished(post, urn);
    logger.info('Post published', { ...log, urn });
  } catch (err) {
    const status = err.status || null;

    if (err.duplicateUrn) {
      // Already on LinkedIn (most likely from an earlier attempt that timed out on our side).
      // Treat as success so we never post it a second time.
      const urn = err.duplicateUrn.startsWith('urn:') ? err.duplicateUrn : null;
      await finishAttempt(attemptId, { success: true, httpStatus: status, error: err.message, retryable: false });
      await markPublished(post, urn, 'LinkedIn reported this content as already posted');
      logger.warn('LinkedIn says post is a duplicate, marking as published', { ...log, urn });
      return;
    }

    if (status === 401) {
      err.message = 'LinkedIn rejected the token (expired or revoked), please reconnect';
    }

    await finishAttempt(attemptId, { success: false, httpStatus: status, error: err.message, retryable: !!err.retryable });

    if (err.retryable && post.attempts < post.max_attempts) {
      const nextAttempt = await markForRetry(post, err.message);
      logger.warn('Temporary LinkedIn error, will retry', { ...log, status, error: err.message, nextAttempt });
    } else {
      await markFailed(post, err.message);
      logger.error('Post failed', { ...log, status, error: err.message, retryable: !!err.retryable });
    }
  }
}

async function runOnce() {
  await recoverStalePosts();
  const due = await claimDuePosts();
  if (!due.length) return 0;

  logger.info(`Claimed ${due.length} post(s)`);
  // one by one is fine for this volume, and keeps us friendly with LinkedIn rate limits
  for (const post of due) {
    try {
      await publishPost(post);
    } catch (err) {
      // something unexpected (db down etc.) - leave it, stale recovery will pick it up later
      logger.error('Unexpected error while publishing', { postId: post.id, error: err.message, stack: err.stack });
    }
  }
  return due.length;
}

module.exports = { runOnce, publishPost, claimDuePosts, recoverStalePosts };
