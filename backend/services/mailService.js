const nodemailer = require('nodemailer');
const logger = require('../utils/logger');
const { mailEnabled } = require('../config/features');
const { escapeHtml } = require('../utils/text');

let transporter = null;
const getTransporter = () => {
  if (!transporter) {
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
};

/** Sends one email. `lines` are plain text; everything is escaped for HTML. */
const sendMail = async ({ to, subject, lines, button }) => {
  if (!mailEnabled()) return false;
  try {
    const text = [...lines, button ? `${button.label}: ${button.url}` : ''].filter(Boolean).join('\n\n');
    const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1f2937;font-size:15px;line-height:1.6">
<h2 style="color:#4f46e5;margin-bottom:16px">ShareVault</h2>
${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n')}
${button ? `<p style="margin:24px 0"><a href="${escapeHtml(button.url)}" style="background:#4f46e5;color:#fff;padding:12px 24px;border-radius:24px;text-decoration:none">${escapeHtml(button.label)}</a></p>` : ''}
</div>`;
    await getTransporter().sendMail({
      from: process.env.MAIL_FROM,
      to,
      subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
      text,
      html,
    });
    return true;
  } catch (err) {
    logger.error(`Email failed (${subject}): ${err.message}`);
    return false;
  }
};

module.exports = { sendMail };
