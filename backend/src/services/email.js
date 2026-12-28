const nodemailer = require('nodemailer');

function createTransport() {
  const { EMAIL_HOST, EMAIL_PORT, EMAIL_SECURE, EMAIL_USER, EMAIL_PASSWORD } = process.env;
  if (!EMAIL_HOST || !EMAIL_PORT || !EMAIL_USER || !EMAIL_PASSWORD) {
    throw new Error('EMAIL_HOST, EMAIL_PORT, EMAIL_USER, and EMAIL_PASSWORD must be configured');
  }
  return nodemailer.createTransport({
    host: EMAIL_HOST,
    port: Number(EMAIL_PORT),
    secure: EMAIL_SECURE === 'true',
    auth: { user: EMAIL_USER, pass: EMAIL_PASSWORD },
  });
}

async function sendVerificationCode(email, code) {
  const message = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to: email,
    subject: 'Verify your Campus Maker Loan account',
    text: `Your verification code is ${code}. It expires in 10 minutes.`,
  };
  if (process.env.EMAIL_PROVIDER === 'resend') {
    if (!process.env.EMAIL_API_KEY || !process.env.EMAIL_FROM) {
      throw new Error('EMAIL_API_KEY and EMAIL_FROM are required for Resend');
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.EMAIL_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Verification email delivery failed (${response.status})`);
    return;
  }
  await createTransport().sendMail(message);
}

module.exports = { sendVerificationCode };
