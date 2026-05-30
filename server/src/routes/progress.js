const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const config = require('../config');
const { authRequired, canWrite, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { makeUploader, relativeUploadPath } = require('../middleware/upload');
const { requireDate, requireString, clean } = require('../validate');

const router = express.Router();
const upload = makeUploader('progress');

const SELECT = `
  SELECT p.*, u.name AS uploaded_by_name
  FROM progress_photos p
  LEFT JOIN users u ON u.id = p.uploaded_by
`;

router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    const where = [];
    const params = {};
    if (req.query.building_area) {
      where.push('p.building_area = @building_area');
      params.building_area = req.query.building_area;
    }
    if (req.query.from) {
      where.push('date(p.progress_date) >= date(@from)');
      params.from = req.query.from;
    }
    if (req.query.to) {
      where.push('date(p.progress_date) <= date(@to)');
      params.to = req.query.to;
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    res.json(db.prepare(`${SELECT} ${clause} ORDER BY date(p.progress_date) DESC, p.id DESC`).all(params));
  })
);

router.post(
  '/',
  authRequired,
  canWrite,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const progressDate = requireDate(req.body.progress_date, 'Progress date');
    const title = requireString(req.body.title, 'Title');
    const filePath = req.file ? relativeUploadPath('progress', req.file.filename) : null;
    const info = db
      .prepare(
        `INSERT INTO progress_photos (progress_date, title, description, building_area, file_path, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(progressDate, title, clean(req.body.description), clean(req.body.building_area), filePath, req.user.id);
    res.status(201).json(db.prepare(`${SELECT} WHERE p.id = ?`).get(info.lastInsertRowid));
  })
);

router.put(
  '/:id',
  authRequired,
  canWrite,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM progress_photos WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Progress entry not found');

    const progressDate = requireDate(req.body.progress_date, 'Progress date');
    const title = requireString(req.body.title, 'Title');
    let filePath = existing.file_path;
    if (req.file) {
      removeUpload(existing.file_path);
      filePath = relativeUploadPath('progress', req.file.filename);
    }
    db.prepare(
      `UPDATE progress_photos SET progress_date=?, title=?, description=?, building_area=?, file_path=?,
        updated_at=datetime('now') WHERE id=?`
    ).run(progressDate, title, clean(req.body.description), clean(req.body.building_area), filePath, id);
    res.json(db.prepare(`${SELECT} WHERE p.id = ?`).get(id));
  })
);

router.delete(
  '/:id',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM progress_photos WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Progress entry not found');
    removeUpload(existing.file_path);
    db.prepare('DELETE FROM progress_photos WHERE id = ?').run(id);
    res.json({ ok: true });
  })
);

function removeUpload(relPath) {
  if (!relPath) return;
  const abs = path.join(config.uploadDir, relPath.replace(/^\/uploads\//, ''));
  fs.promises.unlink(abs).catch(() => {});
}

module.exports = router;
