const express = require('express');
const mongoose = require('mongoose');
const Equipment = require('../models/Equipment');
const LabBay = require('../models/LabBay');
const Loan = require('../models/Loan');
const { authenticate, authorize } = require('../middleware/auth');
const { activeLoanQuery, validateWindows } = require('../services/scheduling');
const { peakConcurrentUnits, fitsAvailability } = require('../utils/time');
const { asyncHandler, HttpError } = require('../utils/errors');

const router = express.Router();
router.use(authenticate, authorize('attendant'));

function normalizeEquipment(body) {
  const stock = Number(body.stock);
  if (!body.name || !body.category || !body.labName || !body.bayName ||
      !Number.isInteger(stock) || stock < 1) {
    throw new HttpError(400, 'name, category, labName, bayName, and a positive integer stock are required');
  }
  return {
    name: String(body.name).trim(),
    description: String(body.description || '').trim(),
    category: String(body.category).trim(),
    labName: String(body.labName).trim(),
    bayName: String(body.bayName).trim(),
    stock,
    windows: validateWindows(body.windows),
  };
}

async function ensureBay(labName, bayName, capacity) {
  const normalizedCapacity = Number(capacity);
  if (!Number.isInteger(normalizedCapacity) || normalizedCapacity < 1) {
    throw new HttpError(400, 'bayCapacity must be a positive integer');
  }
  const bay = await LabBay.findOneAndUpdate(
    { labName, bayName },
    { $setOnInsert: { capacity: normalizedCapacity } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  if (bay.capacity !== normalizedCapacity) {
    throw new HttpError(409, 'This lab bay already exists with a different capacity');
  }
}

router.post('/equipment', asyncHandler(async (req, res) => {
  const data = normalizeEquipment(req.body);
  await ensureBay(data.labName, data.bayName, req.body.bayCapacity);
  const equipment = await Equipment.create({ ...data, attendant: req.user.sub });
  res.status(201).json({ equipment });
}));

router.get('/equipment', asyncHandler(async (req, res) => {
  const equipment = await Equipment.find({ attendant: req.user.sub }).sort({ labName: 1, name: 1 });
  const withCapacity = await Promise.all(equipment.map(async (item) => {
    const bay = await LabBay.findOne({ labName: item.labName, bayName: item.bayName }).select('capacity');
    return {
      ...item.toObject(),
      bayId: bay?.id,
      bayCapacity: bay?.capacity ?? 1,
    };
  }));
  res.json({ equipment: withCapacity });
}));

router.put('/equipment/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid equipment id');
  const data = normalizeEquipment(req.body);
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      let equipment = await Equipment.findOneAndUpdate(
        { _id: req.params.id, attendant: req.user.sub },
        { $inc: { scheduleVersion: 1 } },
        { returnDocument: 'after', session },
      );
      if (!equipment) throw new HttpError(404, 'Equipment not found');
      const movingBay = equipment.labName !== data.labName || equipment.bayName !== data.bayName;
      const reservations = await Loan.find({ equipment: equipment._id, ...activeLoanQuery() }).session(session);
      if (movingBay && reservations.length) {
        throw new HttpError(409, 'Equipment with active or upcoming loans cannot be moved to another bay');
      }
      const bayCapacity = Number(req.body.bayCapacity);
      let bay = await LabBay.findOneAndUpdate(
        { labName: data.labName, bayName: data.bayName },
        { $inc: { scheduleVersion: 1 } },
        { returnDocument: 'after', session },
      );
      if (!bay) {
        if (!Number.isInteger(bayCapacity) || bayCapacity < 1) {
          throw new HttpError(400, 'bayCapacity is required when assigning a new lab bay');
        }
        [bay] = await LabBay.create([{
          labName: data.labName, bayName: data.bayName, capacity: bayCapacity,
        }], { session });
      } else if (req.body.bayCapacity !== undefined && bay.capacity !== bayCapacity) {
        const managesBay = await Equipment.exists({
          attendant: req.user.sub,
          labName: data.labName,
          bayName: data.bayName,
        }).session(session);
        if (!managesBay) {
          throw new HttpError(403, 'You can only change the capacity of a bay you manage');
        }
        if (!Number.isInteger(bayCapacity) || bayCapacity < 1) {
          throw new HttpError(400, 'bayCapacity must be a positive integer');
        }
        const bayEquipmentIds = await Equipment.find({
          labName: data.labName,
          bayName: data.bayName,
        }).distinct('_id').session(session);
        const bayLoans = await Loan.find({
          ...activeLoanQuery(),
          equipment: { $in: bayEquipmentIds },
        }).session(session);
        if (bayLoans.length) {
          const earliest = bayLoans.reduce((date, loan) => loan.startsAt < date ? loan.startsAt : date, bayLoans[0].startsAt);
          const latest = bayLoans.reduce((date, loan) => loan.endsAt > date ? loan.endsAt : date, bayLoans[0].endsAt);
          if (peakConcurrentUnits(bayLoans, earliest, latest) > bayCapacity) {
            throw new HttpError(409, 'New bay capacity would invalidate an active or upcoming loan');
          }
        }
        bay.capacity = bayCapacity;
        await bay.save({ session });
      }

      if (reservations.length) {
        const earliest = reservations.reduce((date, loan) => loan.startsAt < date ? loan.startsAt : date, reservations[0].startsAt);
        const latest = reservations.reduce((date, loan) => loan.endsAt > date ? loan.endsAt : date, reservations[0].endsAt);
        if (peakConcurrentUnits(reservations, earliest, latest) > data.stock) {
          throw new HttpError(409, 'New stock would invalidate an active or upcoming loan');
        }
        if (reservations.some((loan) => !fitsAvailability(data.windows, loan.startsAt, loan.endsAt))) {
          throw new HttpError(409, 'New availability windows would invalidate an active or upcoming loan');
        }
      }
      Object.assign(equipment, data);
      await equipment.save({ session });
      updated = equipment;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
  res.json({ equipment: updated });
}));

router.put('/bays/:id/capacity', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid lab bay id');
  const capacity = Number(req.body.capacity);
  if (!Number.isInteger(capacity) || capacity < 1) throw new HttpError(400, 'capacity must be a positive integer');
  const session = await mongoose.startSession();
  let bay;
  try {
    await session.withTransaction(async () => {
      const existing = await LabBay.findByIdAndUpdate(
        req.params.id, { $inc: { scheduleVersion: 1 } }, { returnDocument: 'after', session },
      );
      if (!existing) throw new HttpError(404, 'Lab bay not found');
      const managesBay = await Equipment.exists({
        attendant: req.user.sub,
        labName: existing.labName,
        bayName: existing.bayName,
      }).session(session);
      if (!managesBay) throw new HttpError(403, 'You do not manage equipment assigned to this bay');
      const ids = await Equipment.find({
        labName: existing.labName, bayName: existing.bayName,
      }).distinct('_id').session(session);
      const loans = await Loan.find({
        ...activeLoanQuery(),
        equipment: { $in: ids },
      }).session(session);
      if (loans.length) {
        const earliest = loans.reduce((date, loan) => loan.startsAt < date ? loan.startsAt : date, loans[0].startsAt);
        const latest = loans.reduce((date, loan) => loan.endsAt > date ? loan.endsAt : date, loans[0].endsAt);
        if (peakConcurrentUnits(loans, earliest, latest) > capacity) {
          throw new HttpError(409, 'New bay capacity would invalidate an active or upcoming loan');
        }
      }
      existing.capacity = capacity;
      await existing.save({ session });
      bay = existing;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
  res.json({ bay });
}));

router.get('/loans', asyncHandler(async (req, res) => {
  const equipmentIds = await Equipment.find({ attendant: req.user.sub }).distinct('_id');
  const loans = await Loan.find({
    equipment: { $in: equipmentIds },
    status: { $ne: 'completed' },
  }).populate('borrower', 'name email')
    .populate('equipment', 'name category labName bayName')
    .sort({ startsAt: 1 });
  res.json({ loans });
}));

router.patch('/loans/:id/status', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid loan id');
  const transitions = { upcoming: 'active', active: 'completed' };
  const equipmentIds = await Equipment.find({ attendant: req.user.sub }).distinct('_id');
  const loan = await Loan.findOne({ _id: req.params.id, equipment: { $in: equipmentIds } });
  if (!loan) throw new HttpError(404, 'Loan not found');
  if (transitions[loan.status] !== req.body.status) {
    throw new HttpError(409, 'Loans can only move from upcoming to active or active to completed');
  }
  if (req.body.status === 'active' && (loan.startsAt > new Date() || loan.endsAt <= new Date())) {
    throw new HttpError(409, 'Check out equipment during its reserved time window');
  }
  const updated = await Loan.findOneAndUpdate(
    { _id: loan._id, status: loan.status },
    { $set: { status: req.body.status } }, { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(409, 'Loan status changed; refresh and try again');
  res.json({ loan: updated });
}));

module.exports = router;
