const mongoose = require('mongoose');
const Equipment = require('../models/Equipment');
const LabBay = require('../models/LabBay');
const Loan = require('../models/Loan');
const User = require('../models/User');
const { activeLoanQuery, validateReservation } = require('../services/scheduling');
const { asyncHandler, HttpError } = require('../utils/errors');

function validateLoanRequest(req, res, next) {
  const equipmentId = req.body.equipmentId;
  const startsAt = new Date(req.body.startsAt);
  const endsAt = new Date(req.body.endsAt);
  if (!mongoose.isValidObjectId(equipmentId) ||
      !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt ||
      startsAt <= new Date()) {
    return next(new HttpError(400, 'A valid equipmentId and future loan time range are required'));
  }
  req.loanRequest = { equipmentId, startsAt, endsAt };
  return next();
}

const reserveLoan = asyncHandler(async (req, res, next) => {
  const { equipmentId, startsAt, endsAt } = req.loanRequest;
  const session = await mongoose.startSession();
  let loan;
  try {
    await session.withTransaction(async () => {
      const borrower = await User.findByIdAndUpdate(
        req.user.sub,
        { $inc: { scheduleVersion: 1 } },
        { returnDocument: 'after', session },
      );
      const equipment = await Equipment.findByIdAndUpdate(
        equipmentId,
        { $inc: { scheduleVersion: 1 } },
        { returnDocument: 'after', session },
      );
      if (!borrower || !equipment) {
        throw new HttpError(404, 'Borrower or equipment was not found');
      }
      const bay = await LabBay.findOneAndUpdate(
        { labName: equipment.labName, bayName: equipment.bayName },
        { $inc: { scheduleVersion: 1 } },
        { returnDocument: 'after', session },
      );
      if (!bay) throw new HttpError(409, 'The assigned lab bay is not configured');

      const borrowerConflict = await Loan.exists({
        borrower: borrower._id,
        ...activeLoanQuery(),
        startsAt: { $lt: endsAt },
        endsAt: { $gt: startsAt },
      }).session(session);
      if (borrowerConflict) {
        throw new HttpError(409, 'You already have a loan overlapping this time window');
      }
      await validateReservation(equipment, startsAt, endsAt, session);
      [loan] = await Loan.create([{
        borrower: borrower._id,
        equipment: equipment._id,
        attendant: equipment.attendant,
        startsAt,
        endsAt,
      }], { session });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
  await loan.populate('equipment', 'name category labName bayName');
  req.loan = loan;
  return next();
});

module.exports = { reserveLoan, validateLoanRequest };
