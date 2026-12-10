// Integration test for the worker. Needs the local postgres from .env
// (run `npm run migrate` first). LinkedIn calls are stubbed.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');

const db = require('../src/db');
const linkedin = require('../src/services/linkedin');
const accounts = require('../src/services/accounts');
const posts = require('../src/services/posts');
const { runOnce } = require('../src/worker/publisher');

const realCreatePost = linkedin.createTextPost;
let accountId;

test.before(async () => {
  const account = await accounts.upsertAccount({
    profile: { sub: 'test-member-' + crypto.randomUUID(), name: 'Test User' },
    token: { access_token: 'fake-token', expires_in: 3600 },
  });
  accountId = account.id;
});

test.after(async () => {
  linkedin.createTextPost = realCreatePost;
  await db.query('DELETE FROM linkedin_accounts WHERE id = $1', [accountId]);
  await db.pool.end();
});

async function schedulePostNow(content) {
  const { post } = await posts.createPost({
    accountId,
    content,
    scheduledAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });
  return post;
}

async function getPost(id) {
  const { rows } = await db.query('SELECT * FROM scheduled_posts WHERE id = $1', [id]);
  return rows[0];
}

async function makeDueNow(id) {
  await db.query('UPDATE scheduled_posts SET next_attempt_at = NOW() WHERE id = $1', [id]);
}

test('publishes a due post', async () => {
  linkedin.createTextPost = async () => ({ urn: 'urn:li:share:' + Date.now() });
  const post = await schedulePostNow('integration test ' + crypto.randomUUID());

  await runOnce();

  const after = await getPost(post.id);
  assert.strictEqual(after.status, 'published');
  assert.ok(after.linkedin_post_urn.startsWith('urn:li:share:'));
  assert.strictEqual(after.attempts, 1);
});

test('retries on temporary error with growing delay, then publishes once', async () => {
  let calls = 0;
  linkedin.createTextPost = async () => {
    calls++;
    if (calls < 3) {
      throw new linkedin.LinkedInError('Service Unavailable', { status: 503, retryable: true });
    }
    return { urn: 'urn:li:share:retry-' + Date.now() };
  };

  const post = await schedulePostNow('retry test ' + crypto.randomUUID());

  await runOnce();
  let row = await getPost(post.id);
  assert.strictEqual(row.status, 'scheduled');
  const firstDelay = new Date(row.next_attempt_at) - new Date(row.updated_at);

  await makeDueNow(post.id);
  await runOnce();
  row = await getPost(post.id);
  assert.strictEqual(row.status, 'scheduled');
  const secondDelay = new Date(row.next_attempt_at) - new Date(row.updated_at);
  assert.ok(secondDelay > firstDelay, 'second retry should wait longer');

  await makeDueNow(post.id);
  await runOnce();
  row = await getPost(post.id);
  assert.strictEqual(row.status, 'published');
  assert.strictEqual(row.attempts, 3);
  assert.strictEqual(calls, 3);

  // running again must not post anything new
  await makeDueNow(post.id);
  await runOnce();
  assert.strictEqual(calls, 3);

  const attempts = await db.query('SELECT * FROM post_attempts WHERE post_id = $1', [post.id]);
  assert.strictEqual(attempts.rows.length, 3);
});

test('permanent error marks post as failed without retry', async () => {
  let calls = 0;
  linkedin.createTextPost = async () => {
    calls++;
    throw new linkedin.LinkedInError('Bad request', { status: 400, retryable: false });
  };
  const post = await schedulePostNow('permanent fail ' + crypto.randomUUID());

  await runOnce();
  const row = await getPost(post.id);
  assert.strictEqual(row.status, 'failed');
  assert.strictEqual(calls, 1);
});

test('gives up after max attempts', async () => {
  linkedin.createTextPost = async () => {
    throw new linkedin.LinkedInError('Too many requests', { status: 429, retryable: true });
  };
  const post = await schedulePostNow('max attempts ' + crypto.randomUUID());

  for (let i = 0; i < post.max_attempts; i++) {
    await makeDueNow(post.id);
    await runOnce();
  }
  const row = await getPost(post.id);
  assert.strictEqual(row.status, 'failed');
  assert.strictEqual(row.attempts, post.max_attempts);
});

test('LinkedIn duplicate response is treated as published', async () => {
  linkedin.createTextPost = async () => {
    throw new linkedin.LinkedInError('Content is a duplicate of urn:li:share:999', {
      status: 422,
      duplicateUrn: 'urn:li:share:999' + Date.now(),
    });
  };
  const post = await schedulePostNow('dup test ' + crypto.randomUUID());

  await runOnce();
  const row = await getPost(post.id);
  assert.strictEqual(row.status, 'published');
});

test('same content cannot be scheduled twice for one account', async () => {
  const content = 'same content ' + crypto.randomUUID();
  await schedulePostNow(content);
  await assert.rejects(() => schedulePostNow(content), /already scheduled/);
});

test('same idempotency key returns the existing post', async () => {
  const key = crypto.randomUUID();
  const input = {
    accountId,
    content: 'idem ' + key,
    scheduledAt: new Date(Date.now() + 60000).toISOString(),
    idempotencyKey: key,
  };
  const first = await posts.createPost(input);
  const second = await posts.createPost(input);
  assert.strictEqual(first.created, true);
  assert.strictEqual(second.created, false);
  assert.strictEqual(first.post.id, second.post.id);
});
