const express = require('express');
const db = require('../db');
const { authRequired } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/error');
const { getProject } = require('./project');

const router = express.Router();
router.use(authRequired);

const sum = (sql, params = {}) => db.prepare(sql).get(params).total || 0;

// Builds a date WHERE clause + params object from ?from/?to query strings.
function dateRange(query, column) {
  const where = [];
  const params = {};
  if (query.from) {
    where.push(`date(${column}) >= date(@from)`);
    params.from = query.from;
  }
  if (query.to) {
    where.push(`date(${column}) <= date(@to)`);
    params.to = query.to;
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

// ---- Dashboard ----------------------------------------------------------
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const project = getProject();
    const totalExpenses = sum('SELECT COALESCE(SUM(amount),0) AS total FROM expenses');
    const clientReceived = sum(`SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE payment_type='client_in'`);
    const vendorPaid = sum(`SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE payment_type='vendor_out'`);

    const expenseByCategory = db
      .prepare(
        `SELECT COALESCE(c.name,'Uncategorized') AS category, SUM(e.amount) AS amount
         FROM expenses e LEFT JOIN categories c ON c.id = e.category_id
         GROUP BY e.category_id ORDER BY amount DESC`
      )
      .all();

    const monthlyExpenses = db
      .prepare(
        `SELECT strftime('%Y-%m', expense_date) AS month, SUM(amount) AS amount
         FROM expenses GROUP BY month ORDER BY month DESC LIMIT 12`
      )
      .all();

    const recentExpenses = db
      .prepare(
        `SELECT e.id, e.expense_date, e.amount, e.payment_status, c.name AS category_name, v.name AS vendor_name
         FROM expenses e LEFT JOIN categories c ON c.id=e.category_id LEFT JOIN vendors v ON v.id=e.vendor_id
         ORDER BY e.id DESC LIMIT 5`
      )
      .all();

    const recentPayments = db
      .prepare(
        `SELECT p.id, p.payment_type, p.payment_date, p.amount, p.party_name, v.name AS vendor_name
         FROM payments p LEFT JOIN vendors v ON v.id=p.vendor_id ORDER BY p.id DESC LIMIT 5`
      )
      .all();

    const recentProgress = db
      .prepare(
        `SELECT id, progress_date, title, building_area, file_path FROM progress_photos ORDER BY id DESC LIMIT 5`
      )
      .all();

    res.json({
      project,
      summary: {
        estimatedBudget: project.estimated_budget || 0,
        totalExpenses,
        clientReceived,
        vendorPaid,
        budgetBalance: (project.estimated_budget || 0) - totalExpenses,
        clientVsExpense: clientReceived - totalExpenses,
        clientVsVendor: clientReceived - vendorPaid,
        pendingBalance: (project.estimated_budget || 0) - totalExpenses,
      },
      expenseByCategory,
      monthlyExpenses,
      recentExpenses,
      recentPayments,
      recentProgress,
    });
  })
);

// ---- Expense report -----------------------------------------------------
function expenseReport(query) {
  const { clause, params } = dateRange(query, 'e.expense_date');
  const byCategory = db
    .prepare(
      `SELECT COALESCE(c.name,'Uncategorized') AS category, COUNT(*) AS count, SUM(e.amount) AS amount
       FROM expenses e LEFT JOIN categories c ON c.id=e.category_id ${clause}
       GROUP BY e.category_id ORDER BY amount DESC`
    )
    .all(params);
  const byVendor = db
    .prepare(
      `SELECT COALESCE(v.name,'No vendor') AS vendor, COUNT(*) AS count, SUM(e.amount) AS amount
       FROM expenses e LEFT JOIN vendors v ON v.id=e.vendor_id ${clause}
       GROUP BY e.vendor_id ORDER BY amount DESC`
    )
    .all(params);
  const total = byCategory.reduce((s, r) => s + r.amount, 0);
  return { byCategory, byVendor, total };
}

router.get('/expenses', asyncHandler(async (req, res) => res.json(expenseReport(req.query))));

// ---- Daily progress report ---------------------------------------------
router.get(
  '/daily-progress',
  asyncHandler(async (req, res) => {
    const { clause, params } = dateRange(req.query, 'p.progress_date');
    const rows = db
      .prepare(
        `SELECT p.progress_date, p.title, p.description, p.building_area, p.file_path, u.name AS uploaded_by_name
         FROM progress_photos p LEFT JOIN users u ON u.id=p.uploaded_by ${clause}
         ORDER BY date(p.progress_date) DESC, p.id DESC`
      )
      .all(params);
    res.json({ entries: rows });
  })
);

// ---- Payment balance report --------------------------------------------
function paymentBalanceReport(query) {
  const { clause, params } = dateRange(query, 'payment_date');
  const totalIn = sum(
    `SELECT COALESCE(SUM(amount),0) AS total FROM payments ${clause ? clause + ' AND' : 'WHERE'} payment_type='client_in'`,
    params
  );
  const totalOut = sum(
    `SELECT COALESCE(SUM(amount),0) AS total FROM payments ${clause ? clause + ' AND' : 'WHERE'} payment_type='vendor_out'`,
    params
  );
  const byMode = db
    .prepare(
      `SELECT payment_type, COALESCE(payment_mode,'Unspecified') AS mode, SUM(amount) AS amount, COUNT(*) AS count
       FROM payments ${clause} GROUP BY payment_type, payment_mode ORDER BY payment_type, amount DESC`
    )
    .all(params);
  return { totalIn, totalOut, balance: totalIn - totalOut, byMode };
}

router.get('/payment-balance', asyncHandler(async (req, res) => res.json(paymentBalanceReport(req.query))));

// ---- Vendor-wise report -------------------------------------------------
function vendorWiseReport() {
  const rows = db
    .prepare(
      `SELECT v.id, v.name, v.type,
        COALESCE((SELECT SUM(amount) FROM expenses WHERE vendor_id=v.id),0) AS total_expense,
        COALESCE((SELECT SUM(amount) FROM payments WHERE vendor_id=v.id AND payment_type='vendor_out'),0) AS total_paid
       FROM vendors v ORDER BY total_expense DESC`
    )
    .all();
  return rows.map((r) => ({ ...r, pending: Math.max(0, r.total_expense - r.total_paid) }));
}

router.get('/vendor-wise', asyncHandler(async (req, res) => res.json({ vendors: vendorWiseReport() })));

// ---- Monthly summary report --------------------------------------------
function monthlySummaryReport() {
  const months = db
    .prepare(
      `SELECT month FROM (
        SELECT strftime('%Y-%m', expense_date) AS month FROM expenses
        UNION SELECT strftime('%Y-%m', payment_date) FROM payments
      ) WHERE month IS NOT NULL ORDER BY month DESC`
    )
    .all()
    .map((r) => r.month);

  return months.map((month) => {
    const expenses = sum(`SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE strftime('%Y-%m', expense_date)=@m`, { m: month });
    const clientIn = sum(`SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE payment_type='client_in' AND strftime('%Y-%m', payment_date)=@m`, { m: month });
    const vendorOut = sum(`SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE payment_type='vendor_out' AND strftime('%Y-%m', payment_date)=@m`, { m: month });
    return { month, expenses, clientIn, vendorOut, netBalance: clientIn - vendorOut };
  });
}

router.get('/monthly-summary', asyncHandler(async (req, res) => res.json({ months: monthlySummaryReport() })));

// ---- CSV exports --------------------------------------------------------
function toCsv(headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(',')];
  for (const row of rows) lines.push(row.map(esc).join(','));
  return lines.join('\n');
}

function sendCsv(res, filename, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}

router.get(
  '/expenses/export',
  asyncHandler(async (req, res) => {
    const { clause, params } = dateRange(req.query, 'e.expense_date');
    const rows = db
      .prepare(
        `SELECT e.id, e.expense_date, c.name AS category, e.subcategory, v.name AS vendor, e.description,
          e.amount, e.payment_status, e.payment_mode, e.reference_number
         FROM expenses e LEFT JOIN categories c ON c.id=e.category_id LEFT JOIN vendors v ON v.id=e.vendor_id
         ${clause} ORDER BY date(e.expense_date) DESC, e.id DESC`
      )
      .all(params);
    const csv = toCsv(
      ['ID', 'Date', 'Category', 'Subcategory', 'Vendor', 'Description', 'Amount', 'Status', 'Mode', 'Reference'],
      rows.map((r) => [r.id, r.expense_date, r.category, r.subcategory, r.vendor, r.description, r.amount, r.payment_status, r.payment_mode, r.reference_number])
    );
    sendCsv(res, 'expenses.csv', csv);
  })
);

router.get(
  '/payments/export',
  asyncHandler(async (req, res) => {
    const { clause, params } = dateRange(req.query, 'p.payment_date');
    const rows = db
      .prepare(
        `SELECT p.id, p.payment_type, p.payment_date, p.party_name, v.name AS vendor, p.amount,
          p.payment_mode, p.reference_number, p.description
         FROM payments p LEFT JOIN vendors v ON v.id=p.vendor_id ${clause}
         ORDER BY date(p.payment_date) DESC, p.id DESC`
      )
      .all(params);
    const csv = toCsv(
      ['ID', 'Type', 'Date', 'Party', 'Vendor', 'Amount', 'Mode', 'Reference', 'Description'],
      rows.map((r) => [r.id, r.payment_type === 'client_in' ? 'Client Received' : 'Vendor/Labour Paid', r.payment_date, r.party_name, r.vendor, r.amount, r.payment_mode, r.reference_number, r.description])
    );
    sendCsv(res, 'payments.csv', csv);
  })
);

router.get(
  '/vendor-wise/export',
  asyncHandler(async (req, res) => {
    const rows = vendorWiseReport();
    const csv = toCsv(
      ['Name', 'Type', 'Total Expense', 'Total Paid', 'Pending'],
      rows.map((r) => [r.name, r.type, r.total_expense, r.total_paid, r.pending])
    );
    sendCsv(res, 'vendor-wise.csv', csv);
  })
);

router.get(
  '/monthly-summary/export',
  asyncHandler(async (req, res) => {
    const rows = monthlySummaryReport();
    const csv = toCsv(
      ['Month', 'Expenses', 'Client Received', 'Vendor/Labour Paid', 'Net Balance'],
      rows.map((r) => [r.month, r.expenses, r.clientIn, r.vendorOut, r.netBalance])
    );
    sendCsv(res, 'monthly-summary.csv', csv);
  })
);

module.exports = router;
