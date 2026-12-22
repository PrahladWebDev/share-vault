const User = require('../models/User');
const File = require('../models/File');
const CleanupLog = require('../models/CleanupLog');
const Report = require('../models/Report');
const Session = require('../models/Session');
const Folder = require('../models/Folder');
const Bundle = require('../models/Bundle');
const FileRequest = require('../models/FileRequest');
const Notification = require('../models/Notification');
const { notify } = require('../services/notificationService');
const { limitsFor } = require('../config/features');
const { escapeRegex } = require('../utils/text');
const { performFileDeletion } = require('../services/fileService');
const { runCleanup } = require('../services/cleanupService');
const ApiResponse = require('../utils/apiResponse');
const logger = require('../utils/logger');

const getAdminDashboard = async (req, res, next) => {
  try {
    const now = new Date();
    const todayStart = new Date(now.setHours(0, 0, 0, 0));

    const [
      totalUsers,
      totalFiles,
      uploadsToday,
      downloadStats,
      storageStats,
      expiredToday,
      recentUploads,
    ] = await Promise.all([
      User.countDocuments({ role: 'user' }),
      File.countDocuments({ isExpired: false }),
      File.countDocuments({ uploadedAt: { $gte: todayStart } }),
      File.aggregate([{ $group: { _id: null, total: { $sum: '$downloadCount' } } }]),
      File.aggregate([{ $group: { _id: null, total: { $sum: '$size' } } }]),
      CleanupLog.countDocuments({ deletedAt: { $gte: todayStart }, reason: 'expired' }),
      File.find({ isExpired: false })
        .sort({ uploadedAt: -1 })
        .limit(10)
        .populate('owner', 'name email')
        .lean(),
    ]);

    const fileStorageTotal = storageStats[0]?.total || 0;

    // Storage usage comes straight from MongoDB rather than scanning a
    // local uploads directory — with MinIO the actual bytes live on the
    // object store, but we already track exact sizes/counts per file,
    // so there's no need to reach out to MinIO just to re-derive totals.
    const diskUsage = {
      total: fileStorageTotal,
      files: totalFiles,
    };

    return ApiResponse.success(
      res,
      {
        totalUsers,
        totalFiles,
        uploadsToday,
        totalDownloads: downloadStats[0]?.total || 0,
        storageUsed: fileStorageTotal,
        fileStorageUsed: fileStorageTotal,
        diskUsage,
        expiredFilesDeletedToday: expiredToday,
        recentUploads,
      },
      'Admin dashboard data fetched'
    );
  } catch (err) {
    next(err);
  }
};

const getAllUsers = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 10, 50);
    const search = escapeRegex(req.query.search || '');
    const skip = (page - 1) * limit;

    const query = { role: 'user' };
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }

    const [users, total] = await Promise.all([
      User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(query),
    ]);

    // Add file count per user
    const userIds = users.map((u) => u._id);
    const fileCounts = await File.aggregate([
      { $match: { owner: { $in: userIds }, isExpired: false } },
      { $group: { _id: '$owner', count: { $sum: 1 } } },
    ]);
    const fileCountMap = {};
    fileCounts.forEach((fc) => { fileCountMap[fc._id.toString()] = fc.count; });

    const usersWithFiles = users.map((u) => ({
      ...u,
      fileCount: fileCountMap[u._id.toString()] || 0,
      limits: limitsFor(u),
    }));

    return ApiResponse.paginated(
      res,
      usersWithFiles,
      { page, limit, total, pages: Math.ceil(total / limit) },
      'Users fetched'
    );
  } catch (err) {
    next(err);
  }
};

const deleteUser = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (id === req.user._id.toString()) {
      return ApiResponse.badRequest(res, 'Cannot delete your own account');
    }

    const user = await User.findById(id);
    if (!user) return ApiResponse.notFound(res, 'User not found');

    // Delete all user's files
    const userFiles = await File.find({ owner: id });
    for (const file of userFiles) {
      await performFileDeletion(file, 'manual_admin');
    }

    await Promise.all(
      [
        [Session, 'user'],
        [Notification, 'user'],
        [Folder, 'owner'],
        [Bundle, 'owner'],
        [FileRequest, 'owner'],
      ].map(([Model, field]) => Model.deleteMany({ [field]: id }))
    );
    await User.findByIdAndDelete(id);
    logger.info(`Admin ${req.user._id} deleted user ${id}`);

    return ApiResponse.success(res, null, 'User and all their files deleted');
  } catch (err) {
    next(err);
  }
};

const toggleUserStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id);
    if (!user) return ApiResponse.notFound(res, 'User not found');

    user.isActive = !user.isActive;
    await user.save();

    logger.info(`Admin toggled user ${id} status to ${user.isActive}`);
    return ApiResponse.success(res, { isActive: user.isActive }, `User ${user.isActive ? 'activated' : 'deactivated'}`);
  } catch (err) {
    next(err);
  }
};

const getAllFiles = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 10, 50);
    const search = escapeRegex(req.query.search || '');
    const skip = (page - 1) * limit;

    const searchMatch = search
      ? { originalName: { $regex: search, $options: 'i' } }
      : {};

    const pipeline = [
      { $match: { isExpired: false, ...searchMatch } },
      { $addFields: { ownerId: '$owner' } },
      { $sort: { uploadedAt: -1 } },
      {
        $facet: {
          data: [
            { $skip: skip },
            { $limit: limit },
            {
              $lookup: {
                from: 'users',
                localField: 'ownerId',
                foreignField: '_id',
                as: 'owner',
              },
            },
            { $unwind: { path: '$owner', preserveNullAndEmptyArrays: true } },
            {
              $project: {
                originalName: 1,
                mimeType: 1,
                size: 1,
                uploadedAt: 1,
                downloadCount: 1,
                expiresAt: 1,
                isAdminFile: 1,
                shareToken: 1,
                isViewable: 1,
                'owner._id': 1,
                'owner.name': 1,
                'owner.email': 1,
              },
            },
          ],
          totalCount: [{ $count: 'count' }],
        },
      },
    ];

    const [result] = await File.aggregate(pipeline);
    const files = result.data;
    const total = result.totalCount[0]?.count || 0;

    return ApiResponse.paginated(
      res,
      files,
      { page, limit, total, pages: Math.ceil(total / limit) },
      'Files fetched'
    );
  } catch (err) {
    next(err);
  }
};

const adminDeleteFile = async (req, res, next) => {
  try {
    const { id } = req.params;
    const file = await File.findById(id);
    if (!file) return ApiResponse.notFound(res, 'File not found');

    await performFileDeletion(file, 'manual_admin');
    logger.info(`Admin ${req.user._id} deleted file ${id}`);
    return ApiResponse.success(res, null, 'File deleted');
  } catch (err) {
    next(err);
  }
};

const getCleanupLogs = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      CleanupLog.find()
        .sort({ deletedAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'name email')
        .lean(),
      CleanupLog.countDocuments(),
    ]);

    return ApiResponse.paginated(
      res,
      logs,
      { page, limit, total, pages: Math.ceil(total / limit) },
      'Cleanup logs fetched'
    );
  } catch (err) {
    next(err);
  }
};

const triggerManualCleanup = async (req, res, next) => {
  try {
    logger.info(`Manual cleanup triggered by admin ${req.user._id}`);
    runCleanup().catch((err) => logger.error('Manual cleanup error:', err));
    return ApiResponse.success(res, null, 'Cleanup job triggered. Running in background.');
  } catch (err) {
    next(err);
  }
};

const getStorageStats = async (req, res, next) => {
  try {
    const stats = await File.aggregate([
      { $match: { isExpired: false } },
      {
        $group: {
          _id: null,
          totalSize: { $sum: '$size' },
          totalFiles: { $sum: 1 },
          avgSize: { $avg: '$size' },
          maxSize: { $max: '$size' },
        },
      },
    ]);

    const byUser = await File.aggregate([
      { $match: { isExpired: false } },
      {
        $group: {
          _id: '$owner',
          totalSize: { $sum: '$size' },
          fileCount: { $sum: 1 },
        },
      },
      { $sort: { totalSize: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          userName: '$user.name',
          userEmail: '$user.email',
          totalSize: 1,
          fileCount: 1,
        },
      },
    ]);

    return ApiResponse.success(res, { summary: stats[0] || {}, topUsers: byUser }, 'Storage stats');
  } catch (err) {
    next(err);
  }
};

const setUserLimits = async (req, res, next) => {
  try {
    const parse = (value, label, max) => {
      if (value === null || value === undefined || value === '') return null;
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > max) {
        throw Object.assign(new Error(`${label} must be a whole number from 0 to ${max}`), { statusCode: 400 });
      }
      return n;
    };
    const uploads = parse(req.body.dailyUploadLimit, 'Uploads per day', 10000);
    const mb = parse(req.body.maxFileSizeMB, 'Max file size (MB)', 102400);
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { dailyUploadLimit: uploads, maxFileSize: mb === null ? null : mb * 1024 * 1024 },
      { new: true }
    );
    if (!user) return ApiResponse.notFound(res, 'User not found');
    logger.info(`Admin ${req.user._id} set limits for ${user._id}: ${uploads}/day, ${mb} MB`);
    return ApiResponse.success(res, { limits: limitsFor(user) }, 'Limits saved');
  } catch (err) {
    next(err);
  }
};

const getReports = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 20;
    const query = req.query.status === 'all' ? {} : { status: 'open' };
    const [reports, total] = await Promise.all([
      Report.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('owner', 'name email')
        .lean(),
      Report.countDocuments(query),
    ]);
    return ApiResponse.paginated(res, reports, { page, limit, total, pages: Math.ceil(total / limit) }, 'Reports fetched');
  } catch (err) {
    next(err);
  }
};

const resolveReport = async (req, res, next) => {
  try {
    const { action } = req.body;
    if (!['dismiss', 'remove'].includes(action)) return ApiResponse.badRequest(res, 'Unknown action');
    const report = await Report.findById(req.params.id);
    if (!report) return ApiResponse.notFound(res, 'Report not found');

    const resolved = { resolvedBy: req.user._id, resolvedAt: new Date() };
    if (action === 'dismiss') {
      await Report.updateOne({ _id: report._id }, { status: 'dismissed', ...resolved });
      return ApiResponse.success(res, null, 'Report dismissed');
    }

    const file = await File.findById(report.file);
    if (file) {
      await performFileDeletion(file, 'reported');
      await notify(file.owner, 'file_removed', `"${file.originalName}" was removed`, 'An admin removed this file after a report.');
    }
    // Every open report about the same file is settled by removing it.
    await Report.updateMany({ file: report.file, status: 'open' }, { status: 'removed', ...resolved });
    logger.info(`Admin ${req.user._id} removed reported file ${report.file}`);
    return ApiResponse.success(res, null, 'File removed');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  setUserLimits,
  getReports,
  resolveReport,
  getAdminDashboard,
  getAllUsers,
  deleteUser,
  toggleUserStatus,
  getAllFiles,
  adminDeleteFile,
  getCleanupLogs,
  triggerManualCleanup,
  getStorageStats,
};
