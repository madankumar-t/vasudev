const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const config = require('../config');
const { authRequired, canWrite, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { makeUploader, relativeUploadPath } = require('../middleware/upload');
const { requireDate, requireAmount, requireString, clean, oneOf, toIntOrNull } = require('../validate');

const router = express.Router();
const upload = makeUploader('expenses');
const STATUS = ['Paid', 'Partial', 'Pending'];
const MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

const SELECT = `
  SELECT e.*, c.name AS category_name, v.name AS vendor_name, u.name AS created_by_name
  FROM expenses e
  LEFT JOIN categories c ON c.id = e.category_id
  LEFT JOIN vendors v ON v.id = e.vendor_id
  LEFT JOIN users u ON u.id = e.created_by
`;

// GET /api/expenses — supports search + filters and returns a filtered total.
router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    const where = [];
    const params = {};

    if (req.query.category_id) {
      where.push('e.category_id = @category_id');
      params.category_id = parseInt(req.query.category_id, 10);
    }
    if (req.query.vendor_id) {
      where.push('e.vendor_id = @vendor_id');
      params.vendor_id = parseInt(req.query.vendor_id, 10);
    }
    if (req.query.payment_status) {
      where.push('e.payment_status = @payment_status');
      params.payment_status = req.query.payment_status;
    }
    if (req.query.from) {
      where.push('date(e.expense_date) >= date(@from)');
      params.from = req.query.from;
    }
    if (req.query.to) {
      where.push('date(e.expense_date) <= date(@to)');
      params.to = req.query.to;
    }
    if (req.query.search) {
      where.push('(e.description LIKE @q OR e.subcategory LIKE @q OR e.reference_number LIKE @q OR v.name LIKE @q)');
      params.q = `%${req.query.search}%`;
    }

    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db.prepare(`${SELECT} ${clause} ORDER BY date(e.expense_date) DESC, e.id DESC`).all(params);
    const total = rows.reduce((sum, r) => sum + r.amount, 0);
    res.json({ expenses: rows, total, count: rows.length });
  })
);

router.get(
  '/:id',
  authRequired,
  asyncHandler(async (req, res) => {
    const row = db.prepare(`${SELECT} WHERE e.id = ?`).get(parseInt(req.params.id, 10));
    if (!row) throw httpError(404, 'Expense not found');
    res.json(row);
  })
);

function parseExpenseBody(body) {
  return {
    expense_date: requireDate(body.expense_date, 'Expense date'),
    category_id: toIntOrNull(body.category_id),
    subcategory: clean(body.subcategory),
    vendor_id: toIntOrNull(body.vendor_id),
    description: clean(body.description),
    amount: requireAmount(body.amount),
    payment_status: oneOf(body.payment_status, STATUS, 'Payment status') || 'Pending',
    payment_mode: oneOf(body.payment_mode, MODES, 'Payment mode'),
    reference_number: clean(body.reference_number),
    notes: clean(body.notes),
  };
}

router.post(
  '/',
  authRequired,
  canWrite,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const data = parseExpenseBody(req.body);
    const filePath = req.file ? relativeUploadPath('expenses', req.file.filename) : null;
    const info = db
      .prepare(
        `INSERT INTO expenses
         (expense_date, category_id, subcategory, vendor_id, description, amount, payment_status,
          payment_mode, reference_number, file_path, notes, created_by)
         VALUES (@expense_date, @category_id, @subcategory, @vendor_id, @description, @amount,
          @payment_status, @payment_mode, @reference_number, @file_path, @notes, @created_by)`
      )
      .run({ ...data, file_path: filePath, created_by: req.user.id });
    res.status(201).json(db.prepare(`${SELECT} WHERE e.id = ?`).get(info.lastInsertRowid));
  })
);

router.put(
  '/:id',
  authRequired,
  canWrite,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Expense not found');

    const data = parseExpenseBody(req.body);
    let filePath = existing.file_path;
    if (req.file) {
      removeUpload(existing.file_path);
      filePath = relativeUploadPath('expenses', req.file.filename);
    } else if (clean(req.body.remove_file) === 'true') {
      removeUpload(existing.file_path);
      filePath = null;
    }

    db.prepare(
      `UPDATE expenses SET expense_date=@expense_date, category_id=@category_id, subcategory=@subcategory,
        vendor_id=@vendor_id, description=@description, amount=@amount, payment_status=@payment_status,
        payment_mode=@payment_mode, reference_number=@reference_number, file_path=@file_path, notes=@notes,
        updated_at=datetime('now') WHERE id=@id`
    ).run({ ...data, file_path: filePath, id });

    res.json(db.prepare(`${SELECT} WHERE e.id = ?`).get(id));
  })
);

router.delete(
  '/:id',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Expense not found');
    removeUpload(existing.file_path);
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    res.json({ ok: true });
  })
);

// Deletes the physical file for a stored /uploads/... path (best effort).
function removeUpload(relPath) {
  if (!relPath) return;
  const abs = path.join(config.uploadDir, relPath.replace(/^\/uploads\//, ''));
  fs.promises.unlink(abs).catch(() => {});
}

module.exports = router;
