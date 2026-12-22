const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['download', 'request_upload', 'file_removed', 'plan'], required: true },
    file: { type: mongoose.Schema.Types.ObjectId, ref: 'File', default: null },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    count: { type: Number, default: 1 },
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model('Notification', notificationSchema);
