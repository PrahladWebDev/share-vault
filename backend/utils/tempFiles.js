const fs = require('fs');
const os = require('os');
const path = require('path');
const logger = require('./logger');

const TMP_DIR = process.env.TMP_UPLOAD_DIR || path.join(os.tmpdir(), 'sharevault-uploads');
fs.mkdirSync(TMP_DIR, { recursive: true });

const removeTempFile = (filePath) => {
  if (!filePath) return;
  fs.unlink(filePath, (err) => {
    if (err && err.code !== 'ENOENT') logger.error(`Failed to remove temp upload ${filePath}: ${err.message}`);
  });
};

module.exports = { TMP_DIR, removeTempFile };
