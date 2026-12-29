const archiver = require('archiver');
const bcrypt = require('bcryptjs');
const Bundle = require('../models/Bundle');
const File = require('../models/File');
const Report = require('../models/Report');
const fileService = require('../services/fileService');
const analytics = require('../services/analyticsService');
const { notifyDownload } = require('../services/notificationService');
const ApiResponse = require('../utils/apiResponse');
const logger = require('../utils/logger');
const wrap = require('../utils/wrap');
const { minioClient, FILES_BUCKET } = require('../config/minio');
const { resolveInlineContentType } = require('../utils/viewableFiles');
const { signKey, checkKey } = require('../utils/shareAccess');
const { hashPassword } = require('../utils/shareOptions');
const { generateShareToken } = require('../utils/tokenGenerator');

// Everything here is public: visitors opening a share link.

const NOT_FOUND = 'File not found or link has expired';
const USED_UP = 'This link has reached its download limit';

const canPreview = (file, own) => file.isViewable && !file.encrypted && (own || !file.maxDownloads);

const getFileInfo = wrap(async (req, res) => {
  const file = await fileService.getFileByToken(req.params.token);
  if (!file) return ApiResponse.notFound(res, NOT_FOUND);
  // Nothing about a protected file is shown before the password, name included.
  const access = checkKey(file, req.query.k);
  if (!access.ok) return ApiResponse.success(res, { locked: true }, 'Password required');
  if (!access.own && fileService.isUsedUp(file)) return ApiResponse.error(res, USED_UP, 410);

  return ApiResponse.success(
    res,
    {
      originalName: file.originalName,
      size: file.size,
      mimeType: file.mimeType,
      downloadCount: file.downloadCount,
      downloadsLeft: file.maxDownloads ? file.maxDownloads - file.downloadCount : null,
      uploadedAt: file.uploadedAt,
      expiresAt: file.expiresAt,
      ownerName: file.owner?.name || 'Unknown',
      isViewable: canPreview(file, access.own),
      hasThumb: !!file.thumbPath && !file.maxDownloads,
      encrypted: file.encrypted,
    },
    'File info fetched'
  );
});

const unlock = (find) =>
  wrap(async (req, res) => {
    const doc = await find(req.params.token);
    if (!doc) return ApiResponse.notFound(res, NOT_FOUND);
    if (doc.passwordHash && !(await bcrypt.compare(String(req.body.password || ''), doc.passwordHash))) {
      return ApiResponse.forbidden(res, 'Wrong password');
    }
    return ApiResponse.success(res, { key: signKey(doc) }, 'Unlocked');
  });

const parseRange = (header, size) => {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null; // absent or unusual: send the whole file
  let start;
  let end;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start >= size || start > end ? { invalid: true } : { start, end };
};

const downloadFile = wrap(async (req, res) => {
  const file = await fileService.getFileByToken(req.params.token);
  if (!file) return ApiResponse.notFound(res, NOT_FOUND);
  const access = checkKey(file, req.query.k);
  if (!access.ok) return ApiResponse.forbidden(res, 'This file needs a password');
  if (!access.own && fileService.isUsedUp(file)) return ApiResponse.error(res, USED_UP, 410);

  const inline =
    ['1', 'true'].includes(String(req.query.view || '').toLowerCase()) &&
    file.isViewable &&
    !file.encrypted &&
    (access.own || !file.maxDownloads);

  // Limited links always send the whole file, so nobody can collect it in
  // pieces without using up a download.
  const limited = !!file.maxDownloads && !access.own;
  const range = limited ? null : parseRange(req.headers.range, file.size);
  // Encrypted files are only usable through the share page, so a direct link
  // hands them out as opaque data.
  const downloadName = file.encrypted ? `${file.originalName}.encrypted` : file.originalName;
  const filename = encodeURIComponent(downloadName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  const contentType = inline
    ? resolveInlineContentType(file.mimeType)
    : (!file.encrypted && file.mimeType) || 'application/octet-stream';

  res.set({
    'Content-Type': contentType,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"; filename*=UTF-8''${filename}`,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': limited ? 'none' : 'bytes',
    'Cache-Control': 'private, no-store',
  });
  if (inline) {
    // Only our own site may embed previews.
    const frame = `frame-ancestors 'self' ${process.env.FRONTEND_URL || ''}`.trim();
    res.removeHeader('X-Frame-Options');
    res.set('Content-Security-Policy', contentType === 'application/pdf' ? frame : `script-src 'none'; object-src 'none'; ${frame}`);
  }

  if (range?.invalid) {
    res.removeHeader('Content-Disposition');
    return res.status(416).set('Content-Range', `bytes */${file.size}`).end();
  }
  // Express answers HEAD through this handler too; that's a peek, not a download.
  if (req.method === 'HEAD') return res.set('Content-Length', file.size).end();

  // Seeking and resuming send follow-up range requests; count only the first.
  const firstRequest = !range || range.start === 0;
  const counts = !access.own && firstRequest;

  if (counts && !inline && !(await fileService.claimDownload(file))) {
    res.removeHeader('Content-Disposition');
    return ApiResponse.error(res, USED_UP, 410);
  }

  let stream;
  try {
    stream = range
      ? await minioClient.getPartialObject(FILES_BUCKET, file.path, range.start, range.end - range.start + 1)
      : await minioClient.getObject(FILES_BUCKET, file.path);
  } catch (err) {
    logger.error(`Object missing from MinIO: ${file.path}: ${err.message}`);
    if (counts && !inline) await File.updateOne({ _id: file._id }, { $inc: { downloadCount: -1 } });
    res.removeHeader('Content-Disposition');
    return ApiResponse.error(res, 'File not available on server', 500);
  }

  if (counts) {
    if (inline) File.updateOne({ _id: file._id }, { $inc: { viewCount: 1 } }).catch(() => {});
    analytics.record(file, req, inline ? 'view' : 'download').then((country) => {
      if (!inline) return notifyDownload({ _id: file._id, owner: file.owner?._id, originalName: file.originalName }, country);
    });
  }

  if (range) {
    res.status(206).set('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`);
    res.set('Content-Length', range.end - range.start + 1);
  } else {
    res.set('Content-Length', file.size);
  }
  stream.on('error', (err) => {
    logger.error(`Read stream error for file ${file._id}: ${err.message}`);
    res.destroy();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
});

const getThumbnail = wrap(async (req, res) => {
  const file = await fileService.getFileByToken(req.params.token);
  const access = file && checkKey(file, req.query.k);
  if (!file?.thumbPath || !access.ok || (file.maxDownloads && !access.own)) return ApiResponse.notFound(res, 'No preview');
  const stream = await minioClient.getObject(FILES_BUCKET, file.thumbPath);
  res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=3600' });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
});

const reportFile = wrap(async (req, res) => {
  const file = await fileService.getFileByToken(req.params.token);
  if (!file) return ApiResponse.notFound(res, NOT_FOUND);
  const { reason, details } = req.body;
  if (!Report.schema.path('reason').enumValues.includes(reason)) return ApiResponse.badRequest(res, 'Choose a reason');
  await Report.create({
    file: file._id,
    owner: file.owner?._id,
    fileName: file.originalName,
    shareToken: file.shareToken,
    reason,
    details: String(details || '').slice(0, 1000),
  });
  logger.warn(`File reported: ${file._id} (${reason})`);
  return ApiResponse.success(res, null, 'Thank you. Our team will review this file');
});

// ---------------------------------------------------------------------------
// Bundles: one link, several files
// ---------------------------------------------------------------------------

// A file that gained its own password, limit or encryption after being added
// drops out of the bundle, so a bundle can never bypass a file's own rules.
const bundleableQuery = () => ({
  status: 'ready',
  isExpired: false,
  encrypted: { $ne: true },
  hasPassword: { $ne: true },
  maxDownloads: null,
  $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
});

const findBundle = (token) => Bundle.findOne({ token: String(token) }).select('+passwordHash').populate('owner', 'name');
const bundleFiles = async (bundle) => {
  const files = await File.find({ _id: { $in: bundle.files }, ...bundleableQuery() });
  const order = bundle.files.map(String);
  return files.sort((a, b) => order.indexOf(String(a._id)) - order.indexOf(String(b._id)));
};
const bundleUrl = (b) => `${process.env.FRONTEND_URL}/b/${b.token}`;

const createBundle = wrap(async (req, res) => {
  const { ids, title, password } = req.body;
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 50) return ApiResponse.badRequest(res, 'Select 2 to 50 files');
  const files = await File.find({ _id: { $in: ids.map(String) }, owner: req.user._id, ...bundleableQuery() }).select('_id');
  if (files.length !== new Set(ids.map(String)).size) {
    return ApiResponse.badRequest(res, 'Files with their own password, download limit or encryption can only be shared one by one');
  }
  const passwordHash = await hashPassword(password);
  const bundle = await Bundle.create({
    owner: req.user._id,
    token: generateShareToken(),
    title: String(title || '').trim().slice(0, 100) || 'Shared files',
    files: ids,
    passwordHash,
    hasPassword: !!passwordHash,
  });
  return ApiResponse.created(res, { bundle: { _id: bundle._id, title: bundle.title }, url: bundleUrl(bundle) }, 'Link created');
});

const getMyBundles = wrap(async (req, res) => {
  const bundles = await Bundle.find({ owner: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  return ApiResponse.success(
    res,
    { bundles: bundles.map((b) => ({ ...b, files: undefined, fileCount: b.files.length, url: bundleUrl(b) })) },
    'Links fetched'
  );
});

const deleteBundle = wrap(async (req, res) => {
  await Bundle.deleteOne({ _id: req.params.id, owner: req.user._id });
  return ApiResponse.success(res, null, 'Link deleted. The files were kept');
});

const openBundle = async (req, res) => {
  const bundle = await findBundle(req.params.token);
  if (!bundle) {
    ApiResponse.notFound(res, 'This link does not exist or was deleted');
    return null;
  }
  return bundle;
};

const getBundleInfo = wrap(async (req, res) => {
  const bundle = await openBundle(req, res);
  if (!bundle) return;
  if (!checkKey(bundle, req.query.k).ok) return ApiResponse.success(res, { locked: true }, 'Password required');
  const files = await bundleFiles(bundle);
  if (!files.length) return ApiResponse.notFound(res, 'The files in this link have expired');
  return ApiResponse.success(
    res,
    {
      title: bundle.title,
      ownerName: bundle.owner?.name || 'Unknown',
      totalSize: files.reduce((sum, f) => sum + f.size, 0),
      files: files.map((f) => ({
        originalName: f.originalName,
        size: f.size,
        mimeType: f.mimeType,
        shareToken: f.shareToken,
        hasThumb: !!f.thumbPath,
        expiresAt: f.expiresAt,
      })),
    },
    'Files fetched'
  );
});

const uniqueNames = (files) => {
  const used = new Set();
  return files.map(({ originalName }) => {
    const clean = originalName.replace(/[\\/\u0000-\u001f]/g, '_').replace(/^\.+$/, '_');
    const dot = clean.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
    let name = clean;
    for (let i = 1; used.has(name.toLowerCase()); i += 1) name = `${base} (${i})${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
};

const downloadBundle = wrap(async (req, res) => {
  const bundle = await openBundle(req, res);
  if (!bundle) return;
  if (!checkKey(bundle, req.query.k).ok) return ApiResponse.forbidden(res, 'This link needs a password');
  const files = await bundleFiles(bundle);
  if (!files.length) return ApiResponse.notFound(res, 'The files in this link have expired');

  const filename = encodeURIComponent(`${bundle.title}.zip`).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  res.set({
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${filename}`,
    'Cache-Control': 'private, no-store',
  });
  if (req.method === 'HEAD') return res.end();

  const zip = archiver('zip', { store: true }); // most shared files are already compressed
  let current = null;
  let closed = false;
  res.on('close', () => {
    closed = true;
    current?.destroy();
    zip.abort();
  });
  zip.on('error', (err) => {
    logger.error(`Zip failed for bundle ${bundle._id}: ${err.message}`);
    res.destroy();
  });
  zip.pipe(res);

  await Bundle.updateOne({ _id: bundle._id }, { $inc: { downloadCount: 1 } });
  const names = uniqueNames(files);
  try {
    // One at a time, so a slow visitor doesn't hold 50 storage connections open.
    for (let i = 0; i < files.length && !closed; i += 1) {
      const file = files[i];
      current = await minioClient.getObject(FILES_BUCKET, file.path);
      await new Promise((resolve, reject) => {
        zip.once('entry', resolve);
        current.once('error', reject);
        res.once('close', resolve);
        zip.append(current, { name: names[i] });
      });
      if (closed) break;
      await fileService.claimDownload(file);
      analytics.record(file, req, 'download').then((country) => notifyDownload(file, country));
    }
    if (!closed) await zip.finalize();
  } catch (err) {
    logger.error(`Zip failed for bundle ${bundle._id}: ${err.message}`);
    res.destroy(); // a cut-off download is better than a zip that looks complete
  }
});

module.exports = {
  getFileInfo,
  unlockFile: unlock(fileService.getFileByToken),
  downloadFile,
  getThumbnail,
  reportFile,
  createBundle,
  getMyBundles,
  deleteBundle,
  getBundleInfo,
  unlockBundle: unlock(findBundle),
  downloadBundle,
};
