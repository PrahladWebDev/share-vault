const mongoose = require('mongoose');

const reportSchema = new mongoose.Schema(
  {
    file: { type: mongoose.Schema.Types.ObjectId, ref: 'File', required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Copied, so the queue still makes sense after the file is gone
    fileName: { type: String, required: true },
    shareToken: { type: String },
    reason: { type: String, enum: ['malware', 'copyright', 'illegal', 'personal_info', 'spam', 'other'], required: true },
    details: { type: String, trim: true, maxlength: 1000, default: '' },
    status: { type: String, enum: ['open', 'dismissed', 'removed'], default: 'open', index: true },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Report', reportSchema);
