const db = require('../db');
const config = require('../config');
const { encrypt, decrypt } = require('../utils/crypto');

const PUBLIC_COLUMNS = 'id, linkedin_member_id, name, email, picture_url, token_expires_at, created_at';

async function upsertAccount({ profile, token }) {
  const key = config.tokenEncryptionKey;
  const expiresAt = new Date(Date.now() + token.expires_in * 1000);

  const { rows } = await db.query(
    `INSERT INTO linkedin_accounts
       (linkedin_member_id, name, email, picture_url, access_token_enc, refresh_token_enc, token_expires_at, scopes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (linkedin_member_id) DO UPDATE SET
       name = EXCLUDED.name,
       email = EXCLUDED.email,
       picture_url = EXCLUDED.picture_url,
       access_token_enc = EXCLUDED.access_token_enc,
       refresh_token_enc = COALESCE(EXCLUDED.refresh_token_enc, linkedin_accounts.refresh_token_enc),
       token_expires_at = EXCLUDED.token_expires_at,
       scopes = EXCLUDED.scopes,
       updated_at = NOW()
     RETURNING ${PUBLIC_COLUMNS}`,
    [
      profile.sub,
      profile.name || null,
      profile.email || null,
      profile.picture || null,
      encrypt(token.access_token, key),
      token.refresh_token ? encrypt(token.refresh_token, key) : null,
      expiresAt,
      token.scope || config.linkedin.scopes.join(' '),
    ]
  );
  return rows[0];
}

async function listAccounts() {
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS} FROM linkedin_accounts ORDER BY created_at DESC`
  );
  return rows;
}

async function getAccount(id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM linkedin_accounts WHERE id = $1`, [id]);
  return rows[0] || null;
}

// Only the worker should call this - it's the one place the token gets decrypted
async function getAccessToken(accountId) {
  const { rows } = await db.query(
    'SELECT linkedin_member_id, access_token_enc, token_expires_at FROM linkedin_accounts WHERE id = $1',
    [accountId]
  );
  if (!rows.length) return null;

  const row = rows[0];
  return {
    memberId: row.linkedin_member_id,
    accessToken: decrypt(row.access_token_enc, config.tokenEncryptionKey),
    expiresAt: row.token_expires_at,
  };
}

async function deleteAccount(id) {
  const { rowCount } = await db.query('DELETE FROM linkedin_accounts WHERE id = $1', [id]);
  return rowCount > 0;
}

module.exports = { upsertAccount, listAccounts, getAccount, getAccessToken, deleteAccount };
