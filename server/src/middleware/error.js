const multer = require('multer');

// Wrap async route handlers so thrown errors reach the error middleware.
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

// 404 handler for unknown API routes.
function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// Central error handler — returns clean JSON, never leaks stack traces.
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File is too large' });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: err.field || 'Unsupported file type' });
    }
    return res.status(400).json({ error: 'File upload error' });
  }

  const status = err.status || 500;
  if (status >= 500) {
    // eslint-disable-next-line no-console
    console.error(err);
  }
  res.status(status).json({ error: err.expose ? err.message : status >= 500 ? 'Internal server error' : err.message });
}

// Helper to throw an HTTP error with a status code.
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

module.exports = { asyncHandler, notFound, errorHandler, httpError };
