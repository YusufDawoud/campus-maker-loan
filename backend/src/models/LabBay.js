const mongoose = require('mongoose');

const labBaySchema = new mongoose.Schema({
  labName: { type: String, required: true, trim: true },
  bayName: { type: String, required: true, trim: true },
  capacity: { type: Number, required: true, min: 1 },
  scheduleVersion: { type: Number, default: 0, select: false },
}, { timestamps: true });

labBaySchema.index({ labName: 1, bayName: 1 }, { unique: true });

module.exports = mongoose.model('LabBay', labBaySchema);
