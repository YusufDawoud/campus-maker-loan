const test = require('node:test');
const assert = require('node:assert/strict');
const { overlaps, peakConcurrentUnits, fitsAvailability } = require('../src/utils/time');
const { validateWindows } = require('../src/services/scheduling');
const { validateLoanRequest } = require('../src/middleware/loanConflict');
const { HttpError } = require('../src/utils/errors');

test('overlap detection treats adjacent reservations as non-overlapping', () => {
  assert.equal(overlaps('2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z', '2026-10-01T11:00:00Z', '2026-10-01T12:00:00Z'), false);
  assert.equal(overlaps('2026-10-01T10:00:00Z', '2026-10-01T11:01:00Z', '2026-10-01T11:00:00Z', '2026-10-01T12:00:00Z'), true);
});

test('peak concurrency counts simultaneous occupancy and supports stock checks', () => {
  const reservations = [
    { startsAt: new Date('2026-10-01T10:00:00Z'), endsAt: new Date('2026-10-01T11:00:00Z') },
    { startsAt: new Date('2026-10-01T10:30:00Z'), endsAt: new Date('2026-10-01T11:30:00Z') },
    { startsAt: new Date('2026-10-01T11:30:00Z'), endsAt: new Date('2026-10-01T12:00:00Z') },
  ];
  const peak = peakConcurrentUnits(reservations, '2026-10-01T10:00:00Z', '2026-10-01T12:00:00Z');
  assert.equal(peak, 2);
  assert.equal(peak + 1 > 2, true);
  assert.equal(peakConcurrentUnits(reservations, '2026-10-01T11:30:00Z', '2026-10-01T12:00:00Z') + 1 <= 2, true);
});

test('availability requires one configured window to contain the entire loan', () => {
  const windows = [{ startsAt: new Date('2026-10-01T09:00:00Z'), endsAt: new Date('2026-10-01T17:00:00Z') }];
  assert.equal(fitsAvailability(windows, '2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z'), true);
  assert.equal(fitsAvailability(windows, '2026-10-01T16:00:00Z', '2026-10-01T18:00:00Z'), false);
});

test('equipment availability windows reject invalid and overlapping entries', () => {
  const start = '2026-10-01T10:00:00Z';
  const end = '2026-10-01T11:00:00Z';
  assert.equal(validateWindows([{ startsAt: start, endsAt: end }]).length, 1);
  assert.throws(() => validateWindows([{ startsAt: end, endsAt: start }]), HttpError);
  assert.throws(() => validateWindows([
    { startsAt: start, endsAt: '2026-10-01T12:00:00Z' },
    { startsAt: '2026-10-01T11:30:00Z', endsAt: '2026-10-01T13:00:00Z' },
  ]), /cannot overlap/);
});

test('loan conflict middleware accepts only valid future reservation ranges', () => {
  const startsAt = new Date(Date.now() + 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  const request = {
    body: {
      equipmentId: '507f1f77bcf86cd799439011',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    },
  };
  let validationError;
  validateLoanRequest(request, {}, (error) => {
    validationError = error;
  });
  assert.equal(validationError, undefined);
  assert.equal(request.loanRequest.startsAt instanceof Date, true);

  const invalidRequest = { body: { ...request.body, equipmentId: 'not-an-id' } };
  validateLoanRequest(invalidRequest, {}, (error) => {
    validationError = error;
  });
  assert.equal(validationError.status, 400);
});
