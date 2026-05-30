const bcrypt = require('bcryptjs');
const db = require('./db');

const DEFAULT_CATEGORIES = [
  'Cement', 'Steel', 'Bricks/Blocks', 'Sand', 'Aggregates', 'Concrete',
  'Electrical', 'Plumbing', 'Wood/Carpentry', 'Tiles/Flooring', 'Paint',
  'Doors/Windows', 'Labour', 'Contractor', 'Machinery/Equipment', 'Transport',
  'Permits/Approvals', 'Tools', 'Safety Items', 'Miscellaneous',
];

const DEFAULT_USERS = [
  { name: 'Administrator', username: 'admin', password: 'admin123', role: 'admin' },
  { name: 'Account Manager', username: 'accountant', password: 'accountant123', role: 'accountant' },
  { name: 'Read Only User', username: 'readonly', password: 'readonly123', role: 'readonly' },
];

const SAMPLE_VENDORS = [
  { name: 'Sri Balaji Cement Suppliers', type: 'Vendor', phone: '9876500001', address: 'Industrial Area, Phase 1' },
  { name: 'Royal Steel Traders', type: 'Vendor', phone: '9876500002', address: 'Metal Market Road' },
  { name: 'Ramesh Masonry Team', type: 'Labour', phone: '9876500003', address: 'Site Camp' },
  { name: 'PowerLine Electricals', type: 'Vendor', phone: '9876500004', address: 'Main Bazaar' },
  { name: 'Kumar Civil Contractor', type: 'Contractor', phone: '9876500005', address: 'Builder Colony' },
];

function resetTables() {
  // Order matters because of foreign keys.
  db.exec(`
    DELETE FROM payments;
    DELETE FROM progress_photos;
    DELETE FROM expenses;
    DELETE FROM vendors;
    DELETE FROM categories;
    DELETE FROM project;
    DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);
}

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function seed() {
  const tx = db.transaction(() => {
    resetTables();

    // Users
    const insertUser = db.prepare('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)');
    const userIds = {};
    for (const u of DEFAULT_USERS) {
      const info = insertUser.run(u.name, u.username, bcrypt.hashSync(u.password, 10), u.role);
      userIds[u.username] = info.lastInsertRowid;
    }

    // Project
    db.prepare(
      `INSERT INTO project (project_name, client_name, site_location, start_date, estimated_budget, notes)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      'Green Valley Residence',
      'Mr. & Mrs. Sharma',
      'Plot 42, Green Valley Layout, Bengaluru',
      daysAgo(120),
      5000000,
      'G+2 residential building. Phase: structural work in progress.'
    );

    // Categories
    const insertCat = db.prepare('INSERT INTO categories (name, type) VALUES (?, ?)');
    const catIds = {};
    for (const name of DEFAULT_CATEGORIES) {
      const info = insertCat.run(name, 'expense');
      catIds[name] = info.lastInsertRowid;
    }

    // Vendors
    const insertVendor = db.prepare('INSERT INTO vendors (name, type, phone, address) VALUES (?, ?, ?, ?)');
    const vendorIds = SAMPLE_VENDORS.map((v) => insertVendor.run(v.name, v.type, v.phone, v.address).lastInsertRowid);

    // Expenses
    const insertExpense = db.prepare(
      `INSERT INTO expenses (expense_date, category_id, subcategory, vendor_id, description, amount,
        payment_status, payment_mode, reference_number, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const sampleExpenses = [
      [daysAgo(90), catIds['Cement'], 'OPC 53 Grade', vendorIds[0], '200 bags cement', 78000, 'Paid', 'Bank Transfer', 'INV-C-101'],
      [daysAgo(85), catIds['Steel'], 'TMT 12mm', vendorIds[1], '3 tonnes TMT bars', 195000, 'Partial', 'Cheque', 'INV-S-220'],
      [daysAgo(70), catIds['Labour'], 'Masonry', vendorIds[2], 'Brickwork ground floor', 60000, 'Paid', 'Cash', 'LAB-07'],
      [daysAgo(45), catIds['Electrical'], 'Wiring', vendorIds[3], 'Concealed wiring material', 42000, 'Pending', 'UPI', 'INV-E-310'],
      [daysAgo(30), catIds['Contractor'], 'Slab work', vendorIds[4], 'First floor slab casting', 150000, 'Partial', 'Bank Transfer', 'CON-12'],
      [daysAgo(15), catIds['Sand'], 'M-Sand', vendorIds[0], '2 loads M-sand', 24000, 'Paid', 'Cash', 'INV-SA-55'],
    ];
    const expenseIds = sampleExpenses.map((e) => insertExpense.run(...e, userIds.admin).lastInsertRowid);

    // Payments
    const insertPayment = db.prepare(
      `INSERT INTO payments (payment_type, payment_date, party_name, vendor_id, expense_id, amount,
        payment_mode, reference_number, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertPayment.run('client_in', daysAgo(100), 'Mr. & Mrs. Sharma', null, null, 1500000, 'Bank Transfer', 'CLT-001', 'Advance payment', userIds.admin);
    insertPayment.run('client_in', daysAgo(40), 'Mr. & Mrs. Sharma', null, null, 1000000, 'Bank Transfer', 'CLT-002', 'Second installment', userIds.admin);
    insertPayment.run('vendor_out', daysAgo(88), SAMPLE_VENDORS[0].name, vendorIds[0], expenseIds[0], 78000, 'Bank Transfer', 'PAY-001', 'Cement payment', userIds.accountant);
    insertPayment.run('vendor_out', daysAgo(80), SAMPLE_VENDORS[1].name, vendorIds[1], expenseIds[1], 100000, 'Cheque', 'PAY-002', 'Steel part payment', userIds.accountant);
    insertPayment.run('vendor_out', daysAgo(68), SAMPLE_VENDORS[2].name, vendorIds[2], expenseIds[2], 60000, 'Cash', 'PAY-003', 'Masonry labour', userIds.accountant);

    // Progress photos (metadata only; no physical files in the seed)
    const insertProgress = db.prepare(
      `INSERT INTO progress_photos (progress_date, title, description, building_area, file_path, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertProgress.run(daysAgo(95), 'Foundation completed', 'Footing and plinth beam done', 'Foundation', null, userIds.admin);
    insertProgress.run(daysAgo(65), 'Ground floor walls', 'Brickwork up to lintel level', 'Ground Floor', null, userIds.accountant);
    insertProgress.run(daysAgo(28), 'First floor slab', 'Slab casting completed', 'First Floor', null, userIds.admin);
  });

  tx();
  console.log('[seed] Database seeded successfully.');
  console.log('[seed] Login with: admin/admin123, accountant/accountant123, readonly/readonly123');
}

seed();
