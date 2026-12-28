const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const authRoutes = require('./routes/auth');
const equipmentRoutes = require('./routes/equipment');
const borrowerRoutes = require('./routes/borrower');
const attendantRoutes = require('./routes/attendant');
const adminRoutes = require('./routes/admin');
const { authenticate } = require('./middleware/auth');

const app = express();
// Render terminates HTTPS at one reverse proxy; keep rate limiting per client.
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(',').map((value) => value.trim()) : true,
}));
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  req.body = req.body || {};
  next();
});
if (process.env.DEMO_MODE === 'true') {
  const { demoRouter } = require('./demo/api');
  app.use('/api', demoRouter);
} else if (process.env.DATABASE_MODE === 'mysql') {
  const mysqlRouter = require('./mysqlApi');
  app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }));
  app.use('/api', mysqlRouter);
} else {
  app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }), authRoutes);
  app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
      status: connected ? 'ok' : 'unavailable',
      database: connected ? 'connected' : 'disconnected',
    });
  });
  app.use('/api/equipment', equipmentRoutes);
  app.use('/api/borrower', borrowerRoutes);
  app.use('/api/attendant', attendantRoutes);
  app.use('/api/admin', adminRoutes);
  app.get('/api/me', authenticate, (req, res) => res.json({ user: req.user }));
}

app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.name === 'ValidationError') {
    return res.status(400).json({ error: error.message });
  }
  if (error.code === 11000) {
    return res.status(409).json({ error: 'A record with these details already exists' });
  }
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: status >= 500 ? 'An unexpected server error occurred' : error.message });
});

module.exports = app;
