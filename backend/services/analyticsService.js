const mongoose = require('mongoose');
const DownloadEvent = require('../models/DownloadEvent');
const logger = require('../utils/logger');

let geo = null;
const countryOf = (ip) => {
  try {
    if (!geo) geo = require('geoip-country');
    const code = geo.lookup(String(ip || '').replace(/^::ffff:/, ''))?.country;
    return code ? new Intl.DisplayNames(['en'], { type: 'region' }).of(code) : 'Unknown';
  } catch (err) {
    logger.warn(`Country lookup failed: ${err.message}`);
    return 'Unknown';
  }
};

const deviceOf = (ua = '') => {
  if (/ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'Tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'Mobile';
  if (/windows|macintosh|linux|cros/i.test(ua)) return 'Desktop';
  return 'Other';
};

const browserOf = (ua = '') => {
  if (/edg\//i.test(ua)) return 'Edge';
  if (/opr\//i.test(ua)) return 'Opera';
  if (/firefox|fxios/i.test(ua)) return 'Firefox';
  if (/chrome|crios/i.test(ua)) return 'Chrome';
  if (/safari/i.test(ua)) return 'Safari';
  return 'Other';
};

const record = async (file, req, kind) => {
  const ua = req.headers['user-agent'];
  const country = countryOf(req.ip);
  try {
    await DownloadEvent.create({ file: file._id, kind, country, device: deviceOf(ua), browser: browserOf(ua) });
  } catch (err) {
    logger.error(`Download event failed: ${err.message}`);
  }
  return country;
};

const statsFor = async (fileId, tz = 'UTC') => {
  const file = new mongoose.Types.ObjectId(String(fileId));
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const group = (field) => [{ $group: { _id: `$${field}`, count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 8 }];
  const [result] = await DownloadEvent.aggregate([
    { $match: { file } },
    {
      $facet: {
        byDay: [
          { $match: { at: { $gte: since } } },
          { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$at', timezone: tz } }, count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ],
        countries: group('country'),
        devices: group('device'),
        browsers: group('browser'),
        recent: [{ $sort: { at: -1 } }, { $limit: 10 }, { $project: { _id: 0, file: 0, __v: 0 } }],
      },
    },
  ]);
  return result;
};

module.exports = { record, statsFor, deviceOf, browserOf };
