const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const ApiResponse = require('../utils/apiResponse');

const createRateLimiter = (windowMs, max, message, options = {}) => {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      return ApiResponse.error(res, message || 'Too many requests, please try again later', 429);
    },
    ...options,
  });
};

// The upload page polls GET /api/files/:id/status while a big file is being
// scanned/stored. That polling must not eat the global per-IP budget (it used
// to: a few minutes of polling = 429 on the next upload), so it is excluded
// here and covered by its own, much higher limiter below.
const isUploadStatusPoll = (req) =>
  req.method === 'GET' && /^\/api\/files\/[^/]+\/status\/?$/.test(req.path);

// Same idea for the other high-volume calls: upload chunks, thumbnails and the
// notification bell. Each route has a limiter of its own below.
const isHighVolume = (req) =>
  isUploadStatusPoll(req) ||
  (req.method === 'PUT' && /^\/api\/files\/uploads\/[^/]+\/\d+\/?$/.test(req.path)) ||
  (req.method === 'GET' &&
    /^\/api\/(files\/share\/[^/]+\/thumb|notifications|config)\/?$/.test(req.path));

// Signed-in people are limited per account instead of per IP. The per-IP budget
// is too small for normal use of the app, and is shared by a whole office or
// mobile network.
const signedInUser = (req) => {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    return decoded.purpose ? null : decoded.id;
  } catch (err) {
    return null;
  }
};

const memberLimiter = createRateLimiter(
  15 * 60 * 1000,
  1000,
  'Too many requests, please try again in a few minutes',
  { skip: (req) => isHighVolume(req) || !signedInUser(req), keyGenerator: (req) => `user:${signedInUser(req)}` }
);

const globalLimiter = createRateLimiter(
  parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 900000,
  parseInt(process.env.RATE_LIMIT_MAX) || 100,
  'Too many requests from this IP, please try again in 15 minutes',
  { skip: (req) => isHighVolume(req) || !!signedInUser(req) }
);

const statusLimiter = createRateLimiter(
  15 * 60 * 1000,
  1000,
  'Too many status checks, please slow down and try again shortly'
);

const authLimiter = createRateLimiter(
  15 * 60 * 1000,
  10,
  'Too many authentication attempts, please try again in 15 minutes'
);

const uploadLimiter = createRateLimiter(
  60 * 60 * 1000,
  60, // per IP; the daily quota is the real limit, this only stops floods
  'Upload rate limit exceeded, please try again in 1 hour'
);

const downloadLimiter = createRateLimiter(
  15 * 60 * 1000,
  50,
  'Download rate limit exceeded, please try again in 15 minutes'
);

const MIN = 60 * 1000;
const byUser = (req) => String(req.user?._id || req.ip);

const chunkLimiter = createRateLimiter(15 * MIN, 5000, 'Too many upload requests, please slow down');
const lightLimiter = createRateLimiter(15 * MIN, 1500, 'Too many requests, please slow down');

// Guessing limits are counted per link / per account as well as per address,
// so switching IPs doesn't reset them.
const unlockLimiter = createRateLimiter(15 * MIN, 10, 'Too many wrong passwords, please try again in 15 minutes', {
  keyGenerator: (req) => `${req.ip}:${req.params.token}`,
  skipSuccessfulRequests: true,
});
const unlockLinkLimiter = createRateLimiter(15 * MIN, 100, 'Too many wrong passwords for this link, please try later', {
  keyGenerator: (req) => `link:${req.params.token}`,
  skipSuccessfulRequests: true,
});
const pendingUser = (req) => {
  try {
    return jwt.verify(String(req.body?.pendingToken), process.env.JWT_SECRET).uid;
  } catch (err) {
    return null;
  }
};
const codeLimiter = createRateLimiter(15 * MIN, 10, 'Too many wrong codes, please try again in 15 minutes', {
  keyGenerator: (req) => `code:${req.user?._id || pendingUser(req) || req.ip}`,
  skipSuccessfulRequests: true,
});

const emailLimiter = createRateLimiter(24 * 60 * MIN, 10, 'You can send 10 emails per day', { keyGenerator: byUser });
const reportLimiter = createRateLimiter(60 * MIN, 5, 'Too many reports, please try again later');

module.exports = {
  memberLimiter,
  chunkLimiter,
  lightLimiter,
  unlockLimiter,
  unlockLinkLimiter,
  codeLimiter,
  emailLimiter,
  reportLimiter,
  globalLimiter,
  statusLimiter,
  authLimiter,
  uploadLimiter,
  downloadLimiter,
};
