const fs = require('fs');
const path = require('path');
const File = require('../models/File');
const logger = require('../utils/logger');
const { TMP_DIR } = require('../utils/tempFiles');

// Scanning + storing runs through a queue so a restart or deploy can't lose a
// file halfway:
//  - REDIS_URL set: BullMQ (survives restarts, retries on its own)
//  - otherwise:     a small in-process queue
// Either way recoverUploads() runs at boot and picks up anything left behind.
const CONCURRENCY = 2;
const QUEUE_NAME = 'sharevault-files';

let handler = null;
let bullQueue = null;
let bullWorker = null;

const waiting = [];
const queued = new Set();
let active = 0;

const pump = () => {
  while (active < CONCURRENCY && waiting.length) {
    const id = waiting.shift();
    active += 1;
    handler(id)
      .catch((err) => logger.error(`File processing crashed for ${id}: ${err.message}`))
      .finally(() => {
        active -= 1;
        queued.delete(id);
        pump();
      });
  }
};

const enqueueLocal = (id) => {
  if (queued.has(id)) return;
  queued.add(id);
  waiting.push(id);
  pump();
};

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))]);

const enqueue = async (fileId) => {
  const id = String(fileId);
  if (!bullQueue) return enqueueLocal(id);
  try {
    await withTimeout(
      bullQueue.add('process', { fileId: id }, { jobId: id, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: true }),
      5000
    );
  } catch (err) {
    // Processing the same file twice is harmless, losing one isn't.
    logger.error(`Redis queue unavailable (${err.message}) — processing ${id} in-process`);
    enqueueLocal(id);
  }
};

const start = async (processFile) => {
  handler = processFile;
  if (process.env.REDIS_URL) {
    const { Queue, Worker } = require('bullmq');
    const IORedis = require('ioredis');
    const connect = (opts) => {
      const c = new IORedis(process.env.REDIS_URL, opts);
      let lastLog = 0;
      c.on('error', (err) => {
        if (Date.now() - lastLog > 60000) logger.error(`Redis: ${err.message}`);
        lastLog = Date.now();
      });
      return c;
    };
    bullQueue = new Queue(QUEUE_NAME, { connection: connect({ enableOfflineQueue: false, maxRetriesPerRequest: 1 }) });
    bullQueue.on('error', () => {});
    bullWorker = new Worker(
      QUEUE_NAME,
      (job) => handler(job.data.fileId, { retriesLeft: job.opts.attempts - job.attemptsMade - 1 }),
      { connection: connect({ maxRetriesPerRequest: null }), concurrency: CONCURRENCY, lockDuration: 10 * 60 * 1000 }
    );
    bullWorker.on('error', () => {});
    await withTimeout(bullQueue.waitUntilReady(), 5000).catch(() => {});
    logger.info('File queue: BullMQ');
  } else {
    logger.info('File queue: in-process (set REDIS_URL to use BullMQ)');
  }
  await recoverUploads();
};

const recoverUploads = async () => {
  const stuck = await File.find({ status: 'processing' }).select('_id storedName').lean();
  for (const file of stuck) {
    if (fs.existsSync(path.join(TMP_DIR, file.storedName))) {
      await enqueue(file._id);
    } else {
      await File.updateOne(
        { _id: file._id, status: 'processing' },
        { status: 'failed', statusMessage: 'The server restarted during upload — please re-upload' }
      );
    }
  }
  if (stuck.length) logger.info(`Recovered ${stuck.length} unfinished upload(s)`);
};

const stop = async () => {
  if (bullWorker) await bullWorker.close().catch(() => {});
};

module.exports = { start, enqueue, stop };
