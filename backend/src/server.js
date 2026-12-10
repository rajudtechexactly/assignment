const app = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const { pool } = require('./db');

const server = app.listen(config.port, () => {
  logger.info(`API listening on http://localhost:${config.port}`);
});

function shutdown(signal) {
  logger.info(`${signal} received, shutting down API`);
  server.close(() => pool.end().then(() => process.exit(0)));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
