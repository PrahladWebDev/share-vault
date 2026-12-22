const crypto = require('crypto');
const Payment = require('../models/Payment');
const User = require('../models/User');
const ApiResponse = require('../utils/apiResponse');
const logger = require('../utils/logger');
const wrap = require('../utils/wrap');
const { notify } = require('../services/notificationService');
const { paymentsEnabled, proPlan } = require('../config/features');

const hmacMatches = (secret, data, signature) => {
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(data).digest('hex'));
  const given = Buffer.from(String(signature || ''));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};

const createOrder = wrap(async (req, res) => {
  if (!paymentsEnabled()) return ApiResponse.notFound(res, 'Payments are not available');
  const plan = proPlan();
  const amount = Math.round(plan.priceInr * 100);
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const response = await fetch(`${process.env.RAZORPAY_API_URL || 'https://api.razorpay.com'}/v1/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({ amount, currency: 'INR', receipt: `sv_${Date.now()}`, notes: { userId: String(req.user._id) } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    logger.error(`Razorpay order failed: ${response.status} ${await response.text()}`);
    return ApiResponse.error(res, 'Could not start the payment. Please try again', 502);
  }
  const order = await response.json();
  await Payment.create({ user: req.user._id, orderId: order.id, amount, days: plan.days });
  return ApiResponse.created(res, { orderId: order.id, amount, currency: 'INR', keyId: process.env.RAZORPAY_KEY_ID }, 'Order created');
});

/** Turns Pro on for a paid order. The checkout callback and the webhook can
 *  both arrive, so only whichever flips the status first adds the days. */
const activate = async (orderId, paymentId) => {
  const payment = await Payment.findOneAndUpdate(
    { orderId: String(orderId), status: 'created' },
    { status: 'paid', paymentId: String(paymentId) }
  );
  if (!payment) return;
  const user = await User.findById(payment.user);
  if (!user) return;
  const from = Math.max(Date.now(), user.planExpiresAt ? user.planExpiresAt.getTime() : 0);
  user.plan = 'pro';
  user.planExpiresAt = new Date(from + payment.days * 24 * 60 * 60 * 1000);
  await user.save();
  logger.info(`Pro activated for ${user._id} until ${user.planExpiresAt.toISOString()}`);
  notify(user._id, 'plan', 'ShareVault Pro is active', `Thank you! Pro is on until ${user.planExpiresAt.toDateString()}.`);
};

const verifyPayment = wrap(async (req, res) => {
  if (!paymentsEnabled()) return ApiResponse.notFound(res, 'Payments are not available');
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  const own = await Payment.exists({ orderId: String(orderId), user: req.user._id });
  if (!own || !hmacMatches(process.env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`, signature)) {
    return ApiResponse.badRequest(res, 'Payment could not be verified');
  }
  await activate(orderId, paymentId);
  return ApiResponse.success(res, { user: await User.findById(req.user._id) }, 'Payment received');
});

// Covers people who close the tab right after paying.
const webhook = wrap(async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !req.rawBody || !hmacMatches(secret, req.rawBody, req.headers['x-razorpay-signature'])) {
    return ApiResponse.badRequest(res, 'Invalid signature');
  }
  const payment = req.body.payload?.payment?.entity;
  if (['payment.captured', 'order.paid'].includes(req.body.event) && payment?.order_id) {
    await activate(payment.order_id, payment.id);
  }
  return ApiResponse.success(res, null, 'ok');
});

module.exports = { createOrder, verifyPayment, webhook };
