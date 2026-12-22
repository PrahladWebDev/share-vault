const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Session = require('../models/Session');
const logger = require('../utils/logger');
const totp = require('../utils/totp');
const { httpError } = require('../utils/text');
const { sendMail } = require('./mailService');

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

const signAccessToken = (user, sid) =>
  jwt.sign({ id: user._id, role: user.role, sid }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
  });

const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET);
  } catch (err) {
    return null;
  }
};

/** Signs a user in on one device: creates a session and both tokens. */
const createSession = async (user, meta = {}) => {
  const sid = new mongoose.Types.ObjectId();
  const refreshToken = jwt.sign({ id: user._id, sid }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  });
  await Session.create({
    _id: sid,
    user: user._id,
    tokenHash: sha256(refreshToken),
    userAgent: String(meta.userAgent || '').slice(0, 300),
    ip: meta.ip || '',
    expiresAt: new Date(jwt.decode(refreshToken).exp * 1000),
  });
  await User.updateOne({ _id: user._id }, { lastLogin: new Date() });
  const safeUser = await User.findById(user._id);
  return { user: safeUser, accessToken: signAccessToken(user, sid), refreshToken };
};

const revokeAllSessions = async (userId, exceptSid = null) => {
  await Session.deleteMany({ user: userId, ...(exceptSid ? { _id: { $ne: exceptSid } } : {}) });
  // Sign-ins from before sessions existed kept their token on the user.
  await User.updateOne({ _id: userId }, { $unset: { refreshToken: 1 } });
};

const sendVerificationEmail = async (user) => {
  const token = crypto.randomBytes(32).toString('hex');
  await User.updateOne(
    { _id: user._id },
    { emailVerifyToken: sha256(token), emailVerifyExpires: new Date(Date.now() + 24 * 60 * 60 * 1000) }
  );
  return sendMail({
    to: user.email,
    subject: 'Verify your ShareVault email',
    lines: [`Hi ${user.name},`, 'Please confirm this is your email address. The link works for 24 hours.'],
    button: { label: 'Verify email', url: `${process.env.FRONTEND_URL}/verify-email?token=${token}` },
  });
};

const verifyEmail = async (token) => {
  const user = await User.findOneAndUpdate(
    { emailVerifyToken: sha256(String(token)), emailVerifyExpires: { $gt: new Date() } },
    { $set: { emailVerified: true }, $unset: { emailVerifyToken: 1, emailVerifyExpires: 1 } }
  );
  if (!user) throw httpError(400, 'This verification link is invalid or has expired');
};

const registerUser = async (name, email, password, meta) => {
  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) throw httpError(409, 'Email already registered');

  const user = await User.create({ name, email, password, role: 'user' });
  logger.info(`New user registered: ${email}`);
  sendVerificationEmail(user).catch((err) => logger.error(`Verification email failed: ${err.message}`));
  return createSession(user, meta);
};

/** Shared last step of every sign-in method: active check, then 2FA if enabled. */
const finishSignIn = async (user, meta) => {
  if (!user.isActive) throw httpError(403, 'Account has been deactivated');
  if (user.twoFactorEnabled) {
    // `uid`, not `id`: this must never pass as an access token.
    const pendingToken = jwt.sign({ uid: user._id, purpose: '2fa' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    return { twoFactorRequired: true, pendingToken };
  }
  logger.info(`User logged in: ${user.email}`);
  return createSession(user, meta);
};

const loginUser = async (email, password, meta) => {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (!user || !(await user.comparePassword(password))) throw httpError(401, 'Invalid email or password');
  return finishSignIn(user, meta);
};

// ---------------------------------------------------------------------------
// Two-factor authentication
// ---------------------------------------------------------------------------

/** Accepts an authenticator code (once) or a recovery code (once). */
const consumeSecondFactor = async (user, code) => {
  const step = totp.verify(user.twoFactorSecret, code);
  if (step !== null) {
    const used = await User.updateOne(
      { _id: user._id, $or: [{ twoFactorLastStep: { $lt: step } }, { twoFactorLastStep: null }] },
      { twoFactorLastStep: step }
    );
    return used.modifiedCount === 1;
  }
  const hash = sha256(String(code || '').trim().toLowerCase());
  const used = await User.updateOne({ _id: user._id, twoFactorRecovery: hash }, { $pull: { twoFactorRecovery: hash } });
  return used.modifiedCount === 1;
};

const loadTwoFactorUser = (id) =>
  User.findById(id).select('+twoFactorSecret +twoFactorLastStep +twoFactorRecovery +password');

const loginSecondFactor = async (pendingToken, code, meta) => {
  let decoded;
  try {
    decoded = jwt.verify(String(pendingToken), process.env.JWT_SECRET);
  } catch (err) {
    decoded = null;
  }
  if (decoded?.purpose !== '2fa') throw httpError(400, 'Sign-in timed out. Please start again');

  const user = await loadTwoFactorUser(decoded.uid);
  if (!user || !user.isActive || !user.twoFactorEnabled) throw httpError(400, 'Sign-in timed out. Please start again');
  if (!(await consumeSecondFactor(user, code))) throw httpError(400, 'That code is not correct');
  logger.info(`User logged in with 2FA: ${user.email}`);
  return createSession(user, meta);
};

const startTwoFactor = async (userId) => {
  const user = await loadTwoFactorUser(userId);
  if (user.twoFactorEnabled) throw httpError(400, 'Two-factor authentication is already on');
  const secret = totp.generateSecret();
  await User.updateOne({ _id: userId }, { twoFactorSecret: secret });
  return { secret, otpauthUrl: totp.otpauthUrl(secret, user.email) };
};

const enableTwoFactor = async (userId, code) => {
  const user = await loadTwoFactorUser(userId);
  if (user.twoFactorEnabled) throw httpError(400, 'Two-factor authentication is already on');
  const step = user.twoFactorSecret ? totp.verify(user.twoFactorSecret, code) : null;
  if (step === null) throw httpError(400, 'That code is not correct');
  const recoveryCodes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex'));
  await User.updateOne(
    { _id: userId },
    { twoFactorEnabled: true, twoFactorLastStep: step, twoFactorRecovery: recoveryCodes.map(sha256) }
  );
  return recoveryCodes;
};

const disableTwoFactor = async (userId, code) => {
  const user = await loadTwoFactorUser(userId);
  if (!user.twoFactorEnabled) return;
  if (!(await consumeSecondFactor(user, code))) throw httpError(400, 'That code is not correct');
  await User.updateOne(
    { _id: userId },
    { $set: { twoFactorEnabled: false, twoFactorLastStep: 0 }, $unset: { twoFactorSecret: 1, twoFactorRecovery: 1 } }
  );
};

// ---------------------------------------------------------------------------
// Google sign-in
// ---------------------------------------------------------------------------

let googleKeys = { at: 0, keys: [] };
const googleKey = async (kid) => {
  if (Date.now() - googleKeys.at > 3600000 || !googleKeys.keys.some((k) => k.kid === kid)) {
    const res = await fetch(process.env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs');
    if (!res.ok) throw httpError(502, 'Could not reach Google. Please try again');
    googleKeys = { at: Date.now(), keys: (await res.json()).keys };
  }
  const jwk = googleKeys.keys.find((k) => k.kid === kid);
  return jwk ? crypto.createPublicKey({ key: jwk, format: 'jwk' }) : null;
};

const verifyGoogleToken = async (credential) => {
  const kid = jwt.decode(String(credential || ''), { complete: true })?.header?.kid;
  const key = kid && (await googleKey(kid));
  if (!key) throw httpError(401, 'Google sign-in failed');
  try {
    const p = jwt.verify(credential, key, {
      algorithms: ['RS256'],
      audience: process.env.GOOGLE_CLIENT_ID,
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
    });
    if (!p.email || !p.email_verified) throw new Error('email not verified');
    return p;
  } catch (err) {
    throw httpError(401, 'Google sign-in failed');
  }
};

// Only accept image links that really point at Google.
const googlePhoto = (profile) => {
  try {
    const url = new URL(profile.picture);
    return url.protocol === 'https:' && url.hostname.endsWith('.googleusercontent.com') ? url.href : null;
  } catch (err) {
    return null;
  }
};

const loginWithGoogle = async (credential, meta) => {
  const profile = await verifyGoogleToken(credential);
  const email = profile.email.toLowerCase();

  let user = await User.findOne({ googleId: profile.sub });
  if (!user) {
    user = await User.findOne({ email });
    if (user && !user.emailVerified) {
      // Anyone could have registered this address without owning it, so don't
      // silently merge the two — that would leave them a working password.
      throw httpError(
        409,
        'An account with this email already exists. Sign in with your password, then connect Google in Settings'
      );
    }
    if (user) {
      await User.updateOne({ _id: user._id }, { googleId: profile.sub });
    } else {
      user = await User.create({
        name: (profile.name || email.split('@')[0]).slice(0, 50).padEnd(2, '.'),
        email,
        password: `${crypto.randomBytes(24).toString('hex')}Aa1`, // unusable until reset
        googleId: profile.sub,
        emailVerified: true,
      });
      logger.info(`New user registered with Google: ${email}`);
    }
  }
  // Refreshed on every Google sign-in, since people change their photo.
  await User.updateOne({ _id: user._id }, { avatarUrl: googlePhoto(profile) });
  return finishSignIn(user, meta);
};

const connectGoogle = async (userId, credential) => {
  const profile = await verifyGoogleToken(credential);
  if (await User.exists({ googleId: profile.sub, _id: { $ne: userId } })) {
    throw httpError(409, 'That Google account is connected to another ShareVault account');
  }
  const user = await User.findById(userId);
  user.googleId = profile.sub;
  user.avatarUrl = googlePhoto(profile);
  if (profile.email.toLowerCase() === user.email) user.emailVerified = true;
  await user.save();
  return user;
};

// ---------------------------------------------------------------------------
// Refresh / sign out / passwords
// ---------------------------------------------------------------------------

const refreshAccessToken = async (refreshToken) => {
  const decoded = verifyRefreshToken(refreshToken);
  if (!decoded) throw httpError(401, 'Invalid or expired refresh token');

  const user = await User.findById(decoded.id).select('+refreshToken');
  if (!user || !user.isActive) throw httpError(401, 'Invalid or expired refresh token');

  if (decoded.sid) {
    const session = await Session.findOneAndUpdate(
      { _id: decoded.sid, user: user._id, tokenHash: sha256(refreshToken) },
      { lastUsedAt: new Date() }
    );
    if (!session) throw httpError(401, 'You have been signed out');
  } else if (user.refreshToken !== refreshToken) {
    // Signed in before sessions existed: still honoured until it expires.
    throw httpError(401, 'Refresh token mismatch');
  }

  return { accessToken: signAccessToken(user, decoded.sid), refreshToken };
};

const logoutUser = async (userId, sid) => {
  if (sid) await Session.deleteOne({ _id: sid, user: userId });
  else await User.updateOne({ _id: userId }, { $unset: { refreshToken: 1 } });
  logger.info(`User logged out: ${userId}`);
};

const requestPasswordReset = async (email) => {
  const user = await User.findOne({ email: String(email).toLowerCase() });
  if (!user) return null; // the caller never reveals this

  const resetToken = crypto.randomBytes(32).toString('hex');
  await User.updateOne(
    { _id: user._id },
    { passwordResetToken: sha256(resetToken), passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000) }
  );
  await sendMail({
    to: user.email,
    subject: 'Reset your ShareVault password',
    lines: [
      `Hi ${user.name},`,
      'Someone asked to reset your ShareVault password. The link works for 1 hour.',
      "If this wasn't you, ignore this email and nothing will change.",
    ],
    button: { label: 'Reset password', url: `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}` },
  });
  return resetToken;
};

const resetPassword = async (token, newPassword) => {
  const user = await User.findOne({
    passwordResetToken: sha256(String(token)),
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetToken +passwordResetExpires');
  if (!user) throw httpError(400, 'Invalid or expired reset token');

  user.password = newPassword;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  user.emailVerified = true; // they could only get here from their inbox
  await user.save();
  await revokeAllSessions(user._id);

  logger.info(`Password reset for user: ${user.email}`);
  return user;
};

const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+password');
  if (!user) throw httpError(404, 'User not found');
  if (!(await user.comparePassword(currentPassword))) throw httpError(400, 'Current password is incorrect');

  user.password = newPassword;
  await user.save();
  await revokeAllSessions(userId);
  logger.info(`Password changed for user: ${userId}`);
};

module.exports = {
  registerUser,
  loginUser,
  loginSecondFactor,
  loginWithGoogle,
  connectGoogle,
  startTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  sendVerificationEmail,
  verifyEmail,
  refreshAccessToken,
  logoutUser,
  revokeAllSessions,
  requestPasswordReset,
  resetPassword,
  changePassword,
};
