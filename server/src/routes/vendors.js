const express = require('express');
const db = require('../db');
const { authRequired, canWrite, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { requireString, clean, oneOf } = require('../validate');

const router = express.Router();
const TYPES = ['Vendor', 'Labour', 'Contractor'];

// Returns each vendor with linked expense/payment totals and pending amount.
function vendorsWithTotals() {
  return db
    .prepare(
      `SELECT v.*,
        COALESCE((SELECT SUM(amount) FROM expenses WHERE vendor_id = v.id), 0) AS total_expense,
        COALESCE((SELECT SUM(amount) FROM payments WHERE vendor_id = v.id AND payment_type = 'vendor_out'), 0) AS total_paid
       FROM vendors v
       ORDER BY v.name`
    )
    .all()
    .map((v) => ({ ...v, pending: Math.max(0, v.total_expense - v.total_paid) }));
}

router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    res.json(vendorsWithTotals());
  })
);

router.post(
  '/',
  authRequired,
  canWrite,
  asyncHandler(async (req, res) => {
    const name = requireString(req.body.name, 'Name');
    const type = oneOf(req.body.type, TYPES, 'Type') || 'Vendor';
    const info = db
      .prepare('INSERT INTO vendors (name, type, phone, address, notes) VALUES (?, ?, ?, ?, ?)')
      .run(name, type, clean(req.body.phone), clean(req.body.address), clean(req.body.notes));
    res.status(201).json(db.prepare('SELECT * FROM vendors WHERE id = ?').get(info.lastInsertRowid));
  })
);

router.put(
  '/:id',
  authRequired,
  canWrite,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM vendors WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Vendor not found');
    const name = requireString(req.body.name, 'Name');
    const type = oneOf(req.body.type, TYPES, 'Type') || existing.type;
    db.prepare(
      `UPDATE vendors SET name = ?, type = ?, phone = ?, address = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(name, type, clean(req.body.phone), clean(req.body.address), clean(req.body.notes), id);
    res.json(db.prepare('SELECT * FROM vendors WHERE id = ?').get(id));
  })
);

router.delete(
  '/:id',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM vendors WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Vendor not found');
    db.prepare('DELETE FROM vendors WHERE id = ?').run(id);
    res.json({ ok: true });
  })
);

module.exports = router;
