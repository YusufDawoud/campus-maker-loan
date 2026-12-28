const express = require('express');
const Loan = require('../models/Loan');
const { authenticate, authorize } = require('../middleware/auth');
const { reserveLoan, validateLoanRequest } = require('../middleware/loanConflict');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();
router.use(authenticate, authorize('borrower'));

router.post('/loans', validateLoanRequest, reserveLoan, asyncHandler(async (req, res) => {
  res.status(201).json({ loan: req.loan });
}));

router.get('/loans', asyncHandler(async (req, res) => {
  const loans = await Loan.find({ borrower: req.user.sub })
    .populate('equipment', 'name category labName bayName')
    .populate('attendant', 'name email')
    .sort({ startsAt: -1 });
  res.json({ loans });
}));

module.exports = router;
