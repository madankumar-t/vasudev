const express = require('express');
const db = require('../db');
const { authRequired, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { requireString, clean } = require('../validate');

const router = express.Router();

router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    res.json(db.prepare('SELECT * FROM categories ORDER BY name').all());
  })
);

router.post(
  '/',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const name = requireString(req.body.name, 'Category name');
    const type = clean(req.body.type) || 'expense';
    const exists = db.prepare('SELECT id FROM categories WHERE name = ?').get(name);
    if (exists) throw httpError(409, 'Category already exists');
    const info = db.prepare('INSERT INTO categories (name, type) VALUES (?, ?)').run(name, type);
    res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid));
  })
);

router.put(
  '/:id',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Category not found');
    const name = requireString(req.body.name, 'Category name');
    const clash = db.prepare('SELECT id FROM categories WHERE name = ? AND id != ?').get(name, id);
    if (clash) throw httpError(409, 'Category name already in use');
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
    res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  })
);

router.delete(
  '/:id',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Category not found');
    const inUse = db.prepare('SELECT COUNT(*) AS c FROM expenses WHERE category_id = ?').get(id).c;
    if (inUse > 0) throw httpError(400, `Cannot delete: ${inUse} expense(s) use this category`);
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    res.json({ ok: true });
  })
);

module.exports = router;
