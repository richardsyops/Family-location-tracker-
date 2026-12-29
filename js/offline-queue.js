const STORAGE_KEY = 'family-tracker-offline-actions-v1';
const ACTION_TTL = {
  location: 2 * 60 * 1000,
  checkin: 30 * 60 * 1000,
  sos: 5 * 60 * 1000
};

function readQueue() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter((item) =>
      item && typeof item.uid === 'string' && item.uid.length <= 128 && !item.uid.includes('/') &&
      Object.prototype.hasOwnProperty.call(ACTION_TTL, item.type) &&
      Number.isFinite(item.createdAt) && item.payload && typeof item.payload === 'object'
    ) : [];
  } catch (error) {
    return [];
  }
}

function writeQueue(queue) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
    return true;
  } catch (error) {
    return false;
  }
}

export function enqueueOfflineAction(uid, type, payload, now = Date.now()) {
  if (typeof uid !== 'string' || !uid || uid.length > 128 || uid.includes('/') || !Object.prototype.hasOwnProperty.call(ACTION_TTL, type) ||
      !payload || typeof payload !== 'object' || !Number.isFinite(now)) return false;

  const queue = readQueue().filter((item) => !(item.uid === uid && item.type === type));
  queue.push({
    uid,
    type,
    payload,
    createdAt: now,
    expiresAt: now + ACTION_TTL[type]
  });
  return writeQueue(queue.slice(-30));
}

export function removeOfflineAction(uid, type) {
  if (typeof uid !== 'string' || !uid || uid.length > 128 || uid.includes('/') || !Object.prototype.hasOwnProperty.call(ACTION_TTL, type)) return false;
  return writeQueue(readQueue().filter((item) => !(item.uid === uid && item.type === type)));
}

export function hasOfflineAction(uid, type, now = Date.now()) {
  if (typeof uid !== 'string' || !uid || !Object.prototype.hasOwnProperty.call(ACTION_TTL, type)) return false;
  return readQueue().some((item) => item.uid === uid && item.type === type && item.expiresAt > now);
}

export function getOfflineActionCount(uid, now = Date.now()) {
  if (typeof uid !== 'string' || !uid) return 0;
  return readQueue().filter((item) => item.uid === uid && item.expiresAt > now).length;
}

export async function flushOfflineActions(uid, handlers, now = Date.now()) {
  if (typeof uid !== 'string' || !uid || !handlers || typeof handlers !== 'object') return 0;
  const queue = readQueue();
  const retained = [];
  let sent = 0;

  for (const action of queue) {
    if (action.uid !== uid) {
      retained.push(action);
      continue;
    }
    if (!Number.isFinite(action.expiresAt) || action.expiresAt <= now) continue;
    const handler = handlers[action.type];
    if (typeof handler !== 'function') {
      retained.push(action);
      continue;
    }
    try {
      if (action.type === 'sos') {
        if (typeof handlers.confirmSOS !== 'function') {
          retained.push(action);
          continue;
        }
        const confirmed = await handlers.confirmSOS(action.payload);
        if (!confirmed) continue;
      }
      const result = await handler(action.payload);
      if (result !== false) sent += 1;
    } catch (error) {
      retained.push(action);
    }
  }

  if (!writeQueue(retained)) throw new Error('Could not update the local offline action queue.');
  return sent;
}
