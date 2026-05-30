const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config');
const { authRequired } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { requireString } = require('../validate');

const router = express.Router();

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const username = requireString(req.body.username, 'Username');
    const password = requireString(req.body.password, 'Password');

    const user = db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      throw httpError(401, 'Invalid username or password');
    }

    const token = jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, {
      expiresIn: config.tokenExpiry,
    });

    res.json({
      token,
      user: { id: user.id, name: user.name, username: user.username, role: user.role },
    });
  })
);

// Stateless JWT: logout is handled client-side by discarding the token.
router.post('/logout', (req, res) => {
  res.json({ ok: true });
});

router.get(
  '/me',
  authRequired,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user });
  })
);

module.exports = router;
