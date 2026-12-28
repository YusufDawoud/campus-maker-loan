const mongoose = require('mongoose');

const loanSchema = new mongoose.Schema({
  borrower: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true, index: true },
  attendant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  startsAt: { type: Date, required: true, index: true },
  endsAt: { type: Date, required: true, index: true },
  status: { type: String, enum: ['upcoming', 'active', 'completed'], default: 'upcoming', index: true },
}, { timestamps: true });

loanSchema.index({ startsAt: 1, endsAt: 1, status: 1 });

module.exports = mongoose.model('Loan', loanSchema);
