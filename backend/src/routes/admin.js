const express = require('express');
const Equipment = require('../models/Equipment');
const Loan = require('../models/Loan');
const User = require('../models/User');
const { authenticate, authorize } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/errors');

const router = express.Router();
router.use(authenticate, authorize('admin'));

router.get('/directory', asyncHandler(async (req, res) => {
  const [attendants, equipment] = await Promise.all([
    User.find({ role: 'attendant' }).select('name email createdAt').sort({ name: 1 }),
    Equipment.find().populate('attendant', 'name email').sort({ labName: 1, name: 1 }),
  ]);
  res.json({ attendants, equipment });
}));

router.get('/loans', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.category || req.query.labName || req.query.bayName) {
    const equipmentFilter = {};
    if (req.query.category) equipmentFilter.category = req.query.category;
    if (req.query.labName) equipmentFilter.labName = req.query.labName;
    if (req.query.bayName) equipmentFilter.bayName = req.query.bayName;
    filter.equipment = { $in: await Equipment.find(equipmentFilter).distinct('_id') };
  }
  if (req.query.from || req.query.to) {
    filter.startsAt = {};
    if (req.query.from) {
      filter.startsAt.$gte = new Date(req.query.from);
      if (!Number.isFinite(filter.startsAt.$gte.getTime())) {
        throw new HttpError(400, 'Invalid from date');
      }
    }
    if (req.query.to) {
      filter.startsAt.$lte = new Date(req.query.to);
      if (!Number.isFinite(filter.startsAt.$lte.getTime())) {
        throw new HttpError(400, 'Invalid to date');
      }
    }
    if (filter.startsAt.$gte && filter.startsAt.$lte &&
        filter.startsAt.$gte > filter.startsAt.$lte) {
      throw new HttpError(400, 'from must be earlier than or equal to to');
    }
  }
  const loans = await Loan.find(filter)
    .populate('borrower', 'name email')
    .populate('equipment', 'name category labName bayName')
    .populate('attendant', 'name email')
    .sort({ startsAt: -1 });
  res.json({ loans });
}));

router.get('/analytics', asyncHandler(async (req, res) => {
  const [topBorrowers, topEquipment] = await Promise.all([
    Loan.aggregate([
      { $group: { _id: '$borrower', loanCount: { $sum: 1 } } },
      { $sort: { loanCount: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: '$user' },
      { $project: { _id: 0, name: '$user.name', email: '$user.email', loanCount: 1 } },
    ]),
    Loan.aggregate([
      { $group: { _id: '$equipment', loanCount: { $sum: 1 } } },
      { $sort: { loanCount: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'equipment', localField: '_id', foreignField: '_id', as: 'item' } },
      { $unwind: '$item' },
      { $project: { _id: 0, name: '$item.name', category: '$item.category', loanCount: 1 } },
    ]),
  ]);
  res.json({ topBorrowers, topEquipment });
}));

module.exports = router;
