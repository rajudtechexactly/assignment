const express = require('express');
const posts = require('../services/posts');
const logger = require('../utils/logger');

const router = express.Router();

const VALID_STATUSES = ['scheduled', 'processing', 'published', 'failed'];

router.get('/', async (req, res) => {
  const { status } = req.query;
  if (status && !VALID_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${VALID_STATUSES.join(', ')}` });
  }
  res.json(await posts.listPosts({ status }));
});

router.get('/:id', async (req, res) => {
  const post = await posts.getPostWithAttempts(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  res.json(post);
});

router.post('/', async (req, res) => {
  const { accountId, content, scheduledAt } = req.body;
  // header takes priority, body is a fallback for simple clients / curl
  const idempotencyKey = req.get('Idempotency-Key') || req.body.idempotencyKey;

  const { post, created } = await posts.createPost({ accountId, content, scheduledAt, idempotencyKey });

  if (created) {
    logger.info('Post scheduled', { postId: post.id, accountId: post.account_id, scheduledAt: post.scheduled_at });
  }
  res.status(created ? 201 : 200).json(post);
});

router.delete('/:id', async (req, res) => {
  const ok = await posts.cancelPost(req.params.id);
  if (!ok) {
    return res.status(409).json({ error: 'Only posts that have not been picked up yet can be cancelled' });
  }
  logger.info('Post cancelled', { postId: req.params.id });
  res.status(204).end();
});

module.exports = router;
