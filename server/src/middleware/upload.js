const path = require('path');
const multer = require('multer');
const config = require('../config');

const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
const ALLOWED_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

// Builds a multer middleware that stores files under uploads/<subdir>.
function makeUploader(subdir) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, path.join(config.uploadDir, subdir));
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const base = path
        .basename(file.originalname, ext)
        .replace(/[^a-z0-9_-]+/gi, '_')
        .slice(0, 40);
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      cb(null, `${base || 'file'}-${unique}${ext}`);
    },
  });

  function fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.includes(ext) || !ALLOWED_MIME.includes(file.mimetype)) {
      return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'Unsupported file type'));
    }
    cb(null, true);
  }

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: config.maxUploadBytes },
  });
}

// Stores the web-relative path of an uploaded file, e.g. /uploads/expenses/foo.jpg
function relativeUploadPath(subdir, filename) {
  return `/uploads/${subdir}/${filename}`;
}

module.exports = { makeUploader, relativeUploadPath, ALLOWED_EXT };
