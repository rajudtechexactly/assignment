// Background worker - run it as a separate process: `npm run worker`
const config = require('../config');
const logger = require('../utils/logger');
const { pool } = require('../db');
const { runOnce } = require('./publisher');

let stopping = false;
let timer = null;
let currentRun = Promise.resolve();

async function tick() {
  try {
    await runOnce();
  } catch (err) {
    logger.error('Worker tick failed', { error: err.message });
  }
  // using setTimeout instead of setInterval so ticks never overlap
  if (!stopping) {
    timer = setTimeout(() => {
      currentRun = tick();
    }, config.worker.pollInterval);
  }
}

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received, waiting for current run to finish`);
  clearTimeout(timer);
  await currentRun;
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

logger.info('Worker started', { pollInterval: config.worker.pollInterval, maxAttempts: config.worker.maxAttempts });
currentRun = tick();
