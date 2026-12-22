const escapeRegex = (s) => String(s).slice(0, 200).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

module.exports = { escapeRegex, escapeHtml, httpError };
