const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    storedName: {
      type: String,
      required: true,
      unique: true,
    },
    path: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
      min: 0,
    },
    shareToken: {
      type: String,
      unique: true,
      sparse: true,
    },
    downloadCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    isExpired: {
      type: Boolean,
      default: false,
      index: true,
    },
    isAdminFile: {
      type: Boolean,
      default: false,
    },
    // Computed once at upload time by sniffing the file's bytes (see
    // backend/utils/viewableFiles.js) — not derived from extension/mimetype
    // alone, so unknown text formats (.env, .yml, any code file, etc.) are
    // still detected correctly without needing a hardcoded extension list.
    isViewable: {
      type: Boolean,
      default: false,
    },
    // 'processing' = accepted, still being scanned/pushed to MinIO in the
    // background. 'ready' = safe and available for download/share.
    // 'rejected' = failed the virus scan. 'failed' = scan/storage error.
    status: {
      type: String,
      enum: ['processing', 'ready', 'rejected', 'failed'],
      default: 'processing',
      index: true,
    },
    statusMessage: {
      type: String,
      default: null,
    },
    // Organisation
    folder: { type: mongoose.Schema.Types.ObjectId, ref: 'Folder', default: null, index: true },
    tags: { type: [String], default: [] },
    // Sharing rules. passwordHash is never sent to clients — use hasPassword.
    passwordHash: { type: String, default: null, select: false },
    hasPassword: { type: Boolean, default: false },
    maxDownloads: { type: Number, default: null, min: 1 },
    lastDownloadAt: { type: Date, default: null },
    viewCount: { type: Number, default: 0, min: 0 },
    // End-to-end encrypted in the browser: the server only ever holds
    // ciphertext, so it can't be scanned, previewed or thumbnailed.
    encrypted: { type: Boolean, default: false },
    // MinIO key of the generated preview image (images only)
    thumbPath: { type: String, default: null },
    // Set when someone else uploaded this through a file-request link
    fileRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'FileRequest', default: null, index: true },
    uploaderName: { type: String, default: null, maxlength: 60 },
  },
  {
    timestamps: true,
  }
);

fileSchema.index({ owner: 1, uploadedAt: -1 });
fileSchema.index({ shareToken: 1 });
fileSchema.index({ expiresAt: 1, isExpired: 1 });
fileSchema.index({ createdAt: -1 });

fileSchema.virtual('shareUrl').get(function () {
  return `${process.env.FRONTEND_URL}/share/${this.shareToken}`;
});

fileSchema.methods.isShareable = function () {
  return this.shareToken && !this.isExpired;
};

fileSchema.methods.hasExpired = function () {
  if (!this.expiresAt) return false;
  return new Date() > this.expiresAt;
};

module.exports = mongoose.model('File', fileSchema);
