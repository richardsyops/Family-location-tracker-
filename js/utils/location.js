// Pure location policy helpers. No browser, Firebase or DOM dependencies.
export function getAdaptiveLocationConfig({ speed = 0, batteryLevel = null, charging = false } = {}) {
  const moving = Number.isFinite(speed) && speed >= 1.5;
  const driving = Number.isFinite(speed) && speed >= 8.3;
  let intervalMs = driving ? 10000 : moving ? 15000 : 60000;
  let maximumAge = moving ? 5000 : 30000;
  let enableHighAccuracy = moving;

  if (Number.isFinite(batteryLevel) && batteryLevel <= 15 && charging !== true) {
    intervalMs = Math.max(intervalMs, 90000);
    maximumAge = 60000;
    enableHighAccuracy = false;
  } else if (Number.isFinite(batteryLevel) && batteryLevel <= 30 && charging !== true) {
    intervalMs = Math.max(intervalMs, 45000);
    maximumAge = 30000;
  }

  return { intervalMs, maximumAge, enableHighAccuracy };
}

export function isValidGpsFix(fix) {
  return !!fix &&
    Number.isFinite(fix.lat) && fix.lat >= -90 && fix.lat <= 90 &&
    Number.isFinite(fix.lng) && fix.lng >= -180 && fix.lng <= 180 &&
    Number.isFinite(fix.accuracy) && fix.accuracy > 0 && fix.accuracy <= 5000;
}

export function distanceBetweenPoints(a, b) {
  if (!isValidGpsFix(a) || !isValidGpsFix(b)) return NaN;
  const radians = (value) => value * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function shouldAcceptGpsFix(previous, next) {
  if (!isValidGpsFix(next)) return false;
  if (!isValidGpsFix(previous)) return true;
  const distance = distanceBetweenPoints(previous, next);
  const speed = Number.isFinite(next.speed) && next.speed >= 0 ? next.speed : 0;
  const jitterRadius = Math.max(8, Math.min(35, (previous.accuracy + next.accuracy) * 0.35));
  return distance >= jitterRadius || speed >= 1.5;
}

export function shouldRecordBreadcrumb(previous, next, minimumDistance = 30) {
  if (!isValidGpsFix(next) || !Number.isFinite(minimumDistance) || minimumDistance < 1) return false;
  if (!isValidGpsFix(previous)) return true;
  return distanceBetweenPoints(previous, next) >= minimumDistance;
}
