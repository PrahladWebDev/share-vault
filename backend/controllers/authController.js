const { body } = require('express-validator');
const authService = require('../services/authService');
const ApiResponse = require('../utils/apiResponse');
const validate = require('../middleware/validate');
const logger = require('../utils/logger');
const User = require('../models/User');
const Session = require('../models/Session');
const { mailEnabled, googleClientId } = require('../config/features');
const { browserOf, deviceOf } = require('../services/analyticsService');

const registerValidation = [
  body('name').trim().isLength({ min: 2, max: 50 }).withMessage('Name must be 2-50 characters'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain uppercase, lowercase, and number'),
  validate,
];

const loginValidation = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
  validate,
];

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  domain: '.prahladsingh.in',
};
const setRefreshCookie = (res, token) =>
  res.cookie('refreshToken', token, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });

const metaOf = (req) => ({ userAgent: req.headers['user-agent'], ip: req.ip });

/** Replies to any successful sign-in, including "now enter your 2FA code". */
const sendSignIn = (res, result, message, status = 200) => {
  if (result.twoFactorRequired) return ApiResponse.success(res, result, 'Enter your authentication code');
  setRefreshCookie(res, result.refreshToken);
  return ApiResponse.success(res, { user: result.user, accessToken: result.accessToken }, message, status);
};

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

const isStrongPassword = (p) => typeof p === 'string' && p.length >= 8;

const register = wrap(async (req, res) => {
  const { name, email, password } = req.body;
  const result = await authService.registerUser(name, email, password, metaOf(req));
  return sendSignIn(res, result, 'Registration successful', 201);
});

const login = wrap(async (req, res) => {
  const { email, password } = req.body;
  return sendSignIn(res, await authService.loginUser(email, password, metaOf(req)), 'Login successful');
});

const loginTwoFactor = wrap(async (req, res) => {
  const { pendingToken, code } = req.body;
  return sendSignIn(res, await authService.loginSecondFactor(pendingToken, code, metaOf(req)), 'Login successful');
});

const googleLogin = wrap(async (req, res) => {
  if (!googleClientId()) return ApiResponse.notFound(res, 'Google sign-in is not available');
  return sendSignIn(res, await authService.loginWithGoogle(req.body.credential, metaOf(req)), 'Login successful');
});

const googleConnect = wrap(async (req, res) => {
  if (!googleClientId()) return ApiResponse.notFound(res, 'Google sign-in is not available');
  const user = await authService.connectGoogle(req.user._id, req.body.credential);
  return ApiResponse.success(res, { user }, 'Google account connected');
});

const logout = wrap(async (req, res) => {
  await authService.logoutUser(req.user._id, req.sessionId);
  res.clearCookie('refreshToken', cookieOptions);
  return ApiResponse.success(res, null, 'Logged out successfully');
});

const refreshToken = wrap(async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (!token) return ApiResponse.unauthorized(res, 'Refresh token required');
  const tokens = await authService.refreshAccessToken(token);
  return ApiResponse.success(res, { accessToken: tokens.accessToken }, 'Token refreshed');
});

const forgotPassword = wrap(async (req, res) => {
  const { email } = req.body;
  if (!email || typeof email !== 'string') return ApiResponse.badRequest(res, 'Email is required');

  const isDev = process.env.NODE_ENV === 'development';
  if (!mailEnabled() && !isDev) {
    return ApiResponse.error(res, 'Password reset by email is not available right now. Please contact support.', 503);
  }

  // Not awaited in production, so response time doesn't reveal whether the
  // account exists.
  const pending = authService.requestPasswordReset(email).catch((err) => {
    logger.error(`Password reset failed: ${err.message}`);
    return null;
  });
  const resetToken = isDev ? await pending : null;

  return ApiResponse.success(
    res,
    resetToken ? { resetToken } : null,
    'If an account exists with this email, a reset link has been sent'
  );
});

const resetPassword = wrap(async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) return ApiResponse.badRequest(res, 'Token and new password are required');
  if (!isStrongPassword(password)) return ApiResponse.badRequest(res, 'Password must be at least 8 characters');
  await authService.resetPassword(token, password);
  return ApiResponse.success(res, null, 'Password reset successfully');
});

const changePassword = wrap(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return ApiResponse.badRequest(res, 'Current and new password are required');
  }
  if (!isStrongPassword(newPassword)) {
    return ApiResponse.badRequest(res, 'New password must be at least 8 characters');
  }
  await authService.changePassword(req.user._id, currentPassword, newPassword);
  res.clearCookie('refreshToken', cookieOptions);
  return ApiResponse.success(res, null, 'Password changed. Please login again');
});

const verifyEmail = wrap(async (req, res) => {
  await authService.verifyEmail(req.body.token);
  return ApiResponse.success(res, null, 'Email verified');
});

const resendVerification = wrap(async (req, res) => {
  if (req.user.emailVerified) return ApiResponse.success(res, null, 'Your email is already verified');
  const sent = await authService.sendVerificationEmail(req.user);
  if (!sent) return ApiResponse.error(res, 'Could not send the email. Please try again later', 503);
  return ApiResponse.success(res, null, 'Verification email sent');
});

const setupTwoFactor = wrap(async (req, res) =>
  ApiResponse.success(res, await authService.startTwoFactor(req.user._id), 'Scan the code'));

const enableTwoFactor = wrap(async (req, res) => {
  const recoveryCodes = await authService.enableTwoFactor(req.user._id, req.body.code);
  return ApiResponse.success(res, { recoveryCodes }, 'Two-factor authentication is on');
});

const disableTwoFactor = wrap(async (req, res) => {
  await authService.disableTwoFactor(req.user._id, req.body.code);
  return ApiResponse.success(res, null, 'Two-factor authentication is off');
});

const getSessions = wrap(async (req, res) => {
  const sessions = await Session.find({ user: req.user._id, expiresAt: { $gt: new Date() } })
    .sort({ lastUsedAt: -1 })
    .lean();
  return ApiResponse.success(
    res,
    {
      sessions: sessions.map((s) => ({
        id: s._id,
        device: `${browserOf(s.userAgent)} · ${deviceOf(s.userAgent)}`,
        ip: s.ip,
        lastUsedAt: s.lastUsedAt,
        createdAt: s.createdAt,
        current: String(s._id) === String(req.sessionId),
      })),
    },
    'Sessions fetched'
  );
});

const revokeSession = wrap(async (req, res) => {
  await Session.deleteOne({ _id: req.params.id, user: req.user._id });
  return ApiResponse.success(res, null, 'Device signed out');
});

const revokeOtherSessions = wrap(async (req, res) => {
  await authService.revokeAllSessions(req.user._id, req.sessionId);
  return ApiResponse.success(res, null, 'Signed out on all other devices');
});

const updatePreferences = wrap(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (typeof req.body.emailOnDownload === 'boolean') user.emailOnDownload = req.body.emailOnDownload;
  if (typeof req.body.name === 'string') user.name = req.body.name;
  await user.save();
  return ApiResponse.success(res, { user }, 'Settings saved');
});

const getMe = async (req, res) => {
  return ApiResponse.success(res, { user: req.user }, 'Profile fetched');
};

module.exports = {
  register,
  login,
  loginTwoFactor,
  googleLogin,
  googleConnect,
  verifyEmail,
  resendVerification,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  updatePreferences,
  logout,
  refreshToken,
  forgotPassword,
  resetPassword,
  changePassword,
  getMe,
  registerValidation,
  loginValidation,
};
