const express = require('express');
const router = express.Router();
const billing = require('../controllers/billingController');
const Notification = require('../models/Notification');
const ApiResponse = require('../utils/apiResponse');
const wrap = require('../utils/wrap');
const { publicConfig } = require('../config/features');
const { authenticate } = require('../middleware/auth');
const { lightLimiter } = require('../middleware/rateLimiter');

router.get('/config', lightLimiter, (req, res) => ApiResponse.success(res, publicConfig(), 'Config'));

router.get('/notifications', lightLimiter, authenticate, wrap(async (req, res) => {
  const [items, unread] = await Promise.all([
    Notification.find({ user: req.user._id }).sort({ updatedAt: -1 }).limit(20).lean(),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ]);
  return ApiResponse.success(res, { items, unread }, 'Notifications fetched');
}));
router.post('/notifications/read', authenticate, wrap(async (req, res) => {
  await Notification.updateMany({ user: req.user._id, read: false }, { $set: { read: true } }, { timestamps: false });
  return ApiResponse.success(res, null, 'Marked as read');
}));

router.post('/billing/webhook', billing.webhook);
router.post('/billing/order', authenticate, billing.createOrder);
router.post('/billing/verify', authenticate, billing.verifyPayment);

module.exports = router;
