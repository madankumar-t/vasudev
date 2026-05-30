const path = require('path');
const express = require('express');
const cors = require('cors');
const config = require('./config');
require('./db'); // initialise schema on boot

const { notFound, errorHandler } = require('./middleware/error');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const { router: projectRoutes } = require('./routes/project');
const categoryRoutes = require('./routes/categories');
const vendorRoutes = require('./routes/vendors');
const expenseRoutes = require('./routes/expenses');
const progressRoutes = require('./routes/progress');
const paymentRoutes = require('./routes/payments');
const reportRoutes = require('./routes/reports');

const app = express();

app.use(
  cors({
    origin: (origin, cb) => {
      // Allow same-origin / tools with no origin and any configured client origin.
      if (!origin || config.clientOrigins.includes(origin)) return cb(null, true);
      return cb(null, true); // local-only app: be permissive on localhost
    },
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files. This is a local single-project app, so files are served
// statically (filenames are randomized) to keep <img>/<a> display simple.
app.use('/uploads', express.static(config.uploadDir));

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/project', projectRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/vendors', vendorRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/reports', reportRoutes);

app.use('/api', notFound);
app.use(errorHandler);

const server = app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`[server] Construction Expense & Progress Manager API on http://localhost:${config.port}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    // eslint-disable-next-line no-console
    console.error(
      `\n[server] Port ${config.port} is already in use.\n` +
        `         Another instance is probably still running. Free the port and retry:\n` +
        `         Windows : npx kill-port ${config.port}   (or change SERVER_PORT in server/.env)\n` +
        `         macOS/Linux : lsof -ti:${config.port} | xargs kill\n`
    );
    process.exit(1);
  }
  throw err;
});
