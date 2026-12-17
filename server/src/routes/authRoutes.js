const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { activate, changePassword, login, logout, me } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();
const credentialRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

router.post('/login', credentialRateLimiter, login);
router.post('/activate', credentialRateLimiter, activate);
router.post('/logout', logout);
router.get('/me', requireAuth, me);
router.put('/change-password', requireAuth, changePassword);

module.exports = router;
