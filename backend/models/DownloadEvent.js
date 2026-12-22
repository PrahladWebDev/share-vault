const mongoose = require('mongoose');

// Powers per-link stats. The visitor's IP is used to look up a country and is
// not stored here.
const downloadEventSchema = new mongoose.Schema({
  file: { type: mongoose.Schema.Types.ObjectId, ref: 'File', required: true },
  kind: { type: String, enum: ['download', 'view'], default: 'download' },
  country: { type: String, default: 'Unknown' },
  device: { type: String, default: 'Unknown' },
  browser: { type: String, default: 'Unknown' },
  at: { type: Date, default: Date.now },
});

downloadEventSchema.index({ file: 1, at: -1 });
downloadEventSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('DownloadEvent', downloadEventSchema);
