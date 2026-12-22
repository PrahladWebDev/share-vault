const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const UploadSession = require('../models/UploadSession');
const { TMP_DIR, removeTempFile } = require('../utils/tempFiles');
const { generateStoredFilename } = require('../utils/tokenGenerator');
const { buildFileOptions } = require('../utils/shareOptions');
const { limitsFor } = require('../config/features');
const { httpError } = require('../utils/text');
const fileService = require('./fileService');

const MB = 1024 * 1024;
const SESSION_MS = 24 * 60 * 60 * 1000;
const MAX_OPEN_SESSIONS = 5;

const partPath = (s) => path.join(TMP_DIR, `${s.storedName}.part`);
const publicView = (s) => ({
  id: s._id,
  chunkSize: s.chunkSize,
  totalChunks: s.totalChunks,
  received: s.received,
});

const assertSize = (size, user) => {
  const { maxFileSize } = limitsFor(user);
  if (!Number.isInteger(size) || size < 0) throw httpError(400, 'Invalid file size');
  if (maxFileSize !== null && size > maxFileSize) {
    throw httpError(413, `File is too large. Your limit is ${Math.floor(maxFileSize / MB)} MB`);
  }
};

const cleanName = (name) =>
  String(name || '').replace(/[\u0000-\u001f\\/]/g, '').trim().slice(0, 255);

const startSession = async (user, input) => {
  const size = Number(input.size);
  const originalName = cleanName(input.name);
  if (!originalName) throw httpError(400, 'File name is required');
  assertSize(size, user);
  await fileService.assertCanUpload(user);
  // Fail on a bad link name or expiry now, not after a long upload.
  await buildFileOptions(input.options, user);

  const fingerprint = String(input.fingerprint || '').slice(0, 300);
  const existing = fingerprint && (await UploadSession.findOne({ user: user._id, fingerprint, size, completing: false }));
  if (existing) {
    if (fs.existsSync(partPath(existing))) return publicView(existing);
    await existing.deleteOne(); // temp folder was wiped, e.g. by a reboot
  }

  const open = await UploadSession.find({ user: user._id }).sort({ updatedAt: 1 });
  if (user.role !== 'admin') {
    for (const old of open.slice(0, Math.max(0, open.length - MAX_OPEN_SESSIONS + 1))) {
      removeTempFile(partPath(old));
      await old.deleteOne();
    }
  }

  const chunkSize = size > 4 * 1024 * MB ? 32 * MB : 8 * MB;
  const session = await UploadSession.create({
    user: user._id,
    originalName,
    storedName: generateStoredFilename(originalName),
    mimeType: String(input.mimeType || 'application/octet-stream').slice(0, 150),
    size,
    chunkSize,
    totalChunks: Math.ceil(size / chunkSize),
    fingerprint: fingerprint || 'none',
    expiresAt: new Date(Date.now() + SESSION_MS),
  });
  await fs.promises.writeFile(partPath(session), '');
  return publicView(session);
};

const findSession = async (id, user) => {
  const session = await UploadSession.findOne({ _id: id, user: user._id });
  if (!session) throw httpError(404, 'Upload not found. Please start again');
  return session;
};

const writeChunk = async (id, index, user, stream) => {
  const session = await findSession(id, user);
  if (!Number.isInteger(index) || index < 0 || index >= session.totalChunks || session.completing) {
    throw httpError(400, 'Invalid chunk');
  }
  const start = index * session.chunkSize;
  const expected = Math.min(session.chunkSize, session.size - start);

  let written = 0;
  const guard = new Transform({
    transform(chunk, _enc, cb) {
      written += chunk.length;
      cb(written > expected ? httpError(400, 'Chunk is too large') : null, chunk);
    },
  });
  try {
    await pipeline(stream, guard, fs.createWriteStream(partPath(session), { flags: 'r+', start }));
  } catch (err) {
    if (err.code === 'ENOENT') {
      await session.deleteOne();
      throw httpError(404, 'Upload not found. Please start again');
    }
    throw err;
  }
  if (written !== expected) throw httpError(400, 'Chunk is incomplete');
  await UploadSession.updateOne(
    { _id: session._id },
    { $addToSet: { received: index }, expiresAt: new Date(Date.now() + SESSION_MS) }
  );
};

const completeSession = async (id, user, options) => {
  await findSession(id, user);
  const session = await UploadSession.findOneAndUpdate(
    { _id: id, user: user._id, completing: false },
    { completing: true },
    { new: true }
  );
  if (!session) throw httpError(409, 'This upload is already being finished');

  const from = partPath(session);
  const to = path.join(TMP_DIR, session.storedName);
  let moved = false;
  try {
    const stat = await fs.promises.stat(from);
    if (session.received.length !== session.totalChunks || stat.size !== session.size) {
      throw httpError(400, 'Some parts of the file are missing');
    }
    await fileService.assertCanUpload(user);
    await fs.promises.rename(from, to);
    moved = true;
    const file = await fileService.acceptUploadedFile(session, user, options);
    await session.deleteOne();
    return file;
  } catch (err) {
    if (moved) await fs.promises.rename(to, from).catch(() => {});
    await UploadSession.updateOne({ _id: id }, { completing: false }).catch(() => {});
    throw err;
  }
};

const cancelSession = async (id, user) => {
  const session = await findSession(id, user);
  removeTempFile(partPath(session));
  await session.deleteOne();
};

module.exports = { startSession, writeChunk, completeSession, cancelSession };
