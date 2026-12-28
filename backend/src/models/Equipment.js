const mongoose = require('mongoose');

const windowSchema = new mongoose.Schema({
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
}, { _id: false });

const equipmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 2000 },
  category: { type: String, required: true, trim: true, maxlength: 80 },
  labName: { type: String, required: true, trim: true, maxlength: 100 },
  bayName: { type: String, required: true, trim: true, maxlength: 100 },
  attendant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  stock: { type: Number, required: true, min: 1 },
  windows: { type: [windowSchema], default: [] },
  scheduleVersion: { type: Number, default: 0, select: false },
}, { timestamps: true });

equipmentSchema.index({ category: 1, labName: 1 });

module.exports = mongoose.model('Equipment', equipmentSchema);
