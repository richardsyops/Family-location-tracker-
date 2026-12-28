// Start only after authentication and explicit admin approval.
import { requireApproval } from './auth.js';
import { setSession } from './session.js';
import { initMap, updateOtherMarkers } from './map.js';
import { startLocationSharing, listenToFamily, onPosition, setEmergencyStatus, updateUserName, stopLocationSharing } from './location.js';
import { renderFamilySidebar } from './sidebar.js';

async function start() {
  const user = await requireApproval();
  setSession(user);
  initMap();
  startLocationSharing();
  window.addEventListener('pagehide', stopLocationSharing, { once: true });

  const sidebar = document.getElementById('sidebar');
  const sidebarToggle = document.getElementById('sidebar-toggle');
  const sosButton = document.getElementById('sos-btn');
  const gamesButton = document.getElementById('games-btn');
  const shakeButton = document.getElementById('shake-btn');
  const editNameButton = document.getElementById('edit-name-btn');
  let sosActive = false;

  sidebarToggle.addEventListener('click', () => {
    const hidden = sidebar.classList.toggle('hidden');
    sidebarToggle.setAttribute('aria-expanded', String(!hidden));
  });

  sosButton.disabled = true;
  sosButton.textContent = '🆘 Waiting for location…';
  onPosition(() => {
    sosButton.disabled = false;
    if (!sosActive) sosButton.textContent = '🆘 SOS';
  });

  sosButton.addEventListener('click', async () => {
    const next = !sosActive;
    sosButton.disabled = true;
    try {
      await setEmergencyStatus(next);
      sosActive = next;
      sosButton.textContent = sosActive ? '🆘 Cancel SOS' : '🆘 SOS';
      document.getElementById('status').textContent = sosActive ? 'SOS is active. Your approved family members can see it.' : 'SOS cancelled.';
    } catch (error) {
      document.getElementById('status').textContent = error.message || 'Could not update SOS status.';
    } finally {
      sosButton.disabled = false;
    }
  });

  editNameButton.addEventListener('click', async () => {
    const nextName = prompt('What name should your family see?', user.displayName || user.email?.split('@')[0] || '');
    if (nextName === null) return;
    try {
      await updateUserName(nextName);
      document.getElementById('status').textContent = 'Your family display name was updated.';
    } catch (error) {
      document.getElementById('status').textContent = error.message || 'Could not update your display name.';
    }
  });

  gamesButton.disabled = true;
  gamesButton.textContent = '🎮 Games · Coming soon';
  shakeButton.disabled = true;
  shakeButton.textContent = '⚪ Shake detection · Coming soon';

  listenToFamily((allLocations) => {
    updateOtherMarkers(allLocations, user.uid);
    renderFamilySidebar(allLocations, user.uid);
    const ownLocation = allLocations[user.uid];
    if (ownLocation) sosActive = ownLocation.sos === true;
    sosButton.textContent = sosActive ? '🆘 Cancel SOS' : '🆘 SOS';
  }, (error) => {
    document.getElementById('status').textContent = 'Family feed unavailable: ' + error.message;
  });
}

start().catch((error) => {
  console.error('Family tracker could not start:', error);
  const status = document.getElementById('status');
  if (status) status.textContent = 'Could not start the family tracker. Check Firebase setup and sign-in.';
});
