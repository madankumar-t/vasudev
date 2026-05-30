const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authRequired, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { requireString, oneOf } = require('../validate');

const router = express.Router();
const ROLES = ['admin', 'accountant', 'readonly'];

// All user-management routes are admin only.
router.use(authRequired, adminOnly);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const users = db
      .prepare('SELECT id, name, username, role, created_at, updated_at FROM users ORDER BY id')
      .all();
    res.json(users);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const name = requireString(req.body.name, 'Name');
    const username = requireString(req.body.username, 'Username');
    const password = requireString(req.body.password, 'Password');
    const role = oneOf(req.body.role, ROLES, 'Role') || 'readonly';

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) throw httpError(409, 'Username already taken');

    const hash = bcrypt.hashSync(password, 10);
    const info = db
      .prepare('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(name, username, hash, role);
    const user = db
      .prepare('SELECT id, name, username, role, created_at, updated_at FROM users WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json(user);
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'User not found');

    const name = req.body.name ? requireString(req.body.name, 'Name') : existing.name;
    const role = req.body.role ? oneOf(req.body.role, ROLES, 'Role') : existing.role;
    let username = existing.username;
    if (req.body.username) {
      username = requireString(req.body.username, 'Username');
      const clash = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(username, id);
      if (clash) throw httpError(409, 'Username already taken');
    }

    let passwordHash = existing.password_hash;
    if (req.body.password) {
      passwordHash = bcrypt.hashSync(requireString(req.body.password, 'Password'), 10);
    }

    db.prepare(
      `UPDATE users SET name = ?, username = ?, role = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(name, username, role, passwordHash, id);

    const user = db
      .prepare('SELECT id, name, username, role, created_at, updated_at FROM users WHERE id = ?')
      .get(id);
    res.json(user);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (id === req.user.id) throw httpError(400, 'You cannot delete your own account');

    const existing = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'User not found');

    if (existing.role === 'admin') {
      const adminCount = db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'admin'`).get().c;
      if (adminCount <= 1) throw httpError(400, 'Cannot delete the last admin account');
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    res.json({ ok: true });
  })
);

module.exports = router;
