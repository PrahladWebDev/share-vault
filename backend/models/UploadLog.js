const mongoose = require('mongoose');

// One entry per accepted upload, kept for the 24h quota window. The quota can't
// be counted from File documents alone: deleting a file (or a 1-hour expiry)
// would hand the upload back.
const uploadLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  file: { type: mongoose.Schema.Types.ObjectId, ref: 'File' },
  kind: { type: String, enum: ['upload', 'request'], default: 'upload' },
  at: { type: Date, default: Date.now },
});

uploadLogSchema.index({ user: 1, kind: 1, at: -1 });
uploadLogSchema.index({ at: 1 }, { expireAfterSeconds: 25 * 60 * 60 });

module.exports = mongoose.model('UploadLog', uploadLogSchema);
