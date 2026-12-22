const multer = require('multer');
const path = require('path');
const { generateStoredFilename } = require('../utils/tokenGenerator');
const { TMP_DIR } = require('../utils/tempFiles');
const { limitsFor } = require('../config/features');

// Files land in TMP_DIR after multer parses the request. Scanning and the MinIO
// push happen afterwards, through the queue (see services/queueService.js), so
// a slow scan never blocks the HTTP response.
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, TMP_DIR);
  },
  filename: (req, file, cb) => {
    const storedName = generateStoredFilename(file.originalname);
    cb(null, storedName);
  },
});

// All file types (.js, .exe, etc.) are accepted — safety comes from the
// virus scan below instead of an extension/MIME blocklist.
const fileFilter = (req, file, cb) => {
  // Path traversal prevention
  const sanitizedName = path.basename(file.originalname);
  if (sanitizedName !== file.originalname && file.originalname.includes('..')) {
    const err = new Error('Invalid filename');
    err.statusCode = 400;
    return cb(err);
  }

  cb(null, true);
};

const createUploadMiddleware = (req, res, next) => {
  // On a file-request link the limit is the link owner's.
  const { maxFileSize } = limitsFor(req.requestOwner || req.user);
  multer({
    storage,
    fileFilter,
    limits: maxFileSize === null ? {} : { fileSize: maxFileSize },
  }).single('file')(req, res, next);
};

module.exports = { createUploadMiddleware, TMP_DIR };
