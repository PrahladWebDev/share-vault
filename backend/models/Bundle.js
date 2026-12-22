const mongoose = require('mongoose');

// One share link for several files.
const bundleSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    token: { type: String, required: true, unique: true },
    title: { type: String, trim: true, maxlength: 100, default: 'Shared files' },
    files: [{ type: mongoose.Schema.Types.ObjectId, ref: 'File' }],
    passwordHash: { type: String, default: null, select: false },
    hasPassword: { type: Boolean, default: false },
    downloadCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Bundle', bundleSchema);
