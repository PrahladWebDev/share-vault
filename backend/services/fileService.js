const path = require('path');
const sharp = require('sharp');
const File = require('../models/File');
const User = require('../models/User');
const Bundle = require('../models/Bundle');
const CleanupLog = require('../models/CleanupLog');
const DownloadEvent = require('../models/DownloadEvent');
const UploadLog = require('../models/UploadLog');
const { generateShareToken } = require('../utils/tokenGenerator');
const { detectIsViewable, hasEncryptedHeader } = require('../utils/viewableFiles');
const { buildFileOptions } = require('../utils/shareOptions');
const { signKey } = require('../utils/shareAccess');
const { escapeRegex, httpError } = require('../utils/text');
const { TMP_DIR, removeTempFile } = require('../utils/tempFiles');
const { limitsFor } = require('../config/features');
const logger = require('../utils/logger');
const { minioClient, FILES_BUCKET } = require('../config/minio');
const { scanFile, isScanEnabled, isFailOpen } = require('./virusScanService');
const { releaseUserStorage } = require('../utils/storageUsage');
const queue = require('./queueService');

const DAY_MS = 24 * 60 * 60 * 1000;

const countUploads = async (userId, kind) => {
  const at = { $gte: new Date(Date.now() - DAY_MS) };
  const logged = await UploadLog.countDocuments({ user: userId, kind, at });
  if (kind !== 'upload') return logged;
  // Files uploaded before UploadLog existed (matters only for its first day).
  const stored = await File.countDocuments({ owner: userId, uploadedAt: at, isAdminFile: false, fileRequest: null });
  return Math.max(logged, stored);
};

const checkUserUploadLimit = async (user) => {
  const limits = limitsFor(user);
  const count = await countUploads(user._id, 'upload');
  const unlimited = limits.dailyUploads === null;
  return {
    count,
    limit: limits.dailyUploads,
    remaining: unlimited ? null : Math.max(0, limits.dailyUploads - count),
    limitReached: !unlimited && count >= limits.dailyUploads,
    maxFileSize: limits.maxFileSize,
    maxExpiryHours: limits.maxExpiryHours,
    plan: limits.plan,
  };
};

const assertCanUpload = async (user) => {
  const { limitReached, limit } = await checkUserUploadLimit(user);
  if (limitReached) {
    throw httpError(429, `Daily upload limit reached. You can upload ${limit} file${limit === 1 ? '' : 's'} per 24-hour period.`);
  }
};

const generateUniqueShareToken = async () => {
  let token;
  do {
    token = generateShareToken();
  } while (await File.exists({ shareToken: token }));
  return token;
};

/**
 * FAST PATH — runs inside the upload request. The bytes are already in
 * TMP_DIR/<storedName>; this only writes the DB record and queues the rest.
 * `options` are the sharing options from the upload form.
 */
const acceptUploadedFile = async (upload, owner, options = {}, extra = {}) => {
  const isAdmin = owner.role === 'admin';
  const chosen = await buildFileOptions(options, owner);
  const expiresAt = chosen.expiresAt !== undefined ? chosen.expiresAt : isAdmin ? null : new Date(Date.now() + DAY_MS);

  const file = await File.create({
    originalName: upload.originalName,
    ...chosen,
    ...extra,
    owner: owner._id,
    storedName: upload.storedName,
    path: upload.storedName, // MinIO object key (written once processing succeeds)
    mimeType: upload.mimeType || 'application/octet-stream',
    size: upload.size,
    shareToken: chosen.shareToken || (await generateUniqueShareToken()),
    expiresAt,
    isAdminFile: isAdmin,
    encrypted: options.encrypted === true || options.encrypted === 'true',
    status: 'processing',
    uploadedAt: new Date(),
  });
  await UploadLog.create({ user: owner._id, file: file._id, kind: extra.fileRequest ? 'request' : 'upload' });

  logger.info(`File accepted, queued: ${file.storedName} for user ${owner._id}, size: ${file.size}`);
  await queue.enqueue(file._id);
  return file;
};

const THUMBABLE = /^image\/(png|jpe?g|webp|gif|avif)$/i;

const createThumbnail = async (file, tmpPath) => {
  if (file.encrypted || !THUMBABLE.test(file.mimeType) || file.size > 50 * 1024 * 1024) return null;
  try {
    const buffer = await sharp(tmpPath, { limitInputPixels: 80e6 })
      .rotate()
      .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
    const key = `thumbs/${file.storedName}.webp`;
    await minioClient.putObject(FILES_BUCKET, key, buffer, buffer.length, { 'Content-Type': 'image/webp' });
    return key;
  } catch (err) {
    logger.warn(`No thumbnail for ${file.storedName}: ${err.message}`);
    return null;
  }
};

const removeObjects = async (file) => {
  // removeObject succeeds when the object is already gone, so an error here is
  // a real storage problem and the caller should try again later.
  await minioClient.removeObject(FILES_BUCKET, file.path);
  if (file.thumbPath) await minioClient.removeObject(FILES_BUCKET, file.thumbPath);
};

/**
 * SLOW PATH — run by the queue. Scans the temp file, pushes it to MinIO and
 * flips the record to 'ready'. Safe to run again for the same file.
 */
const processUploadedFile = async (fileId, { retriesLeft = 0 } = {}) => {
  const file = await File.findById(fileId);
  if (!file || file.status !== 'processing') return;

  const tmpPath = path.join(TMP_DIR, file.storedName);
  const finish = async (status, statusMessage) => {
    await File.updateOne({ _id: file._id, status: 'processing' }, { status, statusMessage });
    removeTempFile(tmpPath);
  };

  try {
    // `encrypted` comes from the client. Unless the bytes really are in our
    // encrypted format, treat the file like any other: otherwise the flag would
    // be a way to skip the virus scan.
    if (file.encrypted && !hasEncryptedHeader(tmpPath)) {
      file.encrypted = false;
      await File.updateOne({ _id: file._id }, { encrypted: false });
    }

    // Ciphertext tells a scanner nothing; the share page says it isn't scanned.
    if (isScanEnabled() && !file.encrypted) {
      try {
        const result = await scanFile(tmpPath);
        if (!result.clean) {
          logger.warn(`Infected upload rejected: "${file.originalName}" (${result.signature}) user ${file.owner}`);
          return await finish('rejected', `Contains malware (${result.signature})`);
        }
      } catch (scanErr) {
        if (!isFailOpen()) {
          logger.error(`Scan failed for "${file.originalName}", rejecting (fail-closed): ${scanErr.message}`);
          await UploadLog.deleteOne({ file: file._id }); // not the user's fault
          return await finish('failed', 'Virus scan failed — please re-upload');
        }
        logger.warn(`Scan failed for "${file.originalName}", VIRUS_SCAN_FAIL_OPEN=true — continuing unscanned`);
      }
    }

    const isViewable = !file.encrypted && detectIsViewable(tmpPath, file.mimeType);
    const thumbPath = await createThumbnail(file, tmpPath);
    await minioClient.fPutObject(FILES_BUCKET, file.path, tmpPath, { 'Content-Type': file.mimeType });

    // Conditional, so a duplicate run can't count the storage twice.
    const updated = await File.findOneAndUpdate(
      { _id: file._id, status: 'processing' },
      { status: 'ready', isViewable, thumbPath }
    );
    removeTempFile(tmpPath);
    if (!updated) {
      if (!(await File.exists({ _id: file._id }))) {
        // Deleted while it was being stored: don't leave an orphan in MinIO.
        await removeObjects({ path: file.path, thumbPath }).catch(() => {});
      }
      return;
    }
    await User.updateOne({ _id: file.owner }, { $inc: { usedStorage: file.size } });
    logger.info(`File ready in MinIO: ${file.storedName} (user ${file.owner})`);
  } catch (err) {
    logger.error(`Processing failed for "${file.originalName}": ${err.message}`);
    if (retriesLeft > 0) throw err; // the queue will run it again
    await UploadLog.deleteOne({ file: file._id }).catch(() => {});
    await finish('failed', 'Storage error — please re-upload').catch(() => {});
  }
};

const findOwned = async (fileId, user) => {
  const query = user.role === 'admin' ? { _id: fileId } : { _id: fileId, owner: user._id };
  const file = await File.findOne(query).select('+passwordHash');
  if (!file) throw httpError(404, 'File not found');
  return file;
};

const SORTS = {
  newest: { uploadedAt: -1 },
  oldest: { uploadedAt: 1 },
  name: { originalName: 1 },
  largest: { size: -1 },
  downloads: { downloadCount: -1 },
  expiring: { expiresAt: 1 },
};

const getUserFiles = async (userId, { page = 1, limit = 10, search = '', folder, tag, sort } = {}) => {
  const query = { owner: userId, isExpired: false };
  if (search) query.originalName = { $regex: escapeRegex(search), $options: 'i' };
  if (folder === 'none') query.folder = null;
  else if (folder) query.folder = String(folder);
  if (tag) query.tags = String(tag);

  const skip = (page - 1) * limit;
  const [files, total, tags] = await Promise.all([
    File.find(query)
      .select('+passwordHash')
      .collation({ locale: 'en' })
      .sort({ ...(SORTS[sort] || SORTS.newest), _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    File.countDocuments(query),
    File.distinct('tags', { owner: userId, isExpired: false }),
  ]);

  return {
    // ownerKey lets the owner see their own thumbnails and protected files
    files: files.map(({ passwordHash, path: _path, storedName, thumbPath, ...f }) => ({
      ...f,
      hasThumb: !!thumbPath,
      ownerKey: signKey({ _id: f._id, passwordHash }, { own: true }),
    })),
    tags,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
};

const updateFile = async (fileId, user, input) => {
  const file = await findOwned(fileId, user);
  if (file.isExpired || file.hasExpired()) throw httpError(410, 'File has expired');
  // Folders and limits belong to the file's owner, not the admin editing it.
  const owner = String(file.owner) === String(user._id) ? user : await User.findById(file.owner);
  const set = await buildFileOptions(input, owner || user, file);
  try {
    return await File.findByIdAndUpdate(file._id, { $set: set }, { new: true });
  } catch (err) {
    if (err.code === 11000) throw httpError(409, 'That link name is already taken');
    throw err;
  }
};

const getFileByToken = async (shareToken) => {
  const file = await File.findOne({ shareToken: String(shareToken), isExpired: false, status: 'ready' })
    .select('+passwordHash')
    .populate('owner', 'name');
  if (!file || file.hasExpired()) return null; // cleanup deletes expired files
  return file;
};

const isUsedUp = (file) => file.maxDownloads !== null && file.downloadCount >= file.maxDownloads;

/** Atomically takes one download. Returns false if the limit is already used up. */
const claimDownload = async (file) => {
  const claimed = await File.updateOne(
    {
      _id: file._id,
      $or: [{ maxDownloads: null }, { $expr: { $lt: ['$downloadCount', '$maxDownloads'] } }],
    },
    { $inc: { downloadCount: 1 }, $set: { lastDownloadAt: new Date() } }
  );
  return claimed.modifiedCount === 1;
};

const deleteFile = async (fileId, user) => {
  const file = await findOwned(fileId, user);
  const own = String(file.owner) === String(user._id);
  await performFileDeletion(file, own ? 'manual_user' : 'manual_admin');
  logger.info(`File deleted: ${file.storedName} by ${user.role} ${user._id}`);
  return file;
};

const performFileDeletion = async (file, reason) => {
  let status = 'success';
  try {
    await removeObjects(file);
  } catch (err) {
    logger.error(`Failed to delete object from MinIO: ${file.path}: ${err.message}`);
    // Scheduled cleanup can simply try again; a person deleting a file
    // shouldn't be blocked by it.
    if (['expired', 'download_limit'].includes(reason)) throw err;
    status = 'partial';
  }

  const deleted = await File.findByIdAndDelete(file._id);
  if (!deleted) return;

  // Only files that were counted (status 'ready') give storage back.
  if (deleted.status === 'ready') await releaseUserStorage(deleted.owner, deleted.size);

  await Promise.all([
    CleanupLog.create({
      fileId: file._id,
      userId: deleted.owner,
      originalName: file.originalName,
      storedName: file.storedName,
      fileSize: file.size,
      reason,
      status,
      deletedAt: new Date(),
    }),
    DownloadEvent.deleteMany({ file: file._id }),
    Bundle.updateMany({ files: file._id }, { $pull: { files: file._id } }),
  ]);
};

const generateNewShareLink = async (fileId, user) => {
  const file = await findOwned(fileId, user);
  if (file.isExpired || file.hasExpired()) throw httpError(410, 'File has expired');
  const newToken = await generateUniqueShareToken();
  await File.updateOne({ _id: file._id }, { shareToken: newToken });
  return newToken;
};

const getUserDashboardData = async (user) => {
  const userId = user._id;
  const todayStart = new Date(new Date().setHours(0, 0, 0, 0));
  const live = { owner: userId, isExpired: false };

  const [limit, totalFiles, uploadsToday, totalDownloads, recentFiles, activeShareLinks] = await Promise.all([
    checkUserUploadLimit(user),
    File.countDocuments(live),
    File.countDocuments({ owner: userId, uploadedAt: { $gte: todayStart } }),
    File.aggregate([
      { $match: { owner: userId } },
      { $group: { _id: null, total: { $sum: '$downloadCount' } } },
    ]),
    File.find(live).sort({ uploadedAt: -1 }).limit(5).lean(),
    File.countDocuments({
      ...live,
      status: 'ready',
      shareToken: { $ne: null },
      $and: [
        { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
        { $or: [{ maxDownloads: null }, { $expr: { $lt: ['$downloadCount', '$maxDownloads'] } }] },
      ],
    }),
  ]);

  return {
    storageUsed: Math.max(0, user.usedStorage || 0),
    totalFiles,
    uploadsToday,
    unlimitedUploads: limit.limit === null,
    remainingUploads: limit.remaining,
    uploadLimit: limit.limit,
    totalDownloads: totalDownloads[0]?.total || 0,
    recentFiles,
    activeShareLinks,
  };
};

module.exports = {
  countUploads,
  checkUserUploadLimit,
  assertCanUpload,
  acceptUploadedFile,
  processUploadedFile,
  findOwned,
  getUserFiles,
  updateFile,
  getFileByToken,
  isUsedUp,
  claimDownload,
  deleteFile,
  performFileDeletion,
  generateNewShareLink,
  getUserDashboardData,
};
