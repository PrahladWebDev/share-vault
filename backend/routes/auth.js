const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { authLimiter, codeLimiter, emailLimiter } = require('../middleware/rateLimiter');

router.post('/register', authLimiter, registerValidation, register);
router.post('/login', authLimiter, loginValidation, login);
router.post('/login/2fa', authLimiter, codeLimiter, loginTwoFactor);
router.post('/google', authLimiter, googleLogin);
router.post('/verify-email', authLimiter, verifyEmail);
router.post('/logout', authenticate, logout);
router.post('/refresh-token', refreshToken);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);
router.put('/change-password', authenticate, changePassword);
router.get('/me', authenticate, getMe);
router.patch('/me', authenticate, updatePreferences);
router.post('/google/connect', authenticate, googleConnect);
router.post('/resend-verification', authenticate, emailLimiter, resendVerification);
router.post('/2fa/setup', authenticate, setupTwoFactor);
router.post('/2fa/enable', authenticate, codeLimiter, enableTwoFactor);
router.post('/2fa/disable', authenticate, codeLimiter, disableTwoFactor);
router.get('/sessions', authenticate, getSessions);
router.delete('/sessions/others', authenticate, revokeOtherSessions);
router.delete('/sessions/:id', authenticate, revokeSession);

module.exports = router;
