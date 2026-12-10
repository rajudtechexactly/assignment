const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const db = require('../db');
const linkedin = require('../services/linkedin');
const accounts = require('../services/accounts');
const logger = require('../utils/logger');

const router = express.Router();

const STATE_TTL_MINUTES = 10;

function redirectToClient(res, params) {
  const qs = new URLSearchParams(params).toString();
  res.redirect(`${config.clientUrl}/?${qs}`);
}

// Step 1: send the user to LinkedIn
router.get('/linkedin', async (req, res) => {
  if (!config.linkedin.clientId || !config.linkedin.clientSecret) {
    return res.status(500).json({ error: 'LinkedIn client id/secret are not configured on the server' });
  }

  const state = crypto.randomBytes(24).toString('hex');
  await db.query('INSERT INTO oauth_states (state) VALUES ($1)', [state]);

  // cleanup old states while we're here
  await db.query(`DELETE FROM oauth_states WHERE created_at < NOW() - INTERVAL '${STATE_TTL_MINUTES} minutes'`);

  res.redirect(linkedin.getAuthorizationUrl(state));
});

// Step 2: LinkedIn redirects back here with ?code=&state=
router.get('/linkedin/callback', async (req, res) => {
  const { code, state, error, error_description: errorDescription } = req.query;

  if (error) {
    logger.warn('LinkedIn OAuth was cancelled or failed', { error, errorDescription });
    return redirectToClient(res, { auth: 'error', message: errorDescription || error });
  }

  // state must exist and is single use
  const stateResult = await db.query(
    `DELETE FROM oauth_states
      WHERE state = $1 AND created_at > NOW() - INTERVAL '${STATE_TTL_MINUTES} minutes'
      RETURNING state`,
    [state || '']
  );
  if (!code || !stateResult.rowCount) {
    logger.warn('OAuth callback with invalid or expired state');
    return redirectToClient(res, { auth: 'error', message: 'Invalid or expired OAuth state, please try again' });
  }

  try {
    const token = await linkedin.exchangeCodeForToken(code);
    const profile = await linkedin.getUserInfo(token.access_token);
    const account = await accounts.upsertAccount({ profile, token });

    logger.info('LinkedIn account connected', { accountId: account.id, memberId: account.linkedin_member_id });
    redirectToClient(res, { auth: 'success' });
  } catch (err) {
    logger.error('LinkedIn OAuth callback failed', { error: err.message, status: err.status });
    redirectToClient(res, { auth: 'error', message: 'Could not connect LinkedIn account' });
  }
});

module.exports = router;
