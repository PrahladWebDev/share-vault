import { filesAPI } from '../api/files';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_TRIES = 8;

/** Network drops, rate limits and gateway errors are worth another go. */
const isTemporary = (err) => {
  const code = err?.response?.status;
  return !code || code === 429 || code >= 500;
};

/**
 * Uploads a file in parts. If the connection drops it retries, and if the page
 * is reloaded, choosing the same file again carries on from where it stopped.
 */
export const uploadInParts = async ({ blob, name, mimeType, options, fingerprint, onProgress, onRetry, signal }) => {
  const start = await filesAPI.startUpload(
    { name, size: blob.size, mimeType, options, fingerprint },
    signal
  );
  const { id, chunkSize, totalChunks, received } = start.data.data;
  const have = new Set(received);

  let doneBytes = 0;
  const sizeOf = (i) => Math.min(chunkSize, blob.size - i * chunkSize);
  have.forEach((i) => { doneBytes += sizeOf(i); });
  const report = (extra = 0) =>
    onProgress?.(blob.size ? Math.min(100, Math.round(((doneBytes + extra) / blob.size) * 100)) : 100);
  report();

  for (let i = 0; i < totalChunks; i += 1) {
    if (have.has(i)) continue;
    const part = blob.slice(i * chunkSize, i * chunkSize + sizeOf(i), 'application/octet-stream');
    for (let attempt = 1; ; attempt += 1) {
      try {
        await filesAPI.uploadChunk(id, i, part, (loaded) => report(loaded), signal);
        break;
      } catch (err) {
        if (signal?.aborted || !isTemporary(err) || attempt >= MAX_TRIES) throw err;
        onRetry?.(true);
        await wait(Math.min(1000 * 2 ** (attempt - 1), 15000));
      }
    }
    onRetry?.(false);
    doneBytes += sizeOf(i);
    report();
  }

  const res = await filesAPI.completeUpload(id, options);
  return res.data.data.file;
};
