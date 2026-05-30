const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const config = require('../config');
const { authRequired, canWrite, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { makeUploader, relativeUploadPath } = require('../middleware/upload');
const { requireDate, requireAmount, clean, oneOf, toIntOrNull } = require('../validate');

const router = express.Router();
const upload = makeUploader('payments');
const TYPES = ['client_in', 'vendor_out'];
const MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

const SELECT = `
  SELECT p.*, v.name AS vendor_name, u.name AS created_by_name
  FROM payments p
  LEFT JOIN vendors v ON v.id = p.vendor_id
  LEFT JOIN users u ON u.id = p.created_by
`;

router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    const where = [];
    const params = {};
    if (req.query.payment_type) {
      where.push('p.payment_type = @payment_type');
      params.payment_type = req.query.payment_type;
    }
    if (req.query.party_name) {
      where.push('p.party_name LIKE @party_name');
      params.party_name = `%${req.query.party_name}%`;
    }
    if (req.query.from) {
      where.push('date(p.payment_date) >= date(@from)');
      params.from = req.query.from;
    }
    if (req.query.to) {
      where.push('date(p.payment_date) <= date(@to)');
      params.to = req.query.to;
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db.prepare(`${SELECT} ${clause} ORDER BY date(p.payment_date) DESC, p.id DESC`).all(params);
    const totalIn = rows.filter((r) => r.payment_type === 'client_in').reduce((s, r) => s + r.amount, 0);
    const totalOut = rows.filter((r) => r.payment_type === 'vendor_out').reduce((s, r) => s + r.amount, 0);
    res.json({ payments: rows, totalIn, totalOut, balance: totalIn - totalOut, count: rows.length });
  })
);

router.get(
  '/:id',
  authRequired,
  asyncHandler(async (req, res) => {
    const row = db.prepare(`${SELECT} WHERE p.id = ?`).get(parseInt(req.params.id, 10));
    if (!row) throw httpError(404, 'Payment not found');
    res.json(row);
  })
);

function parseBody(body) {
  return {
    payment_type: oneOf(body.payment_type, TYPES, 'Payment type') || 'vendor_out',
    payment_date: requireDate(body.payment_date, 'Payment date'),
    party_name: clean(body.party_name),
    vendor_id: toIntOrNull(body.vendor_id),
    expense_id: toIntOrNull(body.expense_id),
    amount: requireAmount(body.amount),
    payment_mode: oneOf(body.payment_mode, MODES, 'Payment mode'),
    reference_number: clean(body.reference_number),
    description: clean(body.description),
  };
}

router.post(
  '/',
  authRequired,
  canWrite,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const data = parseBody(req.body);
    const filePath = req.file ? relativeUploadPath('payments', req.file.filename) : null;
    const info = db
      .prepare(
        `INSERT INTO payments
         (payment_type, payment_date, party_name, vendor_id, expense_id, amount, payment_mode,
          reference_number, description, file_path, created_by)
         VALUES (@payment_type, @payment_date, @party_name, @vendor_id, @expense_id, @amount,
          @payment_mode, @reference_number, @description, @file_path, @created_by)`
      )
      .run({ ...data, file_path: filePath, created_by: req.user.id });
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
    const existing = db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Payment not found');
    const data = parseBody(req.body);
    let filePath = existing.file_path;
    if (req.file) {
      removeUpload(existing.file_path);
      filePath = relativeUploadPath('payments', req.file.filename);
    } else if (clean(req.body.remove_file) === 'true') {
      removeUpload(existing.file_path);
      filePath = null;
    }
    db.prepare(
      `UPDATE payments SET payment_type=@payment_type, payment_date=@payment_date, party_name=@party_name,
        vendor_id=@vendor_id, expense_id=@expense_id, amount=@amount, payment_mode=@payment_mode,
        reference_number=@reference_number, description=@description, file_path=@file_path,
        updated_at=datetime('now') WHERE id=@id`
    ).run({ ...data, file_path: filePath, id });
    res.json(db.prepare(`${SELECT} WHERE p.id = ?`).get(id));
  })
);

router.delete(
  '/:id',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Payment not found');
    removeUpload(existing.file_path);
    db.prepare('DELETE FROM payments WHERE id = ?').run(id);
    res.json({ ok: true });
  })
);

function removeUpload(relPath) {
  if (!relPath) return;
  const abs = path.join(config.uploadDir, relPath.replace(/^\/uploads\//, ''));
  fs.promises.unlink(abs).catch(() => {});
}

module.exports = router;
