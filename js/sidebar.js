import { focusOn } from './map.js';
import { isStale, timeAgo } from './utils/time.js';

export function renderFamilySidebar(allLocations, myId) {
  const list = document.getElementById('sidebar-list');
  if (!list) return;
  list.replaceChildren();

  const locations = allLocations && typeof allLocations === 'object' && !Array.isArray(allLocations)
    ? allLocations
    : {};
  const people = Object.entries(locations).filter(([id, person]) => {
    return person && Number.isFinite(person.lat) && Number.isFinite(person.lng) &&
      person.lat >= -90 && person.lat <= 90 && person.lng >= -180 && person.lng <= 180;
  });

  if (!people.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No family locations are available yet.';
    list.append(empty);
    return;
  }

  people.sort(([a], [b]) => a === myId ? -1 : b === myId ? 1 : 0);
  people.forEach(([id, person]) => {
    const stale = isStale(person.timestamp);
    const li = document.createElement('li');
    li.className = person.sos === true ? 'sos' : stale ? 'stale' : '';
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    const name = document.createElement('span');
    name.className = 'person-name';
    name.textContent = (id === myId ? 'You · ' : '') + String(person.name || 'Family member').slice(0, 40);
    const lastSeen = document.createElement('span');
    lastSeen.className = 'last-seen';
    lastSeen.textContent = 'Last seen ' + timeAgo(person.timestamp);
    li.append(name, lastSeen);
    if (person.sos === true) {
      const sos = document.createElement('span');
      sos.className = 'sos-tag';
      sos.textContent = 'SOS ACTIVE';
      li.append(sos);
    }
    if (stale) {
      const offline = document.createElement('span');
      offline.className = 'stale-tag';
      offline.textContent = 'Possibly offline';
      li.append(offline);
    }
    const focus = () => focusOn(person.lat, person.lng);
    li.addEventListener('click', focus);
    li.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        focus();
      }
    });
    list.append(li);
  });
}
