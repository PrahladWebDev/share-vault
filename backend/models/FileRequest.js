const mongoose = require('mongoose');

// A link that lets other people upload files to the owner.
const fileRequestSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    token: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    message: { type: String, trim: true, maxlength: 500, default: '' },
    maxFiles: { type: Number, default: 10, min: 1, max: 100 },
    receivedCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FileRequest', fileRequestSchema);
