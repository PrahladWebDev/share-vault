const mongoose = require('mongoose');
const File = require('../models/File');
const Folder = require('../models/Folder');
const fileService = require('../services/fileService');
const uploads = require('../services/uploadSessionService');
const analytics = require('../services/analyticsService');
const { sendMail } = require('../services/mailService');
const ApiResponse = require('../utils/apiResponse');
const wrap = require('../utils/wrap');
const { removeTempFile } = require('../utils/tempFiles');
const { cleanFolder, cleanTags } = require('../utils/shareOptions');
const { mailEnabled } = require('../config/features');
const { httpError } = require('../utils/text');

const shareUrlOf = (file) => (file.shareToken ? `${process.env.FRONTEND_URL}/share/${file.shareToken}` : null);

const uploadedView = (file) => ({
  file: {
    id: file._id,
    originalName: file.originalName,
    size: file.size,
    mimeType: file.mimeType,
    shareToken: file.shareToken,
    expiresAt: file.expiresAt,
    uploadedAt: file.uploadedAt,
    shareUrl: shareUrlOf(file),
    isViewable: file.isViewable,
    encrypted: file.encrypted,
    hasPassword: file.hasPassword,
    maxDownloads: file.maxDownloads,
    status: file.status,
  },
});

const parseOptions = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch (err) {
    throw httpError(400, 'Invalid options');
  }
};

// Whole-file upload in a single request (API clients; the website uses the
// resumable endpoints below).
const uploadFile = async (req, res, next) => {
  try {
    if (!req.file) return ApiResponse.badRequest(res, 'No file provided');
    await fileService.assertCanUpload(req.user);
    const file = await fileService.acceptUploadedFile(
      { originalName: req.file.originalname, storedName: req.file.filename, mimeType: req.file.mimetype, size: req.file.size },
      req.user,
      parseOptions(req.body.options)
    );
    return ApiResponse.created(res, uploadedView(file), 'File accepted, processing');
  } catch (err) {
    removeTempFile(req.file?.path);
    next(err);
  }
};

const startUpload = wrap(async (req, res) =>
  ApiResponse.created(res, await uploads.startSession(req.user, req.body), 'Upload started'));

const uploadChunk = wrap(async (req, res) => {
  await uploads.writeChunk(req.params.id, Number(req.params.index), req.user, req);
  return ApiResponse.success(res, null, 'Part received');
});

const completeUpload = wrap(async (req, res) => {
  const file = await uploads.completeSession(req.params.id, req.user, parseOptions(req.body.options));
  return ApiResponse.created(res, uploadedView(file), 'File accepted, processing');
});

const cancelUpload = wrap(async (req, res) => {
  await uploads.cancelSession(req.params.id, req.user);
  return ApiResponse.success(res, null, 'Upload cancelled');
});

const getUploadStatus = wrap(async (req, res) => {
  const file = await fileService.findOwned(req.params.id, req.user);
  return ApiResponse.success(res, {
    id: file._id,
    status: file.status,
    statusMessage: file.statusMessage,
    isViewable: file.isViewable,
    shareToken: file.shareToken,
    shareUrl: shareUrlOf(file),
  });
});

const deleteFile = wrap(async (req, res) => {
  await fileService.deleteFile(req.params.id, req.user);
  return ApiResponse.success(res, null, 'File deleted successfully');
});

const updateFile = wrap(async (req, res) => {
  const file = await fileService.updateFile(req.params.id, req.user, req.body);
  return ApiResponse.success(res, { file, shareUrl: shareUrlOf(file) }, 'File updated');
});

const bulkAction = wrap(async (req, res) => {
  const { ids, action, folder, tags } = req.body;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((id) => mongoose.isValidObjectId(id))) {
    return ApiResponse.badRequest(res, 'Select between 1 and 100 files');
  }
  const own = { _id: { $in: ids }, owner: req.user._id };

  if (action === 'delete') {
    const files = await File.find(own);
    for (const file of files) await fileService.performFileDeletion(file, 'manual_user');
    return ApiResponse.success(res, { count: files.length }, `${files.length} file(s) deleted`);
  }
  if (action === 'move') {
    const target = await cleanFolder(folder, req.user._id);
    const r = await File.updateMany(own, { folder: target });
    return ApiResponse.success(res, { count: r.matchedCount }, `${r.matchedCount} file(s) moved`);
  }
  if (action === 'tag') {
    const r = await File.updateMany(own, { $addToSet: { tags: { $each: cleanTags(tags) } } });
    return ApiResponse.success(res, { count: r.matchedCount }, `${r.matchedCount} file(s) tagged`);
  }
  return ApiResponse.badRequest(res, 'Unknown action');
});

const getMyFiles = wrap(async (req, res) => {
  const { folder, tag, sort } = req.query;
  if (folder && folder !== 'none' && !mongoose.isValidObjectId(folder)) return ApiResponse.badRequest(res, 'Invalid folder');
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(Math.max(1, parseInt(req.query.limit, 10) || 10), 50);
  const result = await fileService.getUserFiles(req.user._id, {
    page,
    limit,
    search: String(req.query.search || ''),
    folder,
    tag,
    sort: String(sort || ''),
  });
  return res.json({
    success: true,
    message: 'Files fetched',
    data: result.files,
    tags: result.tags,
    pagination: result.pagination,
  });
});

const generateShareLink = wrap(async (req, res) => {
  const shareToken = await fileService.generateNewShareLink(req.params.id, req.user);
  return ApiResponse.success(res, { shareToken, shareUrl: shareUrlOf({ shareToken }) }, 'Share link generated');
});

const getAnalytics = wrap(async (req, res) => {
  const file = await fileService.findOwned(req.params.id, req.user);
  let tz = String(req.query.tz || 'UTC');
  try {
    Intl.DateTimeFormat('en', { timeZone: tz });
  } catch (err) {
    tz = 'UTC';
  }
  return ApiResponse.success(
    res,
    {
      downloads: file.downloadCount,
      views: file.viewCount,
      maxDownloads: file.maxDownloads,
      ...(await analytics.statsFor(file._id, tz)),
    },
    'Stats fetched'
  );
});

const emailShareLink = wrap(async (req, res) => {
  if (!mailEnabled()) return ApiResponse.error(res, 'Email is not available right now', 503);
  if (!req.user.emailVerified && req.user.role !== 'admin') {
    return ApiResponse.forbidden(res, 'Verify your own email in Settings before emailing links');
  }
  const to = String(req.body.to || '').trim();
  const message = String(req.body.message || '').trim().slice(0, 500);
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(to)) return ApiResponse.badRequest(res, 'Enter one valid email address');

  const file = await fileService.findOwned(req.params.id, req.user);
  if (file.status !== 'ready') return ApiResponse.badRequest(res, 'This file is not ready yet');
  if (file.encrypted) {
    return ApiResponse.badRequest(res, 'Encrypted links hold a secret key that never reaches our server. Copy and send the link yourself');
  }
  const sent = await sendMail({
    to,
    subject: `${req.user.name} shared a file with you`,
    lines: [
      `${req.user.name} (${req.user.email}) shared "${file.originalName}" with you on ShareVault.`,
      message && `Message: ${message}`,
      file.hasPassword && 'This link needs a password. Ask the sender for it.',
      file.expiresAt && `The link expires on ${file.expiresAt.toUTCString()}.`,
    ].filter(Boolean),
    button: { label: 'Open file', url: shareUrlOf(file) },
  });
  if (!sent) return ApiResponse.error(res, 'Could not send the email. Please try again later', 503);
  return ApiResponse.success(res, null, `Link sent to ${to}`);
});

const getUserDashboard = wrap(async (req, res) =>
  ApiResponse.success(res, await fileService.getUserDashboardData(req.user), 'Dashboard data fetched'));

const checkUploadLimit = wrap(async (req, res) =>
  ApiResponse.success(res, await fileService.checkUserUploadLimit(req.user), 'Upload limit status'));

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

const folderName = (body) => {
  const name = String(body.name || '').trim();
  if (!name || name.length > 60) throw httpError(400, 'Folder name must be 1 to 60 characters');
  return name;
};
const duplicateFolder = (err) => {
  throw err.code === 11000 ? httpError(409, 'You already have a folder with that name') : err;
};

const getFolders = wrap(async (req, res) => {
  const [folders, counts] = await Promise.all([
    Folder.find({ owner: req.user._id }).collation({ locale: 'en' }).sort({ name: 1 }).lean(),
    File.aggregate([
      { $match: { owner: req.user._id, isExpired: false, folder: { $ne: null } } },
      { $group: { _id: '$folder', count: { $sum: 1 } } },
    ]),
  ]);
  const byId = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));
  return ApiResponse.success(res, { folders: folders.map((f) => ({ ...f, fileCount: byId[f._id] || 0 })) }, 'Folders fetched');
});

const createFolder = wrap(async (req, res) => {
  const name = folderName(req.body);
  if ((await Folder.countDocuments({ owner: req.user._id })) >= 100) return ApiResponse.badRequest(res, 'You can have up to 100 folders');
  const folder = await Folder.create({ owner: req.user._id, name }).catch(duplicateFolder);
  return ApiResponse.created(res, { folder }, 'Folder created');
});

const renameFolder = wrap(async (req, res) => {
  const folder = await Folder.findOneAndUpdate(
    { _id: req.params.id, owner: req.user._id },
    { name: folderName(req.body) },
    { new: true }
  ).catch(duplicateFolder);
  if (!folder) return ApiResponse.notFound(res, 'Folder not found');
  return ApiResponse.success(res, { folder }, 'Folder renamed');
});

const deleteFolder = wrap(async (req, res) => {
  const folder = await Folder.findOneAndDelete({ _id: req.params.id, owner: req.user._id });
  if (!folder) return ApiResponse.notFound(res, 'Folder not found');
  await File.updateMany({ owner: req.user._id, folder: folder._id }, { folder: null });
  return ApiResponse.success(res, null, 'Folder deleted. Its files are still in My Files');
});

module.exports = {
  uploadFile,
  startUpload,
  uploadChunk,
  completeUpload,
  cancelUpload,
  getUploadStatus,
  deleteFile,
  updateFile,
  bulkAction,
  getMyFiles,
  generateShareLink,
  getAnalytics,
  emailShareLink,
  getUserDashboard,
  checkUploadLimit,
  getFolders,
  createFolder,
  renameFolder,
  deleteFolder,
};
