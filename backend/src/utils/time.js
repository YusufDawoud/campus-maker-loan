function overlaps(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(aEnd) > new Date(bStart);
}

function peakConcurrentUnits(reservations, start, end) {
  const events = [];
  for (const reservation of reservations) {
    const clippedStart = Math.max(new Date(start).getTime(), new Date(reservation.startsAt).getTime());
    const clippedEnd = Math.min(new Date(end).getTime(), new Date(reservation.endsAt).getTime());
    if (clippedStart < clippedEnd) {
      events.push([clippedStart, 1], [clippedEnd, -1]);
    }
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let peak = 0;
  for (const [, change] of events) {
    current += change;
    peak = Math.max(peak, current);
  }
  return peak;
}

function fitsAvailability(windows, startsAt, endsAt) {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  return windows.some((window) =>
    new Date(window.startsAt).getTime() <= start &&
    new Date(window.endsAt).getTime() >= end
  );
}

module.exports = { overlaps, peakConcurrentUnits, fitsAvailability };
