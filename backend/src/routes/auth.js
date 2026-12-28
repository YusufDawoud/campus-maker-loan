const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RevokedToken = require('../models/RevokedToken');
const { CaptchaChallenge, VerificationChallenge } = require('../models/Challenge');
const { createCaptcha, consumeCaptcha } = require('../services/captcha');
const { sendVerificationCode } = require('../services/email');
const { authenticate } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/errors');

const router = express.Router();

function codeHash(code) {
  return crypto.createHmac('sha256', process.env.EMAIL_OTP_SECRET).update(code).digest('hex');
}

function issueToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, name: user.name }, process.env.JWT_SECRET, {
    expiresIn: '24h',
    jwtid: crypto.randomUUID(),
  });
}

router.get('/captcha', asyncHandler(async (req, res) => {
  res.json(await createCaptcha());
}));

router.post('/register', asyncHandler(async (req, res) => {
  const { name, email, password, role, captchaId, captchaAnswer } = req.body;
  await consumeCaptcha(captchaId, captchaAnswer);
  if (typeof name !== 'string' || !name.trim() ||
      typeof email !== 'string' || !email.trim() ||
      typeof password !== 'string' ||
      !['borrower', 'attendant'].includes(role)) {
    throw new HttpError(400, 'name, email, password, and a borrower or attendant role are required');
  }
  if (String(password).length < 8) throw new HttpError(400, 'Password must contain at least 8 characters');
  const normalizedEmail = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new HttpError(400, 'Enter a valid email address');
  }
  if (await User.exists({ email: normalizedEmail })) throw new HttpError(409, 'An account with this email already exists');

  const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await VerificationChallenge.deleteMany({ email: normalizedEmail });
  const challenge = await VerificationChallenge.create({
    email: normalizedEmail,
    codeHash: codeHash(otp),
    userData: { name: String(name).trim(), passwordHash: await bcrypt.hash(password, 12), role },
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  try {
    await sendVerificationCode(normalizedEmail, otp);
  } catch (error) {
    await VerificationChallenge.deleteOne({ _id: challenge._id });
    throw error;
  }
  res.status(202).json({ message: 'Verification code sent to the provided email address' });
}));

router.post('/verify-email', asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();
  const challenge = await VerificationChallenge.findOneAndUpdate(
    { email, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } },
    { $inc: { attempts: 1 } }, { returnDocument: 'after' },
  ).select('+codeHash');
  if (!challenge) {
    throw new HttpError(400, 'Verification code is invalid or expired');
  }
  if (!crypto.timingSafeEqual(Buffer.from(challenge.codeHash), Buffer.from(codeHash(code)))) {
    throw new HttpError(400, 'Verification code is incorrect');
  }
  const consumed = await VerificationChallenge.findOneAndDelete({ _id: challenge._id, codeHash: codeHash(code) });
  if (!consumed) throw new HttpError(400, 'Verification code was already used or replaced');
  const existing = await User.findOne({ email }).select('_id');
  if (existing) {
    await challenge.deleteOne();
    throw new HttpError(409, 'An account with this email already exists');
  }
  const user = await User.create({ email, ...challenge.userData });
  await challenge.deleteOne();
  res.status(201).json({
    token: issueToken(user),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password, captchaId, captchaAnswer } = req.body;
  await consumeCaptcha(captchaId, captchaAnswer);
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(String(password || ''), user.passwordHash))) {
    throw new HttpError(401, 'Email or password is incorrect');
  }
  res.json({
    token: issueToken(user),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
}));

router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  const tokenHash = crypto.createHash('sha256').update(req.authToken).digest('hex');
  await RevokedToken.create({ tokenHash, expiresAt: new Date(req.user.exp * 1000) });
  res.status(200).json({ message: 'Session signed out' });
}));

module.exports = router;
