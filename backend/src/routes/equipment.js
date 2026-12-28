const express = require('express');
const { availableEquipment } = require('../services/scheduling');
const { asyncHandler } = require('../utils/errors');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/availability', authenticate, asyncHandler(async (req, res) => {
  const items = await availableEquipment({
    category: req.query.category,
    labName: req.query.labName,
    startsAt: req.query.startsAt,
    endsAt: req.query.endsAt,
    borrowerId: req.user.role === 'borrower' ? req.user.sub : undefined,
  });
  res.json({ items });
}));

module.exports = router;
