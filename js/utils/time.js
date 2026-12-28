// Time helpers used by the family list and map markers.
export const STALE_THRESHOLD_MS = 90 * 1000;

function validTimestamp(timestamp) {
  return typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0;
}

export function isStale(timestamp) {
  return !validTimestamp(timestamp) || (Date.now() - timestamp) > STALE_THRESHOLD_MS;
}

export function timeAgo(timestamp) {
  if (!validTimestamp(timestamp)) return 'never';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + 'm ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h ago';
  return Math.floor(hours / 24) + 'd ago';
}
