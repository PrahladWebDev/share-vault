const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const File = require('../models/File');
const Folder = require('../models/Folder');
const { limitsFor } = require('../config/features');
const { httpError } = require('./text');

const HOUR = 60 * 60 * 1000;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,48})[a-z0-9]$/;

const cleanTags = (tags) => {
  if (!Array.isArray(tags)) throw httpError(400, 'Tags must be a list');
  const out = [...new Set(tags.map((t) => String(t).trim().toLowerCase().slice(0, 24)).filter(Boolean))];
  if (out.length > 10) throw httpError(400, 'A file can have up to 10 tags');
  return out;
};

const cleanFolder = async (folder, ownerId) => {
  if (!folder) return null;
  if (!mongoose.isValidObjectId(folder) || !(await Folder.exists({ _id: String(folder), owner: ownerId }))) {
    throw httpError(400, 'Folder not found');
  }
  return folder;
};

const hashPassword = async (password) => {
  if (!password) return null;
  const p = String(password);
  if (p.length < 4 || p.length > 72) throw httpError(400, 'Link password must be 4 to 72 characters');
  return bcrypt.hash(p, 10);
};

/**
 * Turns user-supplied sharing options into File fields. Only options that are
 * present are returned, so it works for new uploads and for edits.
 * expiresInHours: a number, or null for "never" (admins only).
 */
const buildFileOptions = async (input = {}, user, existing = null) => {
  const set = {};
  const limits = limitsFor(user);

  if (input.expiresInHours !== undefined) {
    if (input.expiresInHours === null) {
      if (limits.maxExpiryHours !== null) throw httpError(400, 'Your files need an expiry time');
      set.expiresAt = null;
    } else {
      const hours = Number(input.expiresInHours);
      if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 365) throw httpError(400, 'Invalid expiry time');
      const expiresAt = Date.now() + hours * HOUR;
      // The cap runs from upload time, so it can't be extended forever.
      const start = existing ? new Date(existing.uploadedAt).getTime() : Date.now();
      if (limits.maxExpiryHours !== null && expiresAt > start + limits.maxExpiryHours * HOUR + 60000) {
        throw httpError(400, `Files can be kept for up to ${Math.round(limits.maxExpiryHours / 24)} days after upload`);
      }
      set.expiresAt = new Date(expiresAt);
    }
  }

  if (input.maxDownloads !== undefined) {
    if (input.maxDownloads === null || input.maxDownloads === '') set.maxDownloads = null;
    else {
      const n = Number(input.maxDownloads);
      if (!Number.isInteger(n) || n < 1 || n > 100000) throw httpError(400, 'Download limit must be a whole number from 1');
      set.maxDownloads = n;
    }
  }

  if (input.password !== undefined) {
    set.passwordHash = await hashPassword(input.password);
    set.hasPassword = !!set.passwordHash;
  }

  if (input.slug) {
    const slug = String(input.slug).trim().toLowerCase();
    if (!SLUG.test(slug)) throw httpError(400, 'Link name must be 3 to 50 letters, numbers or dashes');
    if (await File.exists({ shareToken: slug, ...(existing ? { _id: { $ne: existing._id } } : {}) })) {
      throw httpError(409, 'That link name is already taken');
    }
    set.shareToken = slug;
  }

  if (input.folder !== undefined) set.folder = await cleanFolder(input.folder, user._id);
  if (input.tags !== undefined) set.tags = cleanTags(input.tags);

  if (input.originalName !== undefined) {
    const name = String(input.originalName).replace(/[\u0000-\u001f\\/]/g, '').trim().slice(0, 255);
    if (!name) throw httpError(400, 'File name is required');
    set.originalName = name;
  }
  return set;
};

module.exports = { buildFileOptions, cleanTags, cleanFolder, hashPassword };
