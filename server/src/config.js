const path = require('path');
const dotenv = require('dotenv');

// Load .env from the server root (one level up from src)
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const serverRoot = path.join(__dirname, '..');

function resolveFromServer(p, fallback) {
  const value = p || fallback;
  return path.isAbsolute(value) ? value : path.join(serverRoot, value);
}

const config = {
  serverRoot,
  port: parseInt(process.env.SERVER_PORT || '5000', 10),
  jwtSecret: process.env.JWT_SECRET || 'local-dev-secret',
  databasePath: resolveFromServer(process.env.DATABASE_PATH, './database/app.db'),
  uploadDir: resolveFromServer(process.env.UPLOAD_DIR, './uploads'),
  maxUploadBytes: parseInt(process.env.MAX_UPLOAD_MB || '10', 10) * 1024 * 1024,
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  tokenExpiry: '7d',
};

module.exports = config;
