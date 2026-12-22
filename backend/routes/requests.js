const express = require('express');
const router = express.Router();
const c = require('../controllers/requestController');
const { authenticate } = require('../middleware/auth');
const { createUploadMiddleware } = require('../middleware/upload');
const { uploadLimiter } = require('../middleware/rateLimiter');

// Public: people sending files
router.get('/open/:token', c.getRequestInfo);
router.post('/open/:token/upload', uploadLimiter, c.openRequest, createUploadMiddleware, c.uploadToRequest);

// Owner
router.use(authenticate);
router.get('/', c.getMyRequests);
router.post('/', c.createRequest);
router.delete('/:id', c.closeRequest);

module.exports = router;
