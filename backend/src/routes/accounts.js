const express = require('express');
const accounts = require('../services/accounts');
const logger = require('../utils/logger');

const router = express.Router();

router.get('/', async (req, res) => {
  const list = await accounts.listAccounts();
  // let the UI know if the token is already dead so it can ask to reconnect
  const now = Date.now();
  res.json(list.map((a) => ({ ...a, token_expired: new Date(a.token_expires_at).getTime() < now })));
});

router.delete('/:id', async (req, res) => {
  const deleted = await accounts.deleteAccount(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'Account not found' });

  logger.info('LinkedIn account disconnected', { accountId: req.params.id });
  res.status(204).end();
});

module.exports = router;
