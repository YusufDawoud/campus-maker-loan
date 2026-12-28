const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { asyncHandler, HttpError } = require('./utils/errors');
const { getMysqlPool } = require('./config/mysql');

const router = express.Router();
const captchas = new Map();
const verifications = new Map();

const iso = (value) => new Date(value).toISOString();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function overlaps(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(aEnd) > new Date(bStart);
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

function fitsWindows(windows, start, end) {
  return windows.some((window) =>
    new Date(window.startsAt) <= new Date(start) &&
    new Date(window.endsAt) >= new Date(end)
  );
}

function asyncRoute(handler) {
  return asyncHandler(handler);
}

function authenticated(roles = []) {
  return asyncRoute(async (req, res, next) => {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new HttpError(401, 'Authentication required');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const [rows] = await getMysqlPool().execute(
      `SELECT u.id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3)`,
      [tokenHash],
    );
    if (!rows.length) throw new HttpError(401, 'Session is invalid or expired');
    req.user = { ...rows[0], sub: rows[0].id };
    if (roles.length && !roles.includes(req.user.role)) {
      throw new HttpError(403, 'You are not allowed to perform this action');
    }
    return next();
  });
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await getMysqlPool().execute(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    [tokenHash, userId, expiresAt],
  );
  return token;
}

async function getWindows(executor, equipmentId) {
  const [rows] = await executor.execute(
    'SELECT starts_at, ends_at FROM availability_windows WHERE equipment_id = ? ORDER BY starts_at',
    [equipmentId],
  );
  return rows.map((window) => ({ startsAt: iso(window.starts_at), endsAt: iso(window.ends_at) }));
}

function mapEquipment(row, windows = []) {
  return {
    _id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    labName: row.lab_name,
    bayName: row.bay_name,
    bayId: row.lab_bay_id,
    bayCapacity: row.bay_capacity,
    stock: row.stock,
    windows,
    attendant: row.attendant_id,
  };
}

async function getEquipment(executor, equipmentId) {
  const [rows] = await executor.execute(
    `SELECT e.id, e.name, e.description, e.category, e.lab_bay_id, e.attendant_id, e.stock,
            b.lab_name, b.bay_name, b.capacity AS bay_capacity
     FROM equipment e
     JOIN lab_bays b ON b.id = e.lab_bay_id
     WHERE e.id = ?`,
    [equipmentId],
  );
  if (!rows.length) return null;
  return mapEquipment(rows[0], await getWindows(executor, equipmentId));
}

async function getEquipmentForAttendant(executor, equipmentId, attendantId, lock = false) {
  const [rows] = await executor.execute(
    `SELECT e.id, e.name, e.description, e.category, e.lab_bay_id, e.attendant_id, e.stock,
            b.lab_name, b.bay_name, b.capacity AS bay_capacity
     FROM equipment e
     JOIN lab_bays b ON b.id = e.lab_bay_id
     WHERE e.id = ? AND e.attendant_id = ? ${lock ? 'FOR UPDATE' : ''}`,
    [equipmentId, attendantId],
  );
  if (!rows.length) return null;
  return mapEquipment(rows[0], await getWindows(executor, equipmentId));
}

async function getBayReservations(executor, bayId, start, end, lock = false) {
  const [rows] = await executor.execute(
    `SELECT l.id, l.equipment_id, l.starts_at, l.ends_at
     FROM loans l JOIN equipment e ON e.id = l.equipment_id
     WHERE e.lab_bay_id = ? AND l.status <> 'completed'
       AND l.ends_at > UTC_TIMESTAMP(3) AND l.starts_at < ? AND l.ends_at > ?
     ${lock ? 'FOR UPDATE' : ''}`,
    [bayId, end, start],
  );
  return rows.map((loan) => ({
    id: loan.id,
    equipmentId: loan.equipment_id,
    startsAt: loan.starts_at,
    endsAt: loan.ends_at,
  }));
}

async function transaction(work) {
  const connection = await getMysqlPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function validateWindowList(windows) {
  if (!Array.isArray(windows)) throw new HttpError(400, 'windows must be an array');
  const result = windows.map((window) => {
    const startsAt = new Date(window?.startsAt);
    const endsAt = new Date(window?.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
      throw new HttpError(400, 'Each availability window must have a valid start before its end');
    }
    return { startsAt, endsAt };
  }).sort((a, b) => a.startsAt - b.startsAt);
  for (let index = 1; index < result.length; index += 1) {
    if (result[index].startsAt < result[index - 1].endsAt) {
      throw new HttpError(409, 'Availability windows cannot overlap');
    }
  }
  return result;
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

function consumeCaptcha(req, res) {
  const id = String(req.body.captchaId || '');
  const challenge = captchas.get(id);
  captchas.delete(id);
  if (!challenge || challenge.expiresAt <= Date.now() ||
      String(req.body.captchaAnswer).trim() !== challenge.answer) {
    res.status(400).json({ error: 'CAPTCHA answer is incorrect or expired' });
    return false;
  }
  return true;
}

function loanStatus(startsAt, endsAt) {
  if (new Date(startsAt).getTime() > Date.now()) return 'upcoming';
  if (new Date(endsAt).getTime() > Date.now()) return 'active';
  return 'completed';
}

async function serializeLoan(executor, loanId) {
  const [rows] = await executor.execute(
    `SELECT l.id, l.borrower_id, l.attendant_id, l.equipment_id, l.starts_at, l.ends_at, l.status,
            borrower.name AS borrower_name, borrower.email AS borrower_email,
            attendant.name AS attendant_name, attendant.email AS attendant_email
     FROM loans l
     JOIN users borrower ON borrower.id = l.borrower_id
     JOIN users attendant ON attendant.id = l.attendant_id
     WHERE l.id = ?`,
    [loanId],
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    _id: row.id,
    borrower: { id: row.borrower_id, name: row.borrower_name, email: row.borrower_email },
    attendant: { id: row.attendant_id, name: row.attendant_name, email: row.attendant_email },
    equipment: await getEquipment(executor, row.equipment_id),
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    status: row.status,
  };
}

async function serializeLoans(executor, ids) {
  const loans = [];
  for (const row of ids) loans.push(await serializeLoan(executor, row.id));
  return loans.filter(Boolean);
}

async function listEquipment(executor, filter = {}) {
  const clauses = [];
  const values = [];
  if (filter.category) {
    clauses.push('e.category = ?');
    values.push(filter.category);
  }
  if (filter.labName) {
    clauses.push('b.lab_name = ?');
    values.push(filter.labName);
  }
  if (filter.attendantId) {
    clauses.push('e.attendant_id = ?');
    values.push(filter.attendantId);
  }
  const [rows] = await executor.execute(
    `SELECT e.id, e.name, e.description, e.category, e.lab_bay_id, e.attendant_id, e.stock,
            b.lab_name, b.bay_name, b.capacity AS bay_capacity
     FROM equipment e JOIN lab_bays b ON b.id = e.lab_bay_id
     ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
     ORDER BY b.lab_name, e.name`,
    values,
  );
  const result = [];
  for (const row of rows) result.push(mapEquipment(row, await getWindows(executor, row.id)));
  return result;
}

async function insertWindows(connection, equipmentId, windows) {
  for (const window of windows) {
    await connection.execute(
      'INSERT INTO availability_windows (id, equipment_id, starts_at, ends_at) VALUES (?, ?, ?, ?)',
      [crypto.randomUUID(), equipmentId, window.startsAt, window.endsAt],
    );
  }
}

async function getActiveItemReservations(connection, equipmentId, start, end, lock = false) {
  const [rows] = await connection.execute(
    `SELECT id, starts_at, ends_at FROM loans
     WHERE equipment_id = ? AND status <> 'completed'
       AND ends_at > UTC_TIMESTAMP(3) AND starts_at < ? AND ends_at > ?
     ${lock ? 'FOR UPDATE' : ''}`,
    [equipmentId, end, start],
  );
  return rows.map((loan) => ({ startsAt: loan.starts_at, endsAt: loan.ends_at }));
}

router.get('/health', (req, res) => {
  res.json({ status: 'ok', database: 'mysql', demoMode: false });
});

router.get('/auth/captcha', (req, res) => {
  const left = crypto.randomInt(2, 10);
  const right = crypto.randomInt(1, 10);
  const captchaId = crypto.randomUUID();
  captchas.set(captchaId, { answer: String(left + right), expiresAt: Date.now() + 5 * 60 * 1000 });
  res.json({ captchaId, question: `${left} + ${right} = ?` });
});

router.post('/auth/register', asyncRoute(async (req, res) => {
  if (!consumeCaptcha(req, res)) return;
  const { name, email, password, role } = req.body;
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof name !== 'string' || !name.trim() || !emailPattern.test(normalizedEmail) ||
      typeof password !== 'string' || password.length < 8 ||
      !['borrower', 'attendant'].includes(role)) {
    throw new HttpError(400, 'Enter a name, valid email, password with 8+ characters, and borrower or attendant role');
  }
  const [existing] = await getMysqlPool().execute('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
  if (existing.length) throw new HttpError(409, 'An account with this email already exists');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  verifications.set(normalizedEmail, {
    code,
    expiresAt: Date.now() + 10 * 60 * 1000,
    user: {
      id: crypto.randomUUID(),
      name: name.trim(),
      email: normalizedEmail,
      role,
      passwordHash: await bcrypt.hash(password, 12),
    },
  });
  res.status(202).json({
    message: 'Local MySQL mode: enter the verification code shown below.',
    verificationCode: code,
  });
}));

router.post('/auth/verify-email', asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const challenge = verifications.get(email);
  if (!challenge || challenge.expiresAt <= Date.now() ||
      String(req.body.code || '').trim() !== challenge.code) {
    throw new HttpError(400, 'Verification code is incorrect or expired');
  }
  await getMysqlPool().execute(
    'INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    [challenge.user.id, challenge.user.name, challenge.user.email, challenge.user.passwordHash, challenge.user.role],
  );
  verifications.delete(email);
  const token = await createSession(challenge.user.id);
  res.status(201).json({
    token,
    user: { id: challenge.user.id, name: challenge.user.name, email, role: challenge.user.role },
  });
}));

router.post('/auth/login', asyncRoute(async (req, res) => {
  if (!consumeCaptcha(req, res)) return;
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const [rows] = await getMysqlPool().execute(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = ?',
    [email],
  );
  if (!rows.length || typeof req.body.password !== 'string' ||
      !(await bcrypt.compare(req.body.password, rows[0].password_hash))) {
    throw new HttpError(401, 'Email or password is incorrect');
  }
  const user = rows[0];
  const token = await createSession(user.id);
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));

router.post('/auth/logout', authenticated(), asyncRoute(async (req, res) => {
  const token = req.get('authorization').slice(7);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await getMysqlPool().execute('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
  res.json({ message: 'Signed out' });
}));

router.get('/me', authenticated(), (req, res) => res.json({ user: req.user }));

router.get('/equipment/availability', asyncRoute(async (req, res) => {
  const startsAt = new Date(req.query.startsAt);
  const endsAt = new Date(req.query.endsAt);
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
    throw new HttpError(400, 'A valid startsAt and endsAt time range is required');
  }
  const pool = getMysqlPool();
  const items = await listEquipment(pool, { category: req.query.category, labName: req.query.labName });
  const available = [];
  for (const item of items) {
    if (!fitsWindows(item.windows, startsAt, endsAt)) continue;
    const reservations = await getBayReservations(pool, item.bayId, startsAt, endsAt);
    const itemReservations = reservations.filter((loan) => loan.equipmentId === item._id);
    const remaining = Math.min(
      item.stock - peakUnits(itemReservations, startsAt, endsAt),
      item.bayCapacity - peakUnits(reservations, startsAt, endsAt),
    );
    if (remaining > 0) available.push({ ...item, remainingUnits: remaining });
  }
  res.json({ items: available });
}));

router.post('/borrower/loans', authenticated(['borrower']), asyncRoute(async (req, res) => {
  const startsAt = new Date(req.body.startsAt);
  const endsAt = new Date(req.body.endsAt);
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) ||
      startsAt >= endsAt || startsAt <= new Date()) {
    throw new HttpError(400, 'A valid equipment item and future loan time range are required');
  }
  const id = crypto.randomUUID();
  await transaction(async (connection) => {
    const [users] = await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.sub]);
    if (!users.length) throw new HttpError(404, 'Borrower not found');
    const [items] = await connection.execute(
      `SELECT e.id, e.attendant_id, e.lab_bay_id, e.stock, b.capacity
       FROM equipment e JOIN lab_bays b ON b.id = e.lab_bay_id
       WHERE e.id = ? FOR UPDATE`,
      [req.body.equipmentId],
    );
    if (!items.length) throw new HttpError(404, 'Equipment not found');
    const item = items[0];
    const [bays] = await connection.execute(
      'SELECT id FROM lab_bays WHERE id = ? FOR UPDATE',
      [item.lab_bay_id],
    );
    if (!bays.length) throw new HttpError(409, 'The assigned lab bay is not configured');

    const [conflicts] = await connection.execute(
      `SELECT id FROM loans
       WHERE borrower_id = ? AND status <> 'completed' AND ends_at > UTC_TIMESTAMP(3)
         AND starts_at < ? AND ends_at > ? FOR UPDATE`,
      [req.user.sub, endsAt, startsAt],
    );
    if (conflicts.length) throw new HttpError(409, 'You already have a loan overlapping this time window');

    const itemDetails = await getEquipment(connection, item.id);
    if (!fitsWindows(itemDetails.windows, startsAt, endsAt)) {
      throw new HttpError(409, 'The requested loan must fit within an equipment availability window');
    }
    const reservations = await getBayReservations(connection, item.lab_bay_id, startsAt, endsAt, true);
    const sameItem = reservations.filter((loan) => loan.equipmentId === item.id);
    if (peakUnits(sameItem, startsAt, endsAt) + 1 > item.stock) {
      throw new HttpError(409, 'No equipment units are available for the requested time window');
    }
    if (peakUnits(reservations, startsAt, endsAt) + 1 > item.capacity) {
      throw new HttpError(409, 'The assigned lab bay has no capacity for the requested time window');
    }
    await connection.execute(
      `INSERT INTO loans (id, borrower_id, equipment_id, attendant_id, starts_at, ends_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user.sub, item.id, item.attendant_id, startsAt, endsAt, loanStatus(startsAt, endsAt)],
    );
  });
  res.status(201).json({ loan: await serializeLoan(getMysqlPool(), id) });
}));

router.get('/borrower/loans', authenticated(['borrower']), asyncRoute(async (req, res) => {
  const [rows] = await getMysqlPool().execute(
    'SELECT id FROM loans WHERE borrower_id = ? ORDER BY starts_at DESC',
    [req.user.sub],
  );
  res.json({ loans: await serializeLoans(getMysqlPool(), rows) });
}));

router.get('/attendant/equipment', authenticated(['attendant']), asyncRoute(async (req, res) => {
  res.json({ equipment: await listEquipment(getMysqlPool(), { attendantId: req.user.sub }) });
}));

router.post('/attendant/equipment', authenticated(['attendant']), asyncRoute(async (req, res) => {
  const data = normalizeEquipment(req.body);
  const id = crypto.randomUUID();
  const bayId = await transaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT id, capacity FROM lab_bays WHERE lab_name = ? AND bay_name = ? FOR UPDATE',
      [data.labName, data.bayName],
    );
    let bay;
    if (rows.length) {
      bay = rows[0];
      if (bay.capacity !== data.bayCapacity) {
        throw new HttpError(409, 'This lab bay already exists with a different capacity');
      }
    } else {
      bay = { id: crypto.randomUUID(), capacity: data.bayCapacity };
      await connection.execute(
        'INSERT INTO lab_bays (id, lab_name, bay_name, capacity) VALUES (?, ?, ?, ?)',
        [bay.id, data.labName, data.bayName, bay.capacity],
      );
    }
    await connection.execute(
      `INSERT INTO equipment (id, name, description, category, lab_bay_id, attendant_id, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, data.name, data.description, data.category, bay.id, req.user.sub, data.stock],
    );
    await insertWindows(connection, id, data.windows);
    return bay.id;
  });
  const item = await getEquipment(getMysqlPool(), id);
  res.status(201).json({ equipment: { ...item, bayId } });
}));

router.put('/attendant/equipment/:id', authenticated(['attendant']), asyncRoute(async (req, res) => {
  const data = normalizeEquipment(req.body);
  await transaction(async (connection) => {
    const item = await getEquipmentForAttendant(connection, req.params.id, req.user.sub, true);
    if (!item) throw new HttpError(404, 'Equipment not found');
    const movingBay = item.labName !== data.labName || item.bayName !== data.bayName;
    const reservations = await getActiveItemReservations(
      connection, item._id, new Date(0), new Date('9999-12-31'), true,
    );
    if (movingBay && reservations.length) {
      throw new HttpError(409, 'Equipment with active or upcoming loans cannot be moved to another bay');
    }
    if (reservations.length) {
      const earliest = reservations.reduce((value, loan) => new Date(loan.startsAt) < value ? new Date(loan.startsAt) : value, new Date(reservations[0].startsAt));
      const latest = reservations.reduce((value, loan) => new Date(loan.endsAt) > value ? new Date(loan.endsAt) : value, new Date(reservations[0].endsAt));
      if (peakUnits(reservations, earliest, latest) > data.stock ||
          reservations.some((loan) => !fitsWindows(data.windows, loan.startsAt, loan.endsAt))) {
        throw new HttpError(409, 'New stock or availability windows would invalidate an active or upcoming loan');
      }
    }
    const [targetRows] = await connection.execute(
      'SELECT id, capacity FROM lab_bays WHERE lab_name = ? AND bay_name = ? FOR UPDATE',
      [data.labName, data.bayName],
    );
    let bayId;
    if (targetRows.length) {
      const bay = targetRows[0];
      bayId = bay.id;
      if (bay.capacity !== data.bayCapacity) {
        const [managed] = await connection.execute(
          'SELECT id FROM equipment WHERE lab_bay_id = ? AND attendant_id = ? LIMIT 1',
          [bayId, req.user.sub],
        );
        if (!managed.length) throw new HttpError(403, 'You can only change the capacity of a bay you manage');
        const bayReservations = await getBayReservations(
          connection, bayId, new Date(0), new Date('9999-12-31'), true,
        );
        if (!capacityDoesNotInvalidate(bayReservations, data.bayCapacity)) {
          throw new HttpError(409, 'New bay capacity would invalidate an active or upcoming loan');
        }
        await connection.execute('UPDATE lab_bays SET capacity = ? WHERE id = ?', [data.bayCapacity, bayId]);
      }
    } else if (!movingBay) {
      bayId = item.bayId;
      if (item.bayCapacity !== data.bayCapacity) {
        const bayReservations = await getBayReservations(
          connection, bayId, new Date(0), new Date('9999-12-31'), true,
        );
        if (!capacityDoesNotInvalidate(bayReservations, data.bayCapacity)) {
          throw new HttpError(409, 'New bay capacity would invalidate an active or upcoming loan');
        }
        await connection.execute('UPDATE lab_bays SET capacity = ? WHERE id = ?', [data.bayCapacity, bayId]);
      }
    } else {
      bayId = crypto.randomUUID();
      await connection.execute(
        'INSERT INTO lab_bays (id, lab_name, bay_name, capacity) VALUES (?, ?, ?, ?)',
        [bayId, data.labName, data.bayName, data.bayCapacity],
      );
    }
    await connection.execute(
      `UPDATE equipment SET name = ?, description = ?, category = ?, lab_bay_id = ?, stock = ?
       WHERE id = ? AND attendant_id = ?`,
      [data.name, data.description, data.category, bayId, data.stock, item._id, req.user.sub],
    );
    await connection.execute('DELETE FROM availability_windows WHERE equipment_id = ?', [item._id]);
    await insertWindows(connection, item._id, data.windows);
  });
  res.json({ equipment: await getEquipment(getMysqlPool(), req.params.id) });
}));

function capacityDoesNotInvalidate(reservations, capacity) {
  if (!reservations.length) return true;
  const earliest = reservations.reduce((value, loan) => new Date(loan.startsAt) < value ? new Date(loan.startsAt) : value, new Date(reservations[0].startsAt));
  const latest = reservations.reduce((value, loan) => new Date(loan.endsAt) > value ? new Date(loan.endsAt) : value, new Date(reservations[0].endsAt));
  return peakUnits(reservations, earliest, latest) <= capacity;
}

router.put('/attendant/bays/:id/capacity', authenticated(['attendant']), asyncRoute(async (req, res) => {
  const capacity = Number(req.body.capacity);
  if (!Number.isInteger(capacity) || capacity < 1) throw new HttpError(400, 'capacity must be a positive integer');
  await transaction(async (connection) => {
    const [bays] = await connection.execute('SELECT id FROM lab_bays WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!bays.length) throw new HttpError(404, 'Lab bay not found');
    const [managed] = await connection.execute(
      'SELECT id FROM equipment WHERE lab_bay_id = ? AND attendant_id = ? LIMIT 1',
      [req.params.id, req.user.sub],
    );
    if (!managed.length) throw new HttpError(403, 'You do not manage equipment assigned to this bay');
    const reservations = await getBayReservations(
      connection, req.params.id, new Date(0), new Date('9999-12-31'), true,
    );
    if (!capacityDoesNotInvalidate(reservations, capacity)) {
      throw new HttpError(409, 'New bay capacity would invalidate an active or upcoming loan');
    }
    await connection.execute('UPDATE lab_bays SET capacity = ? WHERE id = ?', [capacity, req.params.id]);
  });
  const [rows] = await getMysqlPool().execute('SELECT id, lab_name AS labName, bay_name AS bayName, capacity FROM lab_bays WHERE id = ?', [req.params.id]);
  res.json({ bay: rows[0] });
}));

router.get('/attendant/loans', authenticated(['attendant']), asyncRoute(async (req, res) => {
  const [rows] = await getMysqlPool().execute(
    `SELECT id FROM loans
     WHERE attendant_id = ? AND status <> 'completed' AND ends_at > UTC_TIMESTAMP(3)
     ORDER BY starts_at`,
    [req.user.sub],
  );
  res.json({ loans: await serializeLoans(getMysqlPool(), rows) });
}));

router.patch('/attendant/loans/:id/status', authenticated(['attendant']), asyncRoute(async (req, res) => {
  const transitions = { upcoming: 'active', active: 'completed' };
  const [rows] = await getMysqlPool().execute(
    'SELECT id, status FROM loans WHERE id = ? AND attendant_id = ?',
    [req.params.id, req.user.sub],
  );
  if (!rows.length) throw new HttpError(404, 'Loan not found');
  if (transitions[rows[0].status] !== req.body.status) {
    throw new HttpError(409, 'Loans can only move from upcoming to active or active to completed');
  }
  await getMysqlPool().execute('UPDATE loans SET status = ? WHERE id = ?', [req.body.status, req.params.id]);
  res.json({ loan: await serializeLoan(getMysqlPool(), req.params.id) });
}));

router.get('/admin/directory', authenticated(['admin']), asyncRoute(async (req, res) => {
  const pool = getMysqlPool();
  const [attendants] = await pool.execute(
    "SELECT id, name, email, created_at AS createdAt FROM users WHERE role = 'attendant' ORDER BY name",
  );
  const items = await listEquipment(pool);
  const equipment = [];
  for (const item of items) {
    const [attendantRows] = await pool.execute(
      'SELECT id, name, email FROM users WHERE id = ?',
      [item.attendant],
    );
    equipment.push({ ...item, attendant: attendantRows[0] || null });
  }
  res.json({ attendants, equipment });
}));

router.get('/admin/loans', authenticated(['admin']), asyncRoute(async (req, res) => {
  const clauses = [];
  const values = [];
  if (req.query.category) {
    clauses.push('e.category = ?');
    values.push(req.query.category);
  }
  if (req.query.labName) {
    clauses.push('b.lab_name = ?');
    values.push(req.query.labName);
  }
  if (req.query.from) {
    const from = new Date(req.query.from);
    if (!Number.isFinite(from.getTime())) throw new HttpError(400, 'Invalid from date');
    clauses.push('l.starts_at >= ?');
    values.push(from);
  }
  if (req.query.to) {
    const to = new Date(req.query.to);
    if (!Number.isFinite(to.getTime())) throw new HttpError(400, 'Invalid to date');
    clauses.push('l.starts_at <= ?');
    values.push(to);
  }
  const [rows] = await getMysqlPool().execute(
    `SELECT l.id FROM loans l
     JOIN equipment e ON e.id = l.equipment_id
     JOIN lab_bays b ON b.id = e.lab_bay_id
     ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
     ORDER BY l.starts_at DESC`,
    values,
  );
  res.json({ loans: await serializeLoans(getMysqlPool(), rows) });
}));

router.get('/admin/analytics', authenticated(['admin']), asyncRoute(async (req, res) => {
  const pool = getMysqlPool();
  const [topBorrowers] = await pool.execute(
    `SELECT u.name, u.email, COUNT(*) AS loanCount
     FROM loans l JOIN users u ON u.id = l.borrower_id
     GROUP BY u.id, u.name, u.email
     ORDER BY loanCount DESC LIMIT 10`,
  );
  const [topEquipment] = await pool.execute(
    `SELECT e.name, e.category, COUNT(*) AS loanCount
     FROM loans l JOIN equipment e ON e.id = l.equipment_id
     GROUP BY e.id, e.name, e.category
     ORDER BY loanCount DESC LIMIT 10`,
  );
  res.json({ topBorrowers, topEquipment });
}));

router.use((req, res) => res.status(404).json({ error: 'Route not found' }));

module.exports = router;
