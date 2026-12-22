const mongoose = require('mongoose');

// A resumable (chunked) upload in progress.
const uploadSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true },
    mimeType: { type: String, default: 'application/octet-stream' },
    size: { type: Number, required: true },
    chunkSize: { type: Number, required: true },
    totalChunks: { type: Number, required: true },
    received: { type: [Number], default: [] },
    // Lets the browser find its half-finished upload again after a reload
    fingerprint: { type: String, required: true },
    completing: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('UploadSession', uploadSessionSchema);
