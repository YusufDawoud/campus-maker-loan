const crypto = require('node:crypto');
const express = require('express');
const { HttpError } = require('../utils/errors');

const router = express.Router();
const captchaChallenges = new Map();
const verificationChallenges = new Map();
const sessions = new Map();
const bayCapacities = new Map();

let users;
let equipment;
let loans;

function resetDemoData() {
  const now = Date.now();
  users = [
    { id: 'demo-student', name: 'Sample Student', email: 'student@example.edu', role: 'borrower' },
    { id: 'demo-attendant', name: 'Sample Lab Attendant', email: 'attendant@example.edu', role: 'attendant' },
    { id: 'demo-admin', name: 'Campus Administrator', email: 'admin@example.edu', role: 'admin' },
  ];
  const windows = [{
    startsAt: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString(),
    endsAt: new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString(),
  }];
  equipment = [
    { _id: 'demo-equipment-scope', name: 'Digital Oscilloscope', description: 'Four-channel digital oscilloscope for electronics projects.', category: 'Electronics', labName: 'Engineering Lab', bayName: 'E-01', bayId: 'demo-bay-electronics', bayCapacity: 8, stock: 4, windows: structuredClone(windows), attendant: 'demo-attendant' },
    { _id: 'demo-equipment-robotics', name: 'Robotics Kit', description: 'Programmable robotics kit with sensors and motors.', category: 'Robotics', labName: 'Engineering Lab', bayName: 'R-02', bayId: 'demo-bay-robotics', bayCapacity: 8, stock: 6, windows: structuredClone(windows), attendant: 'demo-attendant' },
    { _id: 'demo-equipment-printer', name: 'Desktop 3D Printer', description: 'FDM printer for rapid prototyping and fabrication.', category: 'Fabrication', labName: 'Maker Space', bayName: 'F-01', bayId: 'demo-bay-fabrication', bayCapacity: 4, stock: 2, windows: structuredClone(windows), attendant: 'demo-attendant' },
    { _id: 'demo-equipment-camera', name: 'Camera Kit', description: 'Mirrorless camera kit with tripod and lighting accessories.', category: 'Media', labName: 'Media Lab', bayName: 'M-03', bayId: 'demo-bay-media', bayCapacity: 6, stock: 5, windows: structuredClone(windows), attendant: 'demo-attendant' },
  ];
  loans = [];
  captchaChallenges.clear();
  verificationChallenges.clear();
  sessions.clear();
  bayCapacities.clear();
  for (const item of equipment) {
    bayCapacities.set(item.bayId, {
      id: item.bayId,
      labName: item.labName,
      bayName: item.bayName,
      capacity: item.bayCapacity,
    });
  }
}

resetDemoData();

function publicEquipment(item) {
  const { attendant, ...details } = item;
  return { ...details, windows: item.windows.map((window) => ({ ...window })) };
}

function userById(id) {
  return users.find((user) => user.id === id);
}

function requireUser(req, res, roles = []) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const userId = sessions.get(token);
  const user = userById(userId);
  if (!user) {
    res.status(401).json({ error: 'Demo session is missing or expired. Sign in again.' });
    return null;
  }
  if (roles.length && !roles.includes(user.role)) {
    res.status(403).json({ error: 'You are not allowed to perform this action' });
    return null;
  }
  return { ...user, sub: user.id };
}

function consumeCaptcha(req, res) {
  const id = String(req.body.captchaId || '');
  const challenge = captchaChallenges.get(id);
  captchaChallenges.delete(id);
  if (!challenge || challenge.expiresAt <= Date.now() ||
      String(req.body.captchaAnswer).trim() !== challenge.answer) {
    res.status(400).json({ error: 'CAPTCHA answer is incorrect or expired' });
    return false;
  }
  return true;
}

function intervalsOverlap(firstStart, firstEnd, secondStart, secondEnd) {
  return new Date(firstStart) < new Date(secondEnd) &&
    new Date(firstEnd) > new Date(secondStart);
}

function matchingLoans(start, end, predicate = () => true) {
  const now = Date.now();
  return loans.filter((loan) =>
    loan.status !== 'completed' &&
    new Date(loan.endsAt).getTime() > now &&
    new Date(loan.startsAt) < new Date(end) &&
    new Date(loan.endsAt) > new Date(start) &&
    predicate(loan)
  );
}

function peakUnits(reservations, start, end) {
  const events = [];
  const rangeStart = new Date(start).getTime();
  const rangeEnd = new Date(end).getTime();
  for (const reservation of reservations) {
    const clippedStart = Math.max(rangeStart, new Date(reservation.startsAt).getTime());
    const clippedEnd = Math.min(rangeEnd, new Date(reservation.endsAt).getTime());
    if (clippedStart < clippedEnd) events.push([clippedStart, 1], [clippedEnd, -1]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let peak = 0;
  for (const [, change] of events) {
    current += change;
    peak = Math.max(peak, current);
  }
  return peak;
}

function fitsWindow(item, start, end) {
  return item.windows.some((window) =>
    new Date(window.startsAt) <= new Date(start) &&
    new Date(window.endsAt) >= new Date(end)
  );
}

function capacityFor(item) {
  return bayCapacities.get(item.bayId)?.capacity ?? item.bayCapacity;
}

function availableUnits(item, start, end) {
  const sameItem = matchingLoans(start, end, (loan) => loan.equipmentId === item._id);
  const sameBay = matchingLoans(start, end, (loan) => loan.bayId === item.bayId);
  const stockRemaining = item.stock - peakUnits(sameItem, start, end);
  const bayRemaining = capacityFor(item) - peakUnits(sameBay, start, end);
  return Math.min(stockRemaining, bayRemaining);
}

function serializeLoan(loan) {
  const borrower = userById(loan.borrowerId);
  const attendant = userById(loan.attendantId);
  const item = equipment.find((entry) => entry._id === loan.equipmentId);
  return {
    _id: loan._id,
    borrower: borrower ? { id: borrower.id, name: borrower.name, email: borrower.email } : null,
    attendant: attendant ? { id: attendant.id, name: attendant.name, email: attendant.email } : null,
    equipment: item ? publicEquipment(item) : null,
    startsAt: loan.startsAt,
    endsAt: loan.endsAt,
    status: loan.status,
  };
}

function validateWindowList(windows) {
  if (!Array.isArray(windows)) throw new HttpError(400, 'windows must be an array');
  const parsed = windows.map((window) => {
    const startsAt = new Date(window?.startsAt);
    const endsAt = new Date(window?.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
      throw new HttpError(400, 'Each availability window must have a valid start before its end');
    }
    return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
  }).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  for (let index = 1; index < parsed.length; index += 1) {
    if (new Date(parsed[index].startsAt) < new Date(parsed[index - 1].endsAt)) {
      throw new HttpError(409, 'Availability windows cannot overlap');
    }
  }
  return parsed;
}

function normalizeEquipment(body) {
  const stock = Number(body.stock);
  const bayCapacity = Number(body.bayCapacity);
  if (typeof body.name !== 'string' || !body.name.trim() ||
      typeof body.category !== 'string' || !body.category.trim() ||
      typeof body.labName !== 'string' || !body.labName.trim() ||
      typeof body.bayName !== 'string' || !body.bayName.trim() ||
      !Number.isInteger(stock) || stock < 1 ||
      !Number.isInteger(bayCapacity) || bayCapacity < 1) {
    throw new HttpError(400, 'name, category, labName, bayName, and positive integer stock and bayCapacity are required');
  }
  return {
    name: body.name.trim(),
    description: String(body.description || '').trim(),
    category: body.category.trim(),
    labName: body.labName.trim(),
    bayName: body.bayName.trim(),
    stock,
    bayCapacity,
    windows: validateWindowList(body.windows),
  };
}

function activeLoansFor(itemId) {
  return loans.filter((loan) =>
    loan.equipmentId === itemId &&
    loan.status !== 'completed' &&
    new Date(loan.endsAt).getTime() > Date.now()
  );
}

function capacityDoesNotInvalidate(reservations, capacity) {
  if (!reservations.length) return true;
  const earliest = reservations.reduce((value, loan) => new Date(loan.startsAt) < value ? new Date(loan.startsAt) : value, new Date(reservations[0].startsAt));
  const latest = reservations.reduce((value, loan) => new Date(loan.endsAt) > value ? new Date(loan.endsAt) : value, new Date(reservations[0].endsAt));
  return peakUnits(reservations, earliest, latest) <= capacity;
}

function loanStatusForDate(startsAt, endsAt) {
  const now = Date.now();
  if (new Date(startsAt).getTime() > now) return 'upcoming';
  if (new Date(endsAt).getTime() > now) return 'active';
  return 'completed';
}

function sendError(res, error) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error(error);
  res.status(status).json({ error: status >= 500 ? 'An unexpected server error occurred' : error.message });
}

router.get('/health', (req, res) => {
  res.json({ status: 'ok', database: 'in-memory demo', demoMode: true });
});

router.get('/auth/captcha', (req, res) => {
  const left = crypto.randomInt(2, 10);
  const right = crypto.randomInt(1, 10);
  const captchaId = crypto.randomUUID();
  captchaChallenges.set(captchaId, { answer: String(left + right), expiresAt: Date.now() + 5 * 60 * 1000 });
  res.json({ captchaId, question: `${left} + ${right} = ?` });
});

router.post('/auth/register', (req, res) => {
  if (!consumeCaptcha(req, res)) return;
  const { name, email, password, role } = req.body;
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof name !== 'string' || !name.trim() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      typeof password !== 'string' || password.length < 8 ||
      !['borrower', 'attendant'].includes(role)) {
    return res.status(400).json({ error: 'Enter a name, valid email, password with 8+ characters, and borrower or attendant role' });
  }
  if (users.some((user) => user.email === normalizedEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  verificationChallenges.set(normalizedEmail, {
    code,
    user: { id: crypto.randomUUID(), name: name.trim(), email: normalizedEmail, role },
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
  res.status(202).json({
    message: 'Local demo: enter the verification code shown below.',
    verificationCode: code,
  });
});

router.post('/auth/verify-email', (req, res) => {
  const normalizedEmail = String(req.body.email || '').trim().toLowerCase();
  const challenge = verificationChallenges.get(normalizedEmail);
  if (!challenge || challenge.expiresAt <= Date.now() || String(req.body.code || '').trim() !== challenge.code) {
    return res.status(400).json({ error: 'Verification code is incorrect or expired' });
  }
  verificationChallenges.delete(normalizedEmail);
  users.push(challenge.user);
  const token = crypto.randomUUID();
  sessions.set(token, challenge.user.id);
  res.status(201).json({ token, user: challenge.user });
});

router.post('/auth/login', (req, res) => {
  if (!consumeCaptcha(req, res)) return;
  const normalizedEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (typeof req.body.password !== 'string' || req.body.password.length < 8) {
    return res.status(400).json({ error: 'Use a password with at least 8 characters' });
  }
  const user = users.find((entry) => entry.email === normalizedEmail);
  if (!user) return res.status(401).json({ error: 'Unknown demo account. Use a sample email or register.' });
  const token = crypto.randomUUID();
  sessions.set(token, user.id);
  res.json({ token, user });
});

router.post('/auth/logout', (req, res) => {
  const header = req.get('authorization') || '';
  if (header.startsWith('Bearer ')) sessions.delete(header.slice(7));
  res.json({ message: 'Signed out of the local demo' });
});

router.get('/me', (req, res) => {
  const user = requireUser(req, res);
  if (user) res.json({ user });
});

router.get('/equipment/availability', (req, res) => {
  const startsAt = new Date(req.query.startsAt);
  const endsAt = new Date(req.query.endsAt);
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
    return res.status(400).json({ error: 'A valid startsAt and endsAt time range is required' });
  }
  const items = equipment.filter((item) =>
    (!req.query.category || item.category === req.query.category) &&
    (!req.query.labName || item.labName === req.query.labName) &&
    fitsWindow(item, startsAt, endsAt) &&
    availableUnits(item, startsAt, endsAt) > 0
  ).map((item) => ({
    ...publicEquipment(item),
    bayCapacity: capacityFor(item),
    remainingUnits: availableUnits(item, startsAt, endsAt),
  }));
  res.json({ items });
});

router.post('/borrower/loans', (req, res) => {
  const borrower = requireUser(req, res, ['borrower']);
  if (!borrower) return;
  const startsAt = new Date(req.body.startsAt);
  const endsAt = new Date(req.body.endsAt);
  const item = equipment.find((entry) => entry._id === req.body.equipmentId);
  if (!item || !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt ||
      startsAt <= new Date()) {
    return res.status(400).json({ error: 'A valid equipment item and future loan time range are required' });
  }
  if (loans.some((loan) => loan.borrowerId === borrower.id &&
      loan.status !== 'completed' &&
      new Date(loan.endsAt).getTime() > Date.now() &&
      intervalsOverlap(startsAt, endsAt, loan.startsAt, loan.endsAt))) {
    return res.status(409).json({ error: 'You already have a loan overlapping this time window' });
  }
  if (!fitsWindow(item, startsAt, endsAt)) {
    return res.status(409).json({ error: 'The requested loan must fit within an equipment availability window' });
  }
  if (availableUnits(item, startsAt, endsAt) < 1) {
    return res.status(409).json({ error: 'No equipment units or lab bay capacity are available for that time window' });
  }
  const loan = {
    _id: crypto.randomUUID(),
    borrowerId: borrower.id,
    equipmentId: item._id,
    attendantId: item.attendant,
    bayId: item.bayId,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    status: loanStatusForDate(startsAt, endsAt),
  };
  loans.push(loan);
  res.status(201).json({ loan: serializeLoan(loan) });
});

router.get('/borrower/loans', (req, res) => {
  const borrower = requireUser(req, res, ['borrower']);
  if (!borrower) return;
  res.json({
    loans: loans.filter((loan) => loan.borrowerId === borrower.id)
      .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt))
      .map(serializeLoan),
  });
});

router.get('/attendant/equipment', (req, res) => {
  const attendant = requireUser(req, res, ['attendant']);
  if (!attendant) return;
  res.json({
    equipment: equipment.filter((item) => item.attendant === attendant.id)
      .map((item) => ({ ...publicEquipment(item), bayCapacity: capacityFor(item) })),
  });
});

router.post('/attendant/equipment', (req, res) => {
  const attendant = requireUser(req, res, ['attendant']);
  if (!attendant) return;
  try {
    const data = normalizeEquipment(req.body);
    const existingBay = [...bayCapacities.values()].find((bay) =>
      bay.labName === data.labName && bay.bayName === data.bayName
    );
    if (existingBay && existingBay.capacity !== data.bayCapacity) {
      return res.status(409).json({ error: 'This lab bay already exists with a different capacity' });
    }
    const bay = existingBay || {
      id: crypto.randomUUID(),
      labName: data.labName,
      bayName: data.bayName,
      capacity: data.bayCapacity,
    };
    bayCapacities.set(bay.id, bay);
    const item = {
      ...data,
      _id: crypto.randomUUID(),
      bayId: bay.id,
      attendant: attendant.id,
    };
    equipment.push(item);
    return res.status(201).json({ equipment: { ...publicEquipment(item), bayCapacity: bay.capacity } });
  } catch (error) {
    return sendError(res, error);
  }
});

router.put('/attendant/equipment/:id', (req, res) => {
  const attendant = requireUser(req, res, ['attendant']);
  if (!attendant) return;
  try {
    const item = equipment.find((entry) => entry._id === req.params.id && entry.attendant === attendant.id);
    if (!item) return res.status(404).json({ error: 'Equipment not found' });
    const data = normalizeEquipment(req.body);
    const reservations = activeLoansFor(item._id);
    const movingBay = item.labName !== data.labName || item.bayName !== data.bayName;
    if (movingBay && reservations.length) {
      return res.status(409).json({ error: 'Equipment with active or upcoming loans cannot be moved to another bay' });
    }
    if (!capacityDoesNotInvalidate(reservations, data.stock) ||
        reservations.some((loan) => !fitsWindow({ windows: data.windows }, loan.startsAt, loan.endsAt))) {
      return res.status(409).json({ error: 'New stock or availability windows would invalidate an active or upcoming loan' });
    }
    const existingBay = [...bayCapacities.values()].find((bay) =>
      bay.labName === data.labName && bay.bayName === data.bayName
    );
    if (existingBay && data.bayCapacity !== existingBay.capacity) {
      if (!equipment.some((entry) => entry.attendant === attendant.id && entry.bayId === existingBay.id)) {
        return res.status(403).json({ error: 'You can only change the capacity of a bay you manage' });
      }
      const bayItemIds = equipment.filter((entry) => entry.bayId === existingBay.id).map((entry) => entry._id);
      const bayReservations = loans.filter((loan) =>
        bayItemIds.includes(loan.equipmentId) &&
        loan.status !== 'completed' &&
        new Date(loan.endsAt).getTime() > Date.now()
      );
      if (!capacityDoesNotInvalidate(bayReservations, data.bayCapacity)) {
        return res.status(409).json({ error: 'New bay capacity would invalidate an active or upcoming loan' });
      }
    }
    let bay = existingBay;
    if (!bay && !movingBay) bay = bayCapacities.get(item.bayId);
    if (!bay && movingBay) {
      bay = {
        id: crypto.randomUUID(),
        labName: data.labName,
        bayName: data.bayName,
        capacity: data.bayCapacity,
      };
    }
    if (!bay) {
      return res.status(409).json({ error: 'The assigned lab bay is not configured' });
    }
    bayCapacities.set(bay.id, bay);
    Object.assign(item, data, { bayId: bay.id });
    bay.capacity = data.bayCapacity;
    return res.json({ equipment: { ...publicEquipment(item), bayCapacity: bay.capacity } });
  } catch (error) {
    return sendError(res, error);
  }
});

router.put('/attendant/bays/:id/capacity', (req, res) => {
  const attendant = requireUser(req, res, ['attendant']);
  if (!attendant) return;
  const bay = bayCapacities.get(req.params.id);
  const capacity = Number(req.body.capacity);
  if (!bay || !equipment.some((item) => item.attendant === attendant.id && item.bayId === bay.id)) {
    return res.status(404).json({ error: 'Managed lab bay not found' });
  }
  if (!Number.isInteger(capacity) || capacity < 1) {
    return res.status(400).json({ error: 'capacity must be a positive integer' });
  }
  const itemIds = equipment.filter((item) => item.bayId === bay.id).map((item) => item._id);
  const reservations = loans.filter((loan) =>
    itemIds.includes(loan.equipmentId) &&
    loan.status !== 'completed' &&
    new Date(loan.endsAt).getTime() > Date.now()
  );
  if (!capacityDoesNotInvalidate(reservations, capacity)) {
    return res.status(409).json({ error: 'New bay capacity would invalidate an active or upcoming loan' });
  }
  bay.capacity = capacity;
  for (const item of equipment.filter((entry) => entry.bayId === bay.id)) item.bayCapacity = capacity;
  res.json({ bay });
});

router.get('/attendant/loans', (req, res) => {
  const attendant = requireUser(req, res, ['attendant']);
  if (!attendant) return;
  const itemIds = equipment.filter((item) => item.attendant === attendant.id).map((item) => item._id);
  res.json({
    loans: loans.filter((loan) =>
      itemIds.includes(loan.equipmentId) &&
      loan.status !== 'completed' &&
      new Date(loan.endsAt).getTime() > Date.now()
    ).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))
      .map(serializeLoan),
  });
});

router.patch('/attendant/loans/:id/status', (req, res) => {
  const attendant = requireUser(req, res, ['attendant']);
  if (!attendant) return;
  const loan = loans.find((entry) => entry._id === req.params.id);
  const item = loan && equipment.find((entry) => entry._id === loan.equipmentId);
  if (!loan || !item || item.attendant !== attendant.id) {
    return res.status(404).json({ error: 'Loan not found' });
  }
  const transitions = { upcoming: 'active', active: 'completed' };
  if (transitions[loan.status] !== req.body.status) {
    return res.status(409).json({ error: 'Loans can only move from upcoming to active or active to completed' });
  }
  loan.status = req.body.status;
  res.json({ loan: serializeLoan(loan) });
});

router.get('/admin/directory', (req, res) => {
  if (!requireUser(req, res, ['admin'])) return;
  res.json({
    attendants: users.filter((user) => user.role === 'attendant'),
    equipment: equipment.map((item) => ({
      ...publicEquipment(item),
      bayCapacity: capacityFor(item),
      attendant: userById(item.attendant) || null,
    })),
  });
});

router.get('/admin/loans', (req, res) => {
  if (!requireUser(req, res, ['admin'])) return;
  const from = req.query.from ? new Date(req.query.from) : null;
  const to = req.query.to ? new Date(req.query.to) : null;
  if ((from && !Number.isFinite(from.getTime())) ||
      (to && !Number.isFinite(to.getTime())) ||
      (from && to && from > to)) {
    return res.status(400).json({ error: 'Enter a valid date range with from no later than to' });
  }
  const filtered = loans.filter((loan) => {
    const item = equipment.find((entry) => entry._id === loan.equipmentId);
    const startsAt = new Date(loan.startsAt);
    return item &&
      (!req.query.category || item.category === req.query.category) &&
      (!req.query.labName || item.labName === req.query.labName) &&
      (!from || startsAt >= from) &&
      (!to || startsAt <= to);
  }).sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  res.json({ loans: filtered.map(serializeLoan) });
});

router.get('/admin/analytics', (req, res) => {
  if (!requireUser(req, res, ['admin'])) return;
  const borrowerCounts = new Map();
  const equipmentCounts = new Map();
  for (const loan of loans) {
    borrowerCounts.set(loan.borrowerId, (borrowerCounts.get(loan.borrowerId) || 0) + 1);
    equipmentCounts.set(loan.equipmentId, (equipmentCounts.get(loan.equipmentId) || 0) + 1);
  }
  const topBorrowers = [...borrowerCounts.entries()]
    .map(([id, loanCount]) => ({ user: userById(id), loanCount }))
    .filter((entry) => entry.user)
    .sort((a, b) => b.loanCount - a.loanCount)
    .slice(0, 10)
    .map(({ user, loanCount }) => ({ name: user.name, email: user.email, loanCount }));
  const topEquipment = [...equipmentCounts.entries()]
    .map(([id, loanCount]) => ({ item: equipment.find((entry) => entry._id === id), loanCount }))
    .filter((entry) => entry.item)
    .sort((a, b) => b.loanCount - a.loanCount)
    .slice(0, 10)
    .map(({ item, loanCount }) => ({ name: item.name, category: item.category, loanCount }));
  res.json({ topBorrowers, topEquipment });
});

router.use((req, res) => res.status(404).json({ error: 'Demo API route not found' }));

module.exports = { demoRouter: router, resetDemoData };
