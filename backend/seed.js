require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDatabase } = require('./src/config/database');
const User = require('./src/models/User');
const Equipment = require('./src/models/Equipment');
const LabBay = require('./src/models/LabBay');

async function seed() {
  const passwords = {
    borrower: process.env.SEED_BORROWER_PASSWORD,
    attendant: process.env.SEED_ATTENDANT_PASSWORD,
    admin: process.env.SEED_ADMIN_PASSWORD,
  };
  if (Object.values(passwords).some((value) => !value || value.length < 8)) {
    throw new Error('Set SEED_BORROWER_PASSWORD, SEED_ATTENDANT_PASSWORD, and SEED_ADMIN_PASSWORD (8+ characters) before seeding');
  }
  await connectDatabase();
  const accountSpecs = [
    { name: 'Sample Student', email: 'student@example.edu', role: 'borrower', password: passwords.borrower },
    { name: 'Second Student', email: 'student2@example.edu', role: 'borrower', password: passwords.borrower },
    { name: 'Sample Lab Attendant', email: 'attendant@example.edu', role: 'attendant', password: passwords.attendant },
    { name: 'Campus Administrator', email: 'admin@example.edu', role: 'admin', password: passwords.admin },
  ];
  const users = {};
  for (const spec of accountSpecs) {
    const passwordHash = await bcrypt.hash(spec.password, 12);
    users[spec.role] = await User.findOneAndUpdate(
      { email: spec.email },
      { $set: { name: spec.name, role: spec.role, passwordHash } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }

  const examples = [
    { name: 'Digital Oscilloscope', category: 'Electronics', labName: 'Engineering Lab', bayName: 'E-01', stock: 4, capacity: 8 },
    { name: 'Robotics Kit', category: 'Robotics', labName: 'Engineering Lab', bayName: 'R-02', stock: 6, capacity: 8 },
    { name: 'Desktop 3D Printer', category: 'Fabrication', labName: 'Maker Space', bayName: 'F-01', stock: 2, capacity: 4 },
    { name: 'Camera Kit', category: 'Media', labName: 'Media Lab', bayName: 'M-03', stock: 5, capacity: 6 },
  ];
  const startsAt = new Date(Date.now() - 60 * 60 * 1000);
  const endsAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  for (const item of examples) {
    await LabBay.findOneAndUpdate(
      { labName: item.labName, bayName: item.bayName },
      { $setOnInsert: { capacity: item.capacity } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    await Equipment.findOneAndUpdate(
      { name: item.name, labName: item.labName, bayName: item.bayName },
      {
        $setOnInsert: {
          category: item.category,
          stock: item.stock,
          attendant: users.attendant._id,
          description: `Sample ${item.category.toLowerCase()} equipment for campus loans.`,
          windows: [{ startsAt, endsAt }],
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }
  console.log('Seed data created. Sample account emails: student@example.edu, student2@example.edu, attendant@example.edu, admin@example.edu.');
}

seed()
  .catch((error) => {
    console.error('Seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => mongoose.disconnect());
