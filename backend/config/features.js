// Every integration here is optional. If its settings are missing from .env the
// feature stays hidden in the UI and the rest of the app works as normal.
const num = (v, d) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

const mailEnabled = () => !!(process.env.SMTP_HOST && process.env.MAIL_FROM);
const googleClientId = () => process.env.GOOGLE_CLIENT_ID || null;
const proPlan = () => ({
  priceInr: num(process.env.PRO_PRICE_INR, 0),
  days: num(process.env.PRO_DAYS, 30),
  dailyUploads: num(process.env.PRO_DAILY_UPLOADS, 50),
  maxFileSize: num(process.env.PRO_MAX_FILE_SIZE, 2 * 1024 ** 3),
  maxExpiryHours: num(process.env.PRO_MAX_EXPIRY_HOURS, 30 * 24),
});
const paymentsEnabled = () =>
  !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && proPlan().priceInr > 0);

const isPro = (user) =>
  user?.plan === 'pro' && !!user.planExpiresAt && new Date(user.planExpiresAt) > new Date();

/** What this user may do. null = unlimited. An admin's per-user override beats the plan. */
const limitsFor = (user) => {
  if (user?.role === 'admin') {
    return { dailyUploads: null, maxFileSize: null, maxExpiryHours: null, dailyRequestUploads: null, plan: 'admin' };
  }
  const pro = isPro(user);
  const base = pro
    ? proPlan()
    : {
        dailyUploads: num(process.env.DAILY_UPLOAD_LIMIT, 2),
        maxFileSize: num(process.env.MAX_FILE_SIZE_USER, 524288000),
        maxExpiryHours: 7 * 24,
      };
  return {
    dailyUploads: user?.dailyUploadLimit ?? base.dailyUploads,
    maxFileSize: user?.maxFileSize ?? base.maxFileSize,
    maxExpiryHours: base.maxExpiryHours,
    dailyRequestUploads: num(process.env.DAILY_REQUEST_UPLOADS, 10) * (pro ? 5 : 1),
    plan: pro ? 'pro' : 'free',
  };
};

const publicConfig = () => ({
  mail: mailEnabled(),
  googleClientId: googleClientId(),
  pro: paymentsEnabled() ? proPlan() : null,
});

module.exports = { mailEnabled, googleClientId, proPlan, paymentsEnabled, isPro, limitsFor, publicConfig };
