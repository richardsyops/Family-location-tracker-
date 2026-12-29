import { requireApproval, showApprovalError } from './auth.js';
import { setSession } from './session.js';
import { initMap, updateOtherMarkers, focusOn, recenterOnFamily } from './map.js';
import { startLocationSharing, listenToFamily, onPosition, getLastPosition } from './location.js';
import { initSidebar, updateSidebar, updateOwnTelemetry } from './sidebar.js';
import { initAdmin } from './admin.js';
import { initSos, updateSos } from './sos.js';
import { initSafety } from './safety.js';
import './toast.js';

const statusText = document.getElementById('status-text');

try {
  initMap();
  statusText.textContent = 'Map ready · waiting for secure access';
} catch (error) {
  console.error('Map initialization failed:', error);
  statusText.textContent = 'Map tiles could not load. Check your connection.';
}

async function start() {
  let user;
  try {
    user = await requireApproval(9000);
  } catch (error) {
    console.error('Tracker access verification failed:', error);
    statusText.textContent = 'Access verification failed. Retry or log out.';
    showApprovalError(error, start);
    return;
  }

  try {
    setSession(user);
    initSidebar();
    initSos(user);
    const admin = await initAdmin(user).catch((error) => {
      console.error('Administrator panel could not initialize:', error);
      return false;
    });
    const safety = initSafety(user, admin);
    onPosition((lat, lng, accuracy, speed) => {
      updateOwnTelemetry(lat, lng, accuracy, speed);
      safety.checkPosition(lat, lng);
    });
    startLocationSharing();
    listenToFamily((allLocations) => {
      updateOtherMarkers(allLocations, user.uid);
      updateSidebar(allLocations, user.uid);
      updateSos(allLocations, user.uid);
    });
    safety.start();
    document.getElementById('fit-family-btn').addEventListener('click', recenterOnFamily);
    document.getElementById('locate-btn').addEventListener('click', () => {
      const position = getLastPosition();
      if (position) focusOn(position.lat, position.lng);
    });
  } catch (error) {
    console.error('Tracker startup failed:', error);
    statusText.textContent = 'Tracker could not finish starting. Reload after checking your connection.';
  }
}

start();
