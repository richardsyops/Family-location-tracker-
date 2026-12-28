// Everything that touches the Leaflet map. `L` is a global from index.html.
import { isStale } from './utils/time.js';

let map = null;
let myMarker = null;
let accuracyCircle = null;
const otherMarkers = Object.create(null);

function escapeHtml(value) {
  return String(value ?? 'Unknown').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

function validCoordinates(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function initMap() {
  map = L.map('map').setView([9.0820, 8.6753], 6);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19,
    maxNativeZoom: 17
  }).addTo(map);
}

export function updateMyPosition(lat, lng, accuracy) {
  if (!validCoordinates(lat, lng) || !Number.isFinite(accuracy) || accuracy < 0) return;
  if (!myMarker) {
    myMarker = L.marker([lat, lng]).addTo(map);
    accuracyCircle = L.circle([lat, lng], { radius: accuracy, color: '#3388ff', fillOpacity: 0.1 }).addTo(map);
    map.setView([lat, lng], 16);
  } else {
    myMarker.setLatLng([lat, lng]);
    accuracyCircle.setLatLng([lat, lng]);
    accuracyCircle.setRadius(accuracy);
  }
}

export function focusOn(lat, lng) {
  if (map && validCoordinates(lat, lng)) map.setView([lat, lng], 16);
}

function buildIconHtml(person, isSos, stale) {
  const name = escapeHtml(person.name || 'Unknown');
  if (isSos) {
    return '<div class="sos-icon-wrapper"><div style="background:#c0392b;color:white;padding:3px 10px;border-radius:10px;font-size:12px;white-space:nowrap;font-weight:bold;">🆘 ' + name + '</div></div>';
  }
  if (stale) {
    return '<div style="background:#95a5a6;color:white;padding:2px 8px;border-radius:10px;font-size:12px;white-space:nowrap;opacity:0.7;">⚠️ ' + name + '</div>';
  }
  return '<div style="background:#e74c3c;color:white;padding:2px 8px;border-radius:10px;font-size:12px;white-space:nowrap;">' + name + '</div>';
}

export function updateOtherMarkers(allLocations, myId) {
  if (!map) return;
  const locations = allLocations && typeof allLocations === 'object' && !Array.isArray(allLocations) ? allLocations : {};
  Object.keys(locations).forEach((id) => {
    if (id === myId) return;
    const person = locations[id];
    if (!person || !validCoordinates(person.lat, person.lng)) {
      if (otherMarkers[id]) {
        map.removeLayer(otherMarkers[id]);
        delete otherMarkers[id];
      }
      return;
    }
    const icon = L.divIcon({
      className: 'other-user-icon',
      html: buildIconHtml(person, person.sos === true, isStale(person.timestamp)),
      iconSize: null
    });
    if (otherMarkers[id]) {
      otherMarkers[id].setLatLng([person.lat, person.lng]);
      otherMarkers[id].setIcon(icon);
    } else {
      otherMarkers[id] = L.marker([person.lat, person.lng], { icon }).addTo(map);
    }
  });
  Object.keys(otherMarkers).forEach((id) => {
    if (!locations[id]) {
      map.removeLayer(otherMarkers[id]);
      delete otherMarkers[id];
    }
  });
}
