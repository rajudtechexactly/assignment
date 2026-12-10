const { Pool } = require('pg');
const config = require('../config');
const logger = require('../utils/logger');

const pool = new Pool({
  ...config.db,
  max: 10,
});

pool.on('error', (err) => {
  logger.error('Unexpected postgres pool error', { error: err.message });
});

async function query(text, params) {
  return pool.query(text, params);
}

// small helper so I don't repeat BEGIN/COMMIT/ROLLBACK everywhere
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
