const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const RevokedToken = require('../models/RevokedToken');
const { HttpError } = require('../utils/errors');

function authenticate(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return next(new HttpError(401, 'Authentication required'));
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return next(new HttpError(401, 'Session is invalid or expired'));
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  RevokedToken.exists({ tokenHash }).then((revoked) => {
    if (revoked) return next(new HttpError(401, 'Session has been signed out'));
    req.user = payload;
    req.authToken = token;
    return next();
  }).catch(next);
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new HttpError(403, 'You are not allowed to perform this action'));
    }
    return next();
  };
}

module.exports = { authenticate, authorize };
