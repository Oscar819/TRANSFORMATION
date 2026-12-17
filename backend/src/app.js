require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const authRoutes = require('./routes/auth');
const memberRoutes = require('./routes/members');
const duesAndLeviesRoutes = require('./routes/duesAndLevies');
const paymentRoutes = require('./routes/payments');
const dashboardRoutes = require('./routes/dashboardAndReports');
const smsAndAuditRoutes = require('./routes/smsAndAudit');

function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'Transformation Ashanti Welfare API' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/members', memberRoutes);
  app.use('/api', duesAndLeviesRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/reports', dashboardRoutes);
  app.use('/api', smsAndAuditRoutes);

  // Serve built frontend when deployed as a single Render Web Service
  const distDir = path.join(__dirname, '../../frontend/dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}

module.exports = { createApp };
