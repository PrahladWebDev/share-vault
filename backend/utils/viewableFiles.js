const fs = require('fs');

const SNIFF_BYTES = 8000; // same order of magnitude git/most editors use for binary detection

const isImageVideoAudioOrPdf = (mimeType) => {
  if (!mimeType) return false;
  return (
    mimeType.startsWith('image/') ||
    mimeType.startsWith('video/') ||
    mimeType.startsWith('audio/') ||
    mimeType === 'application/pdf'
  );
};

// Generic binary-vs-text detection by inspecting the actual bytes, the same
// way editors/terminals decide whether to render a file as text: a NUL byte
// almost never appears in real text, and a high ratio of other non-printable
// control bytes indicates binary content. This works for ANY text-like file
// regardless of extension (.env, .yml, .conf, a code file with no extension,
// etc.) without needing to maintain a list of known extensions.
const isTextBuffer = (buffer) => {
  if (buffer.length === 0) return true; // empty file, harmless to render

  let suspicious = 0;
  const len = Math.min(buffer.length, SNIFF_BYTES);

  for (let i = 0; i < len; i++) {
    const byte = buffer[i];
    if (byte === 0) return false; // NUL byte -> treat as binary immediately
    // Allow common whitespace control chars: tab(9), LF(10), CR(13)
    const isAllowedControl = byte === 9 || byte === 10 || byte === 13;
    const isControlRange = byte < 32 || byte === 127;
    if (isControlRange && !isAllowedControl) suspicious++;
  }

  // If more than ~5% of sampled bytes look like binary control characters,
  // treat the file as binary rather than text.
  return suspicious / len < 0.05;
};

// Sniffs a file on disk (used at upload time, before the temp file is
// streamed into MinIO and removed) and returns whether it should be
// offered a "View" button.
const detectIsViewable = (filePath, mimeType) => {
  if (isImageVideoAudioOrPdf(mimeType)) return true;
  if (mimeType && mimeType.startsWith('text/')) return true;

  try {
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(SNIFF_BYTES);
    const bytesRead = fs.readSync(fd, buffer, 0, SNIFF_BYTES, 0);
    fs.closeSync(fd);
    return isTextBuffer(buffer.subarray(0, bytesRead));
  } catch (err) {
    return false;
  }
};

// First bytes written by frontend/src/utils/crypto.js
const hasEncryptedHeader = (filePath) => {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(4);
    return fs.readSync(fd, buffer, 0, 4, 0) === 4 && buffer.toString('latin1') === 'SVE1';
  } finally {
    fs.closeSync(fd);
  }
};

// Formats a browser can display without ever running script from them. SVG is
// deliberately absent, and so is anything XML-based: both can carry script.
const INERT_IMAGES = /^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/i;
const INERT_MEDIA = /^(video|audio)\/[\w.-]+$/i;

const isInertMedia = (mimeType) => INERT_IMAGES.test(mimeType || '') || INERT_MEDIA.test(mimeType || '');

// Content-Type for showing a file inline. The uploader controls mimeType, so
// everything that isn't known to be inert (HTML, SVG, JS, CSS, XML...) is shown
// as plain text. Otherwise an uploaded page would run on our API's origin.
const resolveInlineContentType = (mimeType) => {
  const type = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (type === 'application/pdf' || isInertMedia(type)) return type;
  return 'text/plain; charset=utf-8';
};

module.exports = { detectIsViewable, hasEncryptedHeader, resolveInlineContentType };
