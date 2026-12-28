require('dotenv').config();
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { connectMysql, disconnectMysql, getMysqlPool } = require('./src/config/mysql');

async function seed() {
  const passwords = {
    borrower: process.env.SEED_BORROWER_PASSWORD,
    attendant: process.env.SEED_ATTENDANT_PASSWORD,
    admin: process.env.SEED_ADMIN_PASSWORD,
  };
  if (Object.values(passwords).some((value) => !value || value.length < 8)) {
    throw new Error('Set SEED_BORROWER_PASSWORD, SEED_ATTENDANT_PASSWORD, and SEED_ADMIN_PASSWORD (8+ characters) in backend/.env');
  }

  await connectMysql();
  const pool = getMysqlPool();
  const accounts = [
    { name: 'Sample Student', email: 'student@example.edu', role: 'borrower', password: passwords.borrower },
    { name: 'Sample Lab Attendant', email: 'attendant@example.edu', role: 'attendant', password: passwords.attendant },
    { name: 'Campus Administrator', email: 'admin@example.edu', role: 'admin', password: passwords.admin },
  ];
  const userIds = {};
  for (const account of accounts) {
    const passwordHash = await bcrypt.hash(account.password, 12);
    const id = crypto.randomUUID();
    await pool.execute(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash), role = VALUES(role)`,
      [id, account.name, account.email, passwordHash, account.role],
    );
    const [rows] = await pool.execute('SELECT id FROM users WHERE email = ?', [account.email]);
    userIds[account.role] = rows[0].id;
  }

  const examples = [
    { name: 'Digital Oscilloscope', category: 'Electronics', lab: 'Engineering Lab', bay: 'E-01', stock: 4, capacity: 8, description: 'Four-channel digital oscilloscope for electronics projects.' },
    { name: 'Robotics Kit', category: 'Robotics', lab: 'Engineering Lab', bay: 'R-02', stock: 6, capacity: 8, description: 'Programmable robotics kit with sensors and motors.' },
    { name: 'Desktop 3D Printer', category: 'Fabrication', lab: 'Maker Space', bay: 'F-01', stock: 2, capacity: 4, description: 'FDM printer for rapid prototyping and fabrication.' },
    { name: 'Camera Kit', category: 'Media', lab: 'Media Lab', bay: 'M-03', stock: 5, capacity: 6, description: 'Mirrorless camera kit with tripod and lighting accessories.' },
  ];
  const startsAt = new Date(Date.now() - 60 * 60 * 1000);
  const endsAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  for (const item of examples) {
    const bayId = crypto.randomUUID();
    await pool.execute(
      `INSERT INTO lab_bays (id, lab_name, bay_name, capacity)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [bayId, item.lab, item.bay, item.capacity],
    );
    const [bayRows] = await pool.execute(
      'SELECT id FROM lab_bays WHERE lab_name = ? AND bay_name = ?',
      [item.lab, item.bay],
    );
    const equipmentId = crypto.randomUUID();
    await pool.execute(
      `INSERT INTO equipment (id, name, description, category, lab_bay_id, attendant_id, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [equipmentId, item.name, item.description, item.category, bayRows[0].id, userIds.attendant, item.stock],
    );
    const [equipmentRows] = await pool.execute(
      'SELECT id FROM equipment WHERE name = ? AND lab_bay_id = ?',
      [item.name, bayRows[0].id],
    );
    const [windowRows] = await pool.execute(
      'SELECT id FROM availability_windows WHERE equipment_id = ? LIMIT 1',
      [equipmentRows[0].id],
    );
    if (!windowRows.length) {
      await pool.execute(
        'INSERT INTO availability_windows (id, equipment_id, starts_at, ends_at) VALUES (?, ?, ?, ?)',
        [crypto.randomUUID(), equipmentRows[0].id, startsAt, endsAt],
      );
    }
  }
  console.log('XAMPP MySQL seed data is ready.');
  console.log('Accounts: student@example.edu, attendant@example.edu, admin@example.edu.');
  console.log('Use the respective SEED_*_PASSWORD values from backend/.env to sign in.');
}

seed()
  .catch((error) => {
    console.error('MySQL seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => disconnectMysql().catch((error) => {
    console.error('Failed to close MySQL connection:', error.message);
    process.exitCode = 1;
  }));
