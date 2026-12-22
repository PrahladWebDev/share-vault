require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const path = require('path');

const connectDB = require('./config/database');
const { initMinio } = require('./config/minio');
const logger = require('./utils/logger');
const { globalLimiter, memberLimiter } = require('./middleware/rateLimiter');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { startCleanupJob } = require('./services/cleanupService');

// Routes
const authRoutes = require('./routes/auth');
const fileRoutes = require('./routes/files');
const adminRoutes = require('./routes/admin');
const requestRoutes = require('./routes/requests');
const bundleRoutes = require('./routes/bundles');
const miscRoutes = require('./routes/misc');
const queue = require('./services/queueService');
const { processUploadedFile } = require('./services/fileService');

const app = express();

// We run behind nginx. Without this, req.ip is always the proxy's address, so
// every visitor shares ONE rate-limit bucket (one busy user can lock out
// everyone). TRUST_PROXY = number of proxy hops in front of the app (default 1).
const trustProxy = process.env.TRUST_PROXY ?? '1';
app.set(
  'trust proxy',
  /^\d+$/.test(trustProxy) ? parseInt(trustProxy, 10) : trustProxy === 'true' ? true : trustProxy === 'false' ? false : trustProxy
);

// Connect to MongoDB
connectDB();

// Security Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
      },
    },
  })
);

// CORS
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Range'],
  })
);

// Body parsing
// rawBody: payment webhooks are signed over the exact bytes received
app.use(express.json({ limit: '10kb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(cookieParser());

// Logging
if (process.env.NODE_ENV !== 'test') {
  app.use(
    morgan('combined', {
      stream: { write: (message) => logger.http(message.trim()) },
    })
  );
}

// Global rate limiter
app.use(globalLimiter);
app.use(memberLimiter);

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
    version: process.env.npm_package_version || '1.0.0',
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/bundles', bundleRoutes);
app.use('/api', miscRoutes);

// 404 Handler
app.use(notFoundHandler);

// Global Error Handler
app.use(errorHandler);

// Start server — MinIO buckets must exist before we accept traffic, so we
// wait on initMinio() first rather than letting the first upload discover
// a missing bucket.
const PORT = process.env.PORT || 5000;

initMinio()
  .then(() => {
    const server = app.listen(PORT, () => {
      logger.info(`ShareVault server running on port ${PORT} in ${process.env.NODE_ENV} mode`);
      startCleanupJob();
      queue
        .start(processUploadedFile)
        .catch((err) => logger.error(`Queue failed to start: ${err.message}`));
    });

    const gracefulShutdown = (signal) => {
      logger.info(`${signal} received. Shutting down gracefully...`);
      queue.stop();
      server.close(() => {
        logger.info('HTTP server closed');
        process.exit(0);
      });
      setTimeout(() => {
        logger.error('Force shutdown after timeout');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  })
  .catch((err) => {
    logger.error('Failed to initialize MinIO — server not started:', err);
    process.exit(1);
  });

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

module.exports = app;
