require('dotenv').config({ quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env variable: ${name}`);
  }
  return value;
}

const config = {
  port: parseInt(process.env.PORT, 10) || 4000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  env: process.env.NODE_ENV || 'development',

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT, 10) || 5432,
    database: required('DB_DATABASE'),
    user: required('DB_USERNAME'),
    password: process.env.DB_PASSWORD || '',
  },

  linkedin: {
    clientId: process.env.LINKEDIN_CLIENT_ID || '',
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET || '',
    redirectUri:
      process.env.LINKEDIN_REDIRECT_URI || 'http://localhost:4000/api/auth/linkedin/callback',
    scopes: ['openid', 'profile', 'w_member_social'],
  },

  tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY,

  worker: {
    pollInterval: parseInt(process.env.WORKER_POLL_INTERVAL_MS, 10) || 10000,
    maxAttempts: parseInt(process.env.MAX_PUBLISH_ATTEMPTS, 10) || 5,
    retryBaseDelay: parseInt(process.env.RETRY_BASE_DELAY_MS, 10) || 30000,
    // if a job sits in "processing" longer than this, the worker probably died
    staleAfterMs: 5 * 60 * 1000,
  },
};

module.exports = config;
