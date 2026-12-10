const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');

const { encrypt, decrypt } = require('../src/utils/crypto');
const { getRetryDelay, MAX_DELAY_MS } = require('../src/utils/retry');
const { toLinkedInError } = require('../src/services/linkedin');
const { hashContent, validatePostInput } = require('../src/services/posts');

const key = crypto.randomBytes(32).toString('hex');

test('token encryption round trip', () => {
  const token = 'AQX-some-linkedin-token';
  const enc = encrypt(token, key);
  assert.notStrictEqual(enc, token);
  assert.strictEqual(decrypt(enc, key), token);
});

test('tampered ciphertext is rejected', () => {
  const enc = encrypt('secret', key);
  const parts = enc.split(':');
  parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith('00') ? '11' : '00');
  assert.throws(() => decrypt(parts.join(':'), key));
});

test('retry delay grows with each attempt and is capped', () => {
  const base = 1000;
  const d1 = getRetryDelay(1, base);
  const d2 = getRetryDelay(2, base);
  const d3 = getRetryDelay(3, base);
  assert.ok(d1 >= 1000 && d1 < 1200);
  assert.ok(d2 >= 2000 && d2 < 2200);
  assert.ok(d3 >= 4000 && d3 < 4200);
  assert.strictEqual(getRetryDelay(50, base), MAX_DELAY_MS);
});

test('linkedin errors are classified as retryable or not', () => {
  const resp = (status, message) => ({ response: { status, data: { message } } });

  assert.strictEqual(toLinkedInError(resp(500, 'boom')).retryable, true);
  assert.strictEqual(toLinkedInError(resp(503, 'unavailable')).retryable, true);
  assert.strictEqual(toLinkedInError(resp(429, 'slow down')).retryable, true);
  assert.strictEqual(toLinkedInError({ code: 'ECONNRESET', message: 'socket hang up' }).retryable, true);

  assert.strictEqual(toLinkedInError(resp(400, 'bad request')).retryable, false);
  assert.strictEqual(toLinkedInError(resp(401, 'expired')).retryable, false);

  const dup = toLinkedInError(resp(422, 'Content is a duplicate of urn:li:share:7001'));
  assert.strictEqual(dup.retryable, false);
  assert.strictEqual(dup.duplicateUrn, 'urn:li:share:7001');
});

test('content hash ignores case and extra whitespace', () => {
  assert.strictEqual(hashContent('Hello   World\n'), hashContent('hello world'));
  assert.notStrictEqual(hashContent('hello world'), hashContent('hello world!'));
});

test('post validation', () => {
  const future = new Date(Date.now() + 3600 * 1000).toISOString();
  const base = { accountId: 1, content: 'hi', scheduledAt: future, idempotencyKey: 'abc' };

  assert.ok(validatePostInput(base) instanceof Date);
  assert.throws(() => validatePostInput({ ...base, content: '   ' }), /content is required/);
  assert.throws(() => validatePostInput({ ...base, content: 'x'.repeat(3001) }), /longer than/);
  assert.throws(() => validatePostInput({ ...base, scheduledAt: 'not a date' }), /valid date/);
  assert.throws(() => validatePostInput({ ...base, scheduledAt: '2020-01-01T00:00:00Z' }), /future/);
  assert.throws(() => validatePostInput({ ...base, idempotencyKey: '' }), /idempotencyKey/);
});
