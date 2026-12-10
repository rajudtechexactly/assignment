// Exponential backoff with a bit of jitter.
// attempt 1 -> ~base, attempt 2 -> ~2x base, attempt 3 -> ~4x base ...
const MAX_DELAY_MS = 60 * 60 * 1000; // never wait more than an hour

function getRetryDelay(attempt, baseDelay) {
  const exp = baseDelay * Math.pow(2, Math.max(attempt - 1, 0));
  const jitter = Math.floor(Math.random() * baseDelay * 0.2);
  return Math.min(exp + jitter, MAX_DELAY_MS);
}

module.exports = { getRetryDelay, MAX_DELAY_MS };
