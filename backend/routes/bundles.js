const express = require('express');
const router = express.Router();
const c = require('../controllers/shareController');
const { authenticate } = require('../middleware/auth');
const { downloadLimiter, unlockLimiter, unlockLinkLimiter } = require('../middleware/rateLimiter');

// Public
router.get('/open/:token', c.getBundleInfo);
router.post('/open/:token/unlock', unlockLimiter, unlockLinkLimiter, c.unlockBundle);
router.get('/open/:token/zip', downloadLimiter, c.downloadBundle);

// Owner
router.use(authenticate);
router.get('/', c.getMyBundles);
router.post('/', c.createBundle);
router.delete('/:id', c.deleteBundle);

module.exports = router;
