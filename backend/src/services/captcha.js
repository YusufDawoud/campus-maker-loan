const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { CaptchaChallenge } = require('../models/Challenge');
const { HttpError } = require('../utils/errors');

function digest(answer) {
  return crypto.createHmac('sha256', process.env.CAPTCHA_SECRET)
    .update(String(answer).trim().toLowerCase())
    .digest('hex');
}

async function createCaptcha() {
  const left = crypto.randomInt(2, 10);
  const right = crypto.randomInt(1, 10);
  const challenge = await CaptchaChallenge.create({
    answerHash: digest(left + right),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });
  return { captchaId: challenge.id, question: `${left} + ${right} = ?` };
}

async function consumeCaptcha(captchaId, answer) {
  if (!mongoose.isValidObjectId(captchaId) || answer === undefined || answer === null) {
    throw new HttpError(400, 'A CAPTCHA challenge and answer are required');
  }
  const challenge = await CaptchaChallenge.findOneAndDelete({
    _id: captchaId,
    answerHash: digest(answer),
    expiresAt: { $gt: new Date() },
  });
  if (!challenge) throw new HttpError(400, 'CAPTCHA answer is incorrect or expired');
}

module.exports = { createCaptcha, consumeCaptcha };
