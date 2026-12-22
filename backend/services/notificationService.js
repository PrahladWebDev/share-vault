const Notification = require('../models/Notification');
const User = require('../models/User');
const logger = require('../utils/logger');
const { sendMail } = require('./mailService');

const notify = async (user, type, title, body = '', file = null) => {
  try {
    await Notification.create({ user, type, title, body, file });
  } catch (err) {
    logger.error(`Notification failed: ${err.message}`);
  }
};

// Repeat downloads of the same file within an hour bump one notification
// (and send one email) rather than flooding the owner.
const notifyDownload = async (file, country) => {
  try {
    const recent = await Notification.findOneAndUpdate(
      { user: file.owner, type: 'download', file: file._id, createdAt: { $gte: new Date(Date.now() - 3600000) } },
      { $inc: { count: 1 }, $set: { read: false } }
    );
    if (recent) return;

    const where = country && country !== 'Unknown' ? ` from ${country}` : '';
    await Notification.create({
      user: file.owner,
      type: 'download',
      file: file._id,
      title: `"${file.originalName}" was downloaded`,
      body: where ? `Someone${where} downloaded your file.` : 'Someone downloaded your file.',
    });

    const owner = await User.findById(file.owner);
    if (owner?.emailOnDownload && owner.emailVerified) {
      await sendMail({
        to: owner.email,
        subject: `Your file was downloaded: ${file.originalName}`,
        lines: [`Hi ${owner.name},`, `Someone${where} downloaded "${file.originalName}".`],
        button: { label: 'Open My Files', url: `${process.env.FRONTEND_URL}/files` },
      });
    }
  } catch (err) {
    logger.error(`Download notification failed: ${err.message}`);
  }
};

module.exports = { notify, notifyDownload };
