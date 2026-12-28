// Read the current GPS fix, publish it for approved family members and expose it to UI features.
import { db, auth } from './firebase.js';
import { getUserId, getUserName, setUserName } from './session.js';
import { updateMyPosition } from './map.js';

let lastLat = null;
let lastLng = null;
let watchId = null;
let heartbeatId = null;
let sosActive = false;
const positionListeners = [];

export function getLastPosition() {
  return lastLat === null ? null : { lat: lastLat, lng: lastLng };
}

export function onPosition(callback) {
  if (typeof callback === 'function') positionListeners.push(callback);
}

function locationRef() {
  return db.ref('locations/' + getUserId());
}

export async function updateUserName(name) {
  const cleanName = String(name || '').trim().slice(0, 40);
  if (!cleanName) throw new Error('Enter a name first.');
  if (auth.currentUser) await auth.currentUser.updateProfile({ displayName: cleanName });
  setUserName(cleanName);
  if (lastLat === null) return;
  await locationRef().update({ name: cleanName });
}

export function setEmergencyStatus(active) {
  if (lastLat === null || lastLng === null) {
    return Promise.reject(new Error('Wait for your first location fix before sending SOS.'));
  }
  return locationRef().update({
    sos: active === true,
    ...(active === true ? { sosAt: Date.now() } : { sosAt: null })
  }).then(() => {
    sosActive = active === true;
  });
}

export async function startLocationSharing() {
  const statusEl = document.getElementById('status');
  if (!navigator.geolocation) {
    statusEl.textContent = 'Geolocation is not supported by this browser.';
    return;
  }
  if (watchId !== null) return;
  try {
    const savedLocation = await locationRef().once('value');
    sosActive = savedLocation.child('sos').val() === true;
  } catch (error) {
    console.warn('Could not restore SOS state:', error.message);
  }

  watchId = navigator.geolocation.watchPosition(
    (position) => {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const accuracy = position.coords.accuracy;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        statusEl.textContent = 'The browser returned an invalid location fix.';
        return;
      }
      statusEl.textContent = 'Location sharing active · accuracy ±' + Math.round(accuracy) + 'm';
      updateMyPosition(lat, lng, accuracy);
      lastLat = lat;
      lastLng = lng;
      locationRef().set({
        name: getUserName(),
        lat,
        lng,
        accuracy: Number.isFinite(accuracy) ? accuracy : null,
        timestamp: Date.now(),
        sos: sosActive
      }).then(() => {
        positionListeners.forEach((callback) => callback(lat, lng));
      }).catch((error) => {
        statusEl.textContent = 'Location sync failed. Check your connection and database rules.';
        console.error('Location sync failed:', error);
      });
    },
    (error) => {
      statusEl.textContent = 'Location error: ' + error.message;
      console.error(error);
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 25000 }
  );

  heartbeatId = setInterval(() => {
    if (lastLat !== null && lastLng !== null) {
      locationRef().update({ timestamp: Date.now() }).catch((error) => {
        console.warn('Location heartbeat failed:', error.message);
      });
    }
  }, 15000);
}

export function listenToFamily(callback, onError) {
  db.ref('locations').on('value', (snapshot) => {
    callback(snapshot.val() || {});
  }, (error) => {
    if (typeof onError === 'function') onError(error);
    else console.error('Family location feed failed:', error);
  });
}

export function stopLocationSharing() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  if (heartbeatId !== null) clearInterval(heartbeatId);
  watchId = null;
  heartbeatId = null;
}
