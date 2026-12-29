import { db } from './firebase.js';
import { getUserId, getUserName } from './session.js';
import { updateMyPosition } from './map.js';
import { dispatchSosPush } from './push.js';
import { enqueueOfflineAction, flushOfflineActions, hasOfflineAction } from './offline-queue.js';
import {
  getAdaptiveLocationConfig,
  isValidGpsFix,
  shouldAcceptGpsFix,
  shouldRecordBreadcrumb
} from './utils/location.js';

const MAX_PUBLISH_ACCURACY_METERS = 5000;
const STALE_AFTER_MS = 90 * 1000;
const STATUS_REFRESH_MS = 15000;
const BREADCRUMB_RETENTION_MS = 24 * 60 * 60 * 1000;
let lastFix = null;
let lastBreadcrumb = null;
let lastGoodFixAt = null;
let sharingStartedAt = null;
let pollTimer = null;
let heartbeatId = null;
let freshnessIntervalId = null;
let battery = null;
let batteryListeners = null;
let requestInFlight = false;
let sharingActive = false;
let pollGeneration = 0;
const positionListeners = [];
window.addEventListener('family-tracker:breadcrumb-preference-changed', () => { lastBreadcrumb = null; });

function setStatus(message) {
  const status = document.getElementById('status-text');
  if (status) status.textContent = message;
}

export function getLastPosition() {
  return lastFix ? { lat: lastFix.lat, lng: lastFix.lng } : null;
}

export function onPosition(callback) {
  if (typeof callback === 'function') positionListeners.push(callback);
}

function handleOffline() {
  setStatus('Offline · actions are saved on this device until they can sync');
}

async function sendLocation(payload) {
  if (!payload || !Number.isFinite(payload.lat) || !Number.isFinite(payload.lng) ||
      !Number.isFinite(payload.accuracy) || !Number.isFinite(payload.createdAt) || Date.now() - payload.createdAt > 30000) {
    return false;
  }
  const uid = getUserId();
  if (!uid) return;
  await db.ref('locations/' + uid).update({
    name: payload.name,
    lat: payload.lat,
    lng: payload.lng,
    accuracy: payload.accuracy,
    timestamp: firebase.database.ServerValue.TIMESTAMP,
    locationTimestamp: payload.createdAt
  });
  return true;
}

async function sendQueuedCheckin(payload) {
  const uid = getUserId();
  if (!uid) return;
  await db.ref('checkins/' + uid).set({
    name: payload.name,
    status: 'safe',
    ...(Number.isFinite(payload.lat) && Number.isFinite(payload.lng)
      ? { lat: payload.lat, lng: payload.lng }
      : {}),
    checkedInAt: Number.isFinite(payload.createdAt) ? payload.createdAt : firebase.database.ServerValue.TIMESTAMP
  });
}

async function sendQueuedSos(payload) {
  const uid = getUserId();
  if (!uid) return;
  const changes = {
    name: payload.name || getUserName(),
    sos: true,
    sosAt: firebase.database.ServerValue.TIMESTAMP
  };
  if (Number.isFinite(payload.lat) && Number.isFinite(payload.lng)) {
    changes.lat = payload.lat;
    changes.lng = payload.lng;
  }
  await db.ref('locations/' + uid).update(changes);
  dispatchSosPush().catch((error) => console.warn('Queued SOS push dispatch failed:', error));
  setStatus('Queued SOS sent · confirm with family by phone if urgent');
}

async function flushQueuedActions() {
  const uid = getUserId();
  if (!uid || !navigator.onLine) return;
  let queuedSosSent = false;
  const sent = await flushOfflineActions(uid, {
    location: sendLocation,
    checkin: sendQueuedCheckin,
    sos: async (payload) => {
      await sendQueuedSos(payload);
      queuedSosSent = true;
    },
    confirmSOS: async () => {
      const confirmed = window.confirm(
        'An SOS was saved on this device while offline. Send it to your family now? It has not been sent yet.'
      );
      return confirmed;
    }
  });
  if (!hasOfflineAction(uid, 'sos')) {
    window.dispatchEvent(new Event(queuedSosSent ? 'family-tracker:sos-sent' : 'family-tracker:sos-queue-cancelled'));
  }
  if (sent > 0) { setStatus(sent + ' saved action(s) synced'); window.dispatchEvent(new CustomEvent('family-tracker:toast', { detail: { message: sent + ' saved action(s) synced.', type: 'success' } })); }
}

async function handleOnline() {
  setStatus('Online · acquiring a fresh GPS fix');
  const uid = getUserId();
  if (uid) await initializeBreadcrumbs(uid).catch((error) => console.warn('Breadcrumb initialization failed:', error));
  flushQueuedActions().catch((error) => console.warn('Offline action sync failed:', error));
  requestPosition();
}

function checkLocationFreshness() {
  if (!navigator.onLine) return;
  const referenceTime = lastGoodFixAt || sharingStartedAt;
  if (!referenceTime || Date.now() - referenceTime < STALE_AFTER_MS) return;
  setStatus(lastGoodFixAt ? 'GPS location is stale · waiting for a fresh fix' : 'Waiting for GPS · check location permission');
}

function isBreadcrumbsEnabled(uid) {
  try { return localStorage.getItem('family-tracker-breadcrumbs-enabled-' + uid) === 'true'; }
  catch (error) { return false; }
}

function isBreadcrumbDeletionPending(uid) {
  try { return localStorage.getItem('family-tracker-breadcrumbs-delete-pending-' + uid) === 'true'; }
  catch (error) { return false; }
}

function currentBatteryLevel() {
  return battery ? battery.level * 100 : null;
}

function currentChargingState() {
  return battery ? battery.charging : false;
}

function scheduleNext(intervalMs) {
  if (!sharingActive) return;
  if (pollTimer !== null) clearTimeout(pollTimer);
  pollTimer = setTimeout(() => {
    pollTimer = null;
    requestPosition();
  }, intervalMs);
}

async function saveBreadcrumb(fix) {
  const uid = getUserId();
  if (!uid || !isBreadcrumbsEnabled(uid)) return;
  if (!navigator.onLine || !shouldRecordBreadcrumb(lastBreadcrumb, fix, 30)) return;
  try {
    await db.ref('breadcrumbs/' + uid).push().set({
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      recordedAt: firebase.database.ServerValue.TIMESTAMP
    });
    lastBreadcrumb = fix;
    await pruneBreadcrumbs(uid);
  } catch (error) {
    console.warn('Location breadcrumb could not sync:', error);
    setStatus('GPS live · movement trail could not sync; check connection or Firebase rules');
  }
}

async function pruneBreadcrumbs(uid) {
  const cutoff = Date.now() - BREADCRUMB_RETENTION_MS;
  const ref = db.ref('breadcrumbs/' + uid);
  const snapshot = await ref.orderByChild('recordedAt').endAt(cutoff).once('value');
  const oldEntries = snapshot.val() || {};
  const removals = {};
  Object.keys(oldEntries).forEach((key) => { removals[key] = null; });
  if (Object.keys(removals).length) await ref.update(removals);
}

async function initializeBreadcrumbs(uid) {
  const ref = db.ref('breadcrumbs/' + uid);
  if (!isBreadcrumbsEnabled(uid)) {
    lastBreadcrumb = null;
    if (isBreadcrumbDeletionPending(uid)) {
      await ref.remove();
      try { localStorage.removeItem('family-tracker-breadcrumbs-delete-pending-' + uid); }
      catch (error) { console.warn('Breadcrumb deletion state could not be cleared:', error); }
    }
    return;
  }
  await pruneBreadcrumbs(uid);
  const snapshot = await ref.orderByChild('recordedAt').limitToLast(1).once('value');
  const entries = snapshot.val() || {};
  const latest = Object.values(entries)[0];
  if (latest && isValidGpsFix(latest)) lastBreadcrumb = latest;
}

async function publishFix(fix) {
  const uid = getUserId();
  if (!uid) return;
  const payload = { ...fix, name: getUserName(), createdAt: Date.now() };
  if (!navigator.onLine) {
    const saved = enqueueOfflineAction(uid, 'location', payload);
    setStatus(saved ? 'GPS available · location saved locally, not shared yet' : 'GPS available · offline storage unavailable, location not saved');
    return;
  }

  await db.ref('locations/' + uid).update({
    name: payload.name,
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy,
    timestamp: firebase.database.ServerValue.TIMESTAMP,
    locationTimestamp: firebase.database.ServerValue.TIMESTAMP
  });
  await db.ref('telemetry/' + uid).update({
    accuracy: fix.accuracy,
    speed: fix.speed,
    movement: fix.speed >= 8.3 ? 'Driving' : fix.speed >= 0.7 ? 'Walking' : 'Stationary',
    updatedAt: firebase.database.ServerValue.TIMESTAMP
  });
  setStatus('Live GPS · ±' + Math.round(fix.accuracy) + ' m');
  await saveBreadcrumb(fix);
}

function requestPosition() {
  if (!sharingActive || requestInFlight || !navigator.geolocation) return;
  requestInFlight = true;
  const generation = pollGeneration;
  const config = getAdaptiveLocationConfig({
    speed: lastFix ? lastFix.speed : 2,
    batteryLevel: currentBatteryLevel(),
    charging: currentChargingState()
  });

  navigator.geolocation.getCurrentPosition(async (position) => {
    if (generation !== pollGeneration) return;
    requestInFlight = false;
    const coords = position.coords;
    const fix = {
      lat: coords.latitude,
      lng: coords.longitude,
      accuracy: coords.accuracy,
      speed: Number.isFinite(coords.speed) && coords.speed >= 0 ? coords.speed : 0
    };
    if (!isValidGpsFix(fix) || fix.accuracy > MAX_PUBLISH_ACCURACY_METERS) {
      setStatus('GPS accuracy is weak · waiting for a better fix');
      scheduleNext(config.intervalMs);
      return;
    }

    lastGoodFixAt = Date.now();
    if (!shouldAcceptGpsFix(lastFix, fix)) {
      setStatus('GPS stable · filtering small position drift');
      scheduleNext(config.intervalMs);
      return;
    }

    lastFix = fix;
    updateMyPosition(fix.lat, fix.lng, fix.accuracy, getUserName());
    positionListeners.forEach((callback) => {
      try { callback(fix.lat, fix.lng, fix.accuracy, fix.speed); }
      catch (error) { console.error('Position listener failed:', error); }
    });

    try {
      await publishFix(fix);
    } catch (error) {
      console.error('Location sync failed:', error);
      if (!navigator.onLine) {
        const saved = enqueueOfflineAction(getUserId(), 'location', { ...fix, name: getUserName(), createdAt: Date.now() });
        setStatus(saved ? 'GPS available · saved locally, sync pending' : 'GPS available · offline storage unavailable');
      } else {
        setStatus('GPS available · sync failed, check connection');
      }
    }

    const next = getAdaptiveLocationConfig({
      speed: fix.speed,
      batteryLevel: currentBatteryLevel(),
      charging: currentChargingState()
    });
    if (currentBatteryLevel() !== null && currentBatteryLevel() < 15 && !currentChargingState()) {
      setStatus('Low battery · GPS updates slowed to preserve power');
    }
    scheduleNext(next.intervalMs);
  }, (error) => {
    if (generation !== pollGeneration) return;
    requestInFlight = false;
    const messages = {
      1: 'Location permission denied · allow access in browser settings',
      2: 'GPS temporarily unavailable · retrying',
      3: 'GPS timed out · retrying'
    };
    setStatus(messages[error.code] || 'Location unavailable');
    scheduleNext(Math.max(config.intervalMs, 30000));
  }, {
    enableHighAccuracy: config.enableHighAccuracy,
    maximumAge: config.maximumAge,
    timeout: 25000
  });
}

async function initBattery() {
  if (!navigator.getBattery) return;
  try {
    battery = await navigator.getBattery();
    const update = () => {
      if (sharingActive) {
        requestPosition();
      }
    };
    if (batteryListeners) {
      battery.removeEventListener('levelchange', batteryListeners.update);
      battery.removeEventListener('chargingchange', batteryListeners.update);
    }
    batteryListeners = { update };
    battery.addEventListener('levelchange', update);
    battery.addEventListener('chargingchange', update);
  } catch (error) {
    console.warn('Battery-aware GPS settings unavailable:', error);
  }
}

export function stopLocationSharing() {
  sharingActive = false;
  pollGeneration += 1;
  requestInFlight = false;
  if (pollTimer !== null) { clearTimeout(pollTimer); pollTimer = null; }
  if (heartbeatId !== null) { clearInterval(heartbeatId); heartbeatId = null; }
  if (freshnessIntervalId !== null) { clearInterval(freshnessIntervalId); freshnessIntervalId = null; }
  window.removeEventListener('offline', handleOffline);
  window.removeEventListener('online', handleOnline);
}

export async function startLocationSharing() {
  if (!navigator.geolocation) {
    setStatus('Location is not supported on this browser');
    return;
  }
  stopLocationSharing();
  lastFix = null;
  lastBreadcrumb = null;
  lastGoodFixAt = null;
  sharingStartedAt = Date.now();
  sharingActive = true;
  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);
  if (!navigator.onLine) handleOffline();

  initBattery();
  if (navigator.onLine) {
    const uid = getUserId();
    if (uid) await initializeBreadcrumbs(uid).catch((error) => console.warn('Breadcrumb initialization failed:', error));
    flushQueuedActions().catch((error) => console.warn('Offline action sync failed:', error));
  }
  requestPosition();

  freshnessIntervalId = setInterval(checkLocationFreshness, STATUS_REFRESH_MS);
  heartbeatId = setInterval(async () => {
    if (!navigator.onLine) return;
    try {
      await db.ref('locations/' + getUserId()).update({
        timestamp: firebase.database.ServerValue.TIMESTAMP
      });
    } catch (error) {
      console.error('Location heartbeat failed:', error);
    }
  }, 30000);
}
