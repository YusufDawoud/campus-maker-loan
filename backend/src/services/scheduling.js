const Equipment = require('../models/Equipment');
const LabBay = require('../models/LabBay');
const Loan = require('../models/Loan');
const { HttpError } = require('../utils/errors');
const { fitsAvailability, peakConcurrentUnits } = require('../utils/time');

const activeLoanQuery = (now = new Date()) => ({
  status: { $ne: 'completed' },
  $or: [{ status: 'active' }, { endsAt: { $gt: now } }],
});

function validateWindows(windows) {
  if (!Array.isArray(windows)) throw new HttpError(400, 'windows must be an array');
  const normalized = windows.map((window) => {
    if (!window || typeof window !== 'object') {
      throw new HttpError(400, 'Each availability window must be an object');
    }
    const startsAt = new Date(window.startsAt);
    const endsAt = new Date(window.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
      throw new HttpError(400, 'Each availability window must have a valid start before its end');
    }
    return { startsAt, endsAt };
  }).sort((a, b) => a.startsAt - b.startsAt);
  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index].startsAt < normalized[index - 1].endsAt) {
      throw new HttpError(409, 'Availability windows cannot overlap');
    }
  }
  return normalized;
}

async function getBay(labName, bayName, session) {
  const bay = await LabBay.findOne({ labName, bayName }).session(session);
  if (!bay) throw new HttpError(409, 'The assigned lab bay is not configured');
  return bay;
}

async function validateReservation(equipment, startsAt, endsAt, session, excludeLoanId) {
  if (!fitsAvailability(equipment.windows, startsAt, endsAt)) {
    throw new HttpError(409, 'The requested loan must fit within an equipment availability window');
  }
  const bay = await getBay(equipment.labName, equipment.bayName, session);
  const equipmentIds = await Equipment.find({ labName: equipment.labName, bayName: equipment.bayName })
    .distinct('_id').session(session);
  const query = {
    ...activeLoanQuery(),
    equipment: { $in: equipmentIds },
    startsAt: { $lt: endsAt },
    endsAt: { $gt: startsAt },
  };
  if (excludeLoanId) query._id = { $ne: excludeLoanId };
  const reservations = await Loan.find(query).select('equipment startsAt endsAt').session(session);
  const itemReservations = reservations.filter((loan) => loan.equipment.equals(equipment._id));
  if (peakConcurrentUnits(itemReservations, startsAt, endsAt) + 1 > equipment.stock) {
    throw new HttpError(409, 'No equipment units are available for the requested time window');
  }
  if (peakConcurrentUnits(reservations, startsAt, endsAt) + 1 > bay.capacity) {
    throw new HttpError(409, 'The assigned lab bay has no capacity for the requested time window');
  }
  return bay;
}

async function availableEquipment({ category, labName, startsAt, endsAt, borrowerId }) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end || start <= new Date()) {
    throw new HttpError(400, 'A valid startsAt and endsAt time range is required');
  }
  if (borrowerId && await Loan.exists({
    borrower: borrowerId, status: { $ne: 'completed' },
    startsAt: { $lt: end }, endsAt: { $gt: start },
  })) return [];
  const filter = {};
  if (category) filter.category = category;
  if (labName) filter.labName = labName;
  const equipment = await Equipment.find(filter).populate('attendant', 'name email');
  const available = [];
  for (const item of equipment) {
    if (!fitsAvailability(item.windows, start, end)) continue;
    const bay = await LabBay.findOne({ labName: item.labName, bayName: item.bayName });
    if (!bay) continue;
    const equipmentIds = await Equipment.find({ labName: item.labName, bayName: item.bayName }).distinct('_id');
    const reservations = await Loan.find({
      ...activeLoanQuery(),
      equipment: { $in: equipmentIds },
      startsAt: { $lt: end },
      endsAt: { $gt: start },
    }).select('equipment startsAt endsAt');
    const ownReservations = reservations.filter((loan) => loan.equipment.equals(item._id));
    const remaining = item.stock - peakConcurrentUnits(ownReservations, start, end);
    const bayRemaining = bay.capacity - peakConcurrentUnits(reservations, start, end);
    if (remaining > 0 && bayRemaining > 0) {
      available.push({ ...item.toObject(), remainingUnits: Math.min(remaining, bayRemaining) });
    }
  }
  return available;
}

module.exports = {
  activeLoanQuery,
  availableEquipment,
  getBay,
  validateReservation,
  validateWindows,
};
