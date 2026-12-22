const FileRequest = require('../models/FileRequest');
const User = require('../models/User');
const fileService = require('../services/fileService');
const { notify } = require('../services/notificationService');
const ApiResponse = require('../utils/apiResponse');
const wrap = require('../utils/wrap');
const { removeTempFile } = require('../utils/tempFiles');
const { generateShareToken } = require('../utils/tokenGenerator');
const { limitsFor } = require('../config/features');
const { httpError } = require('../utils/text');

const DAY = 24 * 60 * 60 * 1000;
const urlOf = (r) => `${process.env.FRONTEND_URL}/r/${r.token}`;

const createRequest = wrap(async (req, res) => {
  const title = String(req.body.title || '').trim();
  const days = Number(req.body.days) || 7;
  const maxFiles = Number(req.body.maxFiles) || 10;
  if (!title || title.length > 100) return ApiResponse.badRequest(res, 'Give the request a title (up to 100 characters)');
  if (days < 1 || days > 30) return ApiResponse.badRequest(res, 'A request can stay open for 1 to 30 days');
  if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 100) return ApiResponse.badRequest(res, 'Choose 1 to 100 files');
  if (req.user.role !== 'admin') {
    const open = await FileRequest.countDocuments({ owner: req.user._id, isActive: true, expiresAt: { $gt: new Date() } });
    if (open >= 10) return ApiResponse.badRequest(res, 'You can have up to 10 open requests');
  }
  const request = await FileRequest.create({
    owner: req.user._id,
    token: generateShareToken(),
    title,
    message: String(req.body.message || '').slice(0, 500),
    maxFiles,
    expiresAt: new Date(Date.now() + days * DAY),
  });
  return ApiResponse.created(res, { request, url: urlOf(request) }, 'Request link created');
});

const getMyRequests = wrap(async (req, res) => {
  const requests = await FileRequest.find({ owner: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  return ApiResponse.success(res, { requests: requests.map((r) => ({ ...r, url: urlOf(r) })) }, 'Requests fetched');
});

const closeRequest = wrap(async (req, res) => {
  await FileRequest.updateOne({ _id: req.params.id, owner: req.user._id }, { isActive: false });
  return ApiResponse.success(res, null, 'Request closed. Files you received are kept');
});

const findOpen = async (token) => {
  const request = await FileRequest.findOne({ token: String(token), isActive: true, expiresAt: { $gt: new Date() } });
  const owner = request && (await User.findById(request.owner));
  if (!owner?.isActive) throw httpError(404, 'This request link is closed or has expired');
  return { request, owner };
};

const getRequestInfo = wrap(async (req, res) => {
  const { request, owner } = await findOpen(req.params.token);
  return ApiResponse.success(
    res,
    {
      title: request.title,
      message: request.message,
      ownerName: owner.name,
      expiresAt: request.expiresAt,
      filesLeft: Math.max(0, request.maxFiles - request.receivedCount),
      maxFileSize: limitsFor(owner).maxFileSize,
    },
    'Request fetched'
  );
});

// Runs before the body is read, so a closed or full link can't be used to fill
// the disk. Hands the owner to the upload middleware for their size limit.
const openRequest = wrap(async (req, res, next) => {
  const { request, owner } = await findOpen(req.params.token);
  const { dailyRequestUploads } = limitsFor(owner);
  if (dailyRequestUploads !== null && (await fileService.countUploads(owner._id, 'request')) >= dailyRequestUploads) {
    throw httpError(429, `${owner.name} can't receive more files today. Please try again tomorrow`);
  }
  if (request.receivedCount >= request.maxFiles) throw httpError(400, 'This request already has all its files');
  req.fileRequest = request;
  req.requestOwner = owner;
  next();
});

const uploadToRequest = async (req, res, next) => {
  let claimed = false;
  try {
    if (!req.file) throw httpError(400, 'No file provided');
    const { fileRequest: request, requestOwner: owner } = req;
    const slot = await FileRequest.updateOne(
      { _id: request._id, isActive: true, receivedCount: { $lt: request.maxFiles } },
      { $inc: { receivedCount: 1 } }
    );
    if (!slot.modifiedCount) throw httpError(400, 'This request already has all its files');
    claimed = true;

    const uploaderName = String(req.body.name || '').trim().slice(0, 60) || null;
    const file = await fileService.acceptUploadedFile(
      { originalName: req.file.originalname, storedName: req.file.filename, mimeType: req.file.mimetype, size: req.file.size },
      owner,
      owner.role === 'admin' ? {} : { expiresInHours: 7 * 24 },
      { fileRequest: request._id, uploaderName }
    );
    notify(owner._id, 'request_upload', `New file for "${request.title}"`, `${uploaderName || 'Someone'} sent "${file.originalName}".`, file._id);
    return ApiResponse.created(res, { originalName: file.originalName }, 'File sent');
  } catch (err) {
    removeTempFile(req.file?.path);
    if (claimed) await FileRequest.updateOne({ _id: req.fileRequest._id }, { $inc: { receivedCount: -1 } }).catch(() => {});
    next(err);
  }
};

module.exports = { createRequest, getMyRequests, closeRequest, getRequestInfo, openRequest, uploadToRequest };
