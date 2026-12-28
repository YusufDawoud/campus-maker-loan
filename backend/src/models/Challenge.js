const mongoose = require('mongoose');

const captchaSchema = new mongoose.Schema({
  answerHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true });

const verificationSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, index: true },
  codeHash: { type: String, required: true, select: false },
  userData: {
    name: { type: String, required: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['borrower', 'attendant'], required: true },
  },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true });

module.exports = {
  CaptchaChallenge: mongoose.model('CaptchaChallenge', captchaSchema),
  VerificationChallenge: mongoose.model('VerificationChallenge', verificationSchema),
};
