require('dotenv').config();
const { loadEnv } = require('./config/env');
const { connectDatabase } = require('./config/database');
const app = require('./app');

async function start() {
  loadEnv();
  const demoMode = process.env.DEMO_MODE === 'true';
  const mysqlMode = process.env.DATABASE_MODE === 'mysql';
  if (mysqlMode) {
    await require('./config/mysql').connectMysql();
  } else if (!demoMode) {
    await connectDatabase();
  }
  const port = Number(process.env.PORT) || 3000;
  const mode = demoMode ? 'in-memory demo mode' : mysqlMode ? 'local MySQL mode' : 'MongoDB mode';
  app.listen(port, '0.0.0.0', () => console.log(`Campus Maker Loan API (${mode}) listening on port ${port}`));
}

start().catch((error) => {
  console.error('Failed to start API:', error.message);
  process.exitCode = 1;
});
