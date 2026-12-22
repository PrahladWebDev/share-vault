const express = require('express');
const router = express.Router();
const files = require('../controllers/fileController');
const share = require('../controllers/shareController');
const { authenticate } = require('../middleware/auth');
const { createUploadMiddleware } = require('../middleware/upload');
const {
  uploadLimiter,
  downloadLimiter,
  statusLimiter,
  chunkLimiter,
  lightLimiter,
  unlockLimiter,
  unlockLinkLimiter,
  emailLimiter,
  reportLimiter,
} = require('../middleware/rateLimiter');

// Seeking in a video or resuming a download sends many small range requests;
// only a fresh download uses up the download limit.
const isFollowUpRange = (req) => /^bytes=[1-9]\d*-/.test(req.headers.range || '');
const shareDownloadLimiter = (req, res, next) =>
  (isFollowUpRange(req) ? lightLimiter : downloadLimiter)(req, res, next);

// Public routes
router.get('/share/:token/info', share.getFileInfo);
router.get('/share/:token/thumb', lightLimiter, share.getThumbnail);
router.post('/share/:token/unlock', unlockLimiter, unlockLinkLimiter, share.unlockFile);
router.post('/share/:token/report', reportLimiter, share.reportFile);
router.get('/share/:token', shareDownloadLimiter, share.downloadFile);

// Protected routes
router.use(authenticate);

router.get('/dashboard/stats', files.getUserDashboard);
router.get('/upload-limit', files.checkUploadLimit);
router.get('/my-files', files.getMyFiles);
router.post('/bulk', files.bulkAction);

router.get('/folders', files.getFolders);
router.post('/folders', files.createFolder);
router.patch('/folders/:id', files.renameFolder);
router.delete('/folders/:id', files.deleteFolder);

router.post('/upload', uploadLimiter, createUploadMiddleware, files.uploadFile);
router.post('/uploads', uploadLimiter, files.startUpload);
router.put('/uploads/:id/:index', chunkLimiter, files.uploadChunk);
router.post('/uploads/:id/complete', files.completeUpload);
router.delete('/uploads/:id', files.cancelUpload);

router.get('/:id/status', statusLimiter, files.getUploadStatus);
router.get('/:id/analytics', files.getAnalytics);
router.post('/:id/share-link', files.generateShareLink);
router.post('/:id/email', emailLimiter, files.emailShareLink);
router.patch('/:id', files.updateFile);
router.delete('/:id', files.deleteFile);

module.exports = router;
