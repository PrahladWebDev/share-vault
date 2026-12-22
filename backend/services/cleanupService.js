const cron = require('node-cron');
const path = require('path');
const File = require('../models/File');
const CleanupLog = require('../models/CleanupLog');
const FileRequest = require('../models/FileRequest');
const UploadSession = require('../models/UploadSession');
const logger = require('../utils/logger');
const { TMP_DIR, removeTempFile } = require('../utils/tempFiles');
const { performFileDeletion } = require('./fileService');

let isRunning = false;

const cleanFiles = async (query, reason) => {
  const result = { deleted: 0, failed: 0, bytes: 0 };
  const files = await File.find(query);

  for (const file of files) {
    try {
      await performFileDeletion(file, reason);
      result.deleted += 1;
      result.bytes += file.size;
    } catch (err) {
      result.failed += 1;
      logger.error(`Failed to clean up file ${file._id}: ${err.message}`);
      // isExpired hides the file right away. It stays in the query below, so
      // the next run tries again; only the first failure is logged.
      if (!file.isExpired) {
        await File.updateOne({ _id: file._id }, { isExpired: true });
        await CleanupLog.create({
          fileId: file._id,
          userId: file.owner,
          originalName: file.originalName,
          storedName: file.storedName,
          fileSize: file.size,
          reason: 'cron_cleanup',
          status: 'failed',
          notes: err.message,
        });
      }
    }
  }
  return result;
};

const runCleanup = async () => {
  if (isRunning) {
    logger.warn('Cleanup already running, skipping this cycle');
    return;
  }
  isRunning = true;
  const startTime = Date.now();

  try {
    const now = new Date();
    // Files already marked isExpired are included on purpose: skipping them is
    // what used to leave them in MinIO forever.
    const expired = await cleanFiles({ $or: [{ expiresAt: { $lte: now } }, { isExpired: true }] }, 'expired');
    // Used-up downloads get an hour, so the last one can finish.
    const usedUp = await cleanFiles(
      {
        maxDownloads: { $ne: null },
        $expr: { $gte: ['$downloadCount', '$maxDownloads'] },
        lastDownloadAt: { $lte: new Date(now - 60 * 60 * 1000) },
      },
      'download_limit'
    );

    const stale = await UploadSession.find({ expiresAt: { $lte: now } });
    for (const s of stale) {
      removeTempFile(path.join(TMP_DIR, `${s.storedName}.part`));
      await s.deleteOne();
    }
    await FileRequest.deleteMany({ expiresAt: { $lte: new Date(now - 30 * 24 * 60 * 60 * 1000) } });

    const deleted = expired.deleted + usedUp.deleted;
    const failed = expired.failed + usedUp.failed;
    logger.info(
      `Cleanup completed: ${deleted} deleted, ${failed} failed, ` +
        `${((expired.bytes + usedUp.bytes) / 1048576).toFixed(2)} MB reclaimed in ${Date.now() - startTime}ms`
    );
  } catch (err) {
    logger.error(`Cleanup job failed: ${err.message}`, { stack: err.stack });
  } finally {
    isRunning = false;
  }
};

const startCleanupJob = () => {
  cron.schedule('*/10 * * * *', runCleanup);
  logger.info('Cleanup cron job scheduled: every 10 minutes');
};

module.exports = { startCleanupJob, runCleanup };
