import { isStale } from './utils/time.js';

let map = null;
let myMarker = null;
let accuracyCircle = null;
let lightTiles = null;
let darkTiles = null;
let currentTheme = 'light';
const otherMarkers = {};
const zoneLayers = {};
const markerAnimations = {};

const tileOptions = { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' };

export function initMap() {
  if (map) return map;
  map = L.map('map', { zoomControl: false, preferCanvas: true }).setView([9.082, 8.6753], 6);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const openStreetMapTiles = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  lightTiles = L.tileLayer(openStreetMapTiles, { ...tileOptions, subdomains: 'abc' });
  darkTiles = L.tileLayer(openStreetMapTiles, { ...tileOptions, subdomains: 'abc' });
  lightTiles.addTo(map);
  document.body.dataset.mapTheme = currentTheme;
  window.setTimeout(() => map.invalidateSize(), 120);
  document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);
  window.addEventListener('resize', () => map && map.invalidateSize());
  return map;
}

export function toggleTheme() {
  if (!map) return;
  currentTheme = currentTheme === 'light' ? 'dark' : 'light';
  if (currentTheme === 'dark') { map.removeLayer(lightTiles); darkTiles.addTo(map); }
  else { map.removeLayer(darkTiles); lightTiles.addTo(map); }
  document.body.dataset.mapTheme = currentTheme;
  const button = document.getElementById('theme-toggle');
  if (button) { button.textContent = currentTheme === 'light' ? '☾' : '☀'; button.setAttribute('aria-label', currentTheme === 'light' ? 'Switch to dark map' : 'Switch to light map'); }
}

function animateMarker(marker, destination, key) {
  const previous = markerAnimations[key];
  if (previous) cancelAnimationFrame(previous);
  const start = marker.getLatLng();
  const target = L.latLng(destination[0], destination[1]);
  if (start.distanceTo(target) < 1) { marker.setLatLng(target); return; }
  const started = performance.now();
  const duration = 700;
  function step(now) {
    const progress = Math.min(1, (now - started) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    marker.setLatLng([start.lat + (target.lat - start.lat) * eased, start.lng + (target.lng - start.lng) * eased]);
    if (progress < 1) markerAnimations[key] = requestAnimationFrame(step);
    else { marker.setLatLng(target); delete markerAnimations[key]; }
  }
  markerAnimations[key] = requestAnimationFrame(step);
}
function avatarIcon(person, sos, stale, own = false) {
  const root = document.createElement('div');
  root.className = 'avatar-marker' + (sos ? ' is-sos' : stale ? ' is-idle' : ' is-active') + (own ? ' is-own' : '');
  const initials = document.createElement('span');
  const name = typeof person.name === 'string' ? person.name.trim() : 'Family';
  initials.textContent = name.split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'F';
  root.appendChild(initials);
  const label = document.createElement('small');
  label.textContent = sos ? 'SOS' : name;
  root.appendChild(label);
  return L.divIcon({ className: 'family-avatar-icon', html: root, iconSize: [58, 58], iconAnchor: [29, 29] });
}

export function updateMyPosition(lat, lng, accuracy, name = 'You') {
  if (!map) initMap();
  const point = [lat, lng];
  const person = { name };
  if (!myMarker) {
    myMarker = L.marker(point, { icon: avatarIcon(person, false, false, true), zIndexOffset: 500 }).addTo(map);
    accuracyCircle = L.circle(point, { radius: accuracy, color: '#3b82f6', weight: 1, fillColor: '#60a5fa', fillOpacity: 0.12, className: 'accuracy-halo' }).addTo(map);
    map.setView(point, 16, { animate: true });
  } else {
    animateMarker(myMarker, point, 'own');
    myMarker.setIcon(avatarIcon(person, false, false, true));
    accuracyCircle.setLatLng(point);
    accuracyCircle.setRadius(accuracy);
  }
}

export function focusOn(lat, lng) {
  if (map) map.flyTo([lat, lng], 16, { animate: true, duration: 0.8 });
}

export function recenterOnFamily() {
  if (!map) return;
  const points = [];
  if (myMarker) points.push(myMarker.getLatLng());
  Object.values(otherMarkers).forEach((marker) => points.push(marker.getLatLng()));
  if (points.length === 1) map.flyTo(points[0], 16, { animate: true, duration: 0.9 });
  else if (points.length > 1) map.flyToBounds(L.latLngBounds(points).pad(0.25), { maxZoom: 16, duration: 1 });
}

export function updateOtherMarkers(allLocations, myId) {
  if (!map) initMap();
  const locations = allLocations && typeof allLocations === 'object' ? allLocations : {};
  const validIds = new Set();
  Object.entries(locations).forEach(([id, person]) => {
    if (id === myId || !person || typeof person !== 'object') return;
    const valid = Number.isFinite(person.lat) && Number.isFinite(person.lng) && person.lat >= -90 && person.lat <= 90 && person.lng >= -180 && person.lng <= 180;
    if (!valid) return;
    validIds.add(id);
    const stale = isStale(person.locationTimestamp);
    const icon = avatarIcon(person, person.sos === true, stale);
    if (otherMarkers[id]) { animateMarker(otherMarkers[id], [person.lat, person.lng], id); otherMarkers[id].setIcon(icon); }
    else otherMarkers[id] = L.marker([person.lat, person.lng], { icon }).addTo(map);
  });
  Object.keys(otherMarkers).forEach((id) => {
    if (!validIds.has(id)) { map.removeLayer(otherMarkers[id]); delete otherMarkers[id]; }
  });
}

export function renderSafeZones(zones) {
  if (!map) initMap();
  Object.keys(zoneLayers).forEach((id) => { map.removeLayer(zoneLayers[id]); delete zoneLayers[id]; });
  Object.entries(zones || {}).forEach(([id, zone]) => {
    if (!zone || !Number.isFinite(zone.lat) || !Number.isFinite(zone.lng) || !Number.isFinite(zone.radius)) return;
    zoneLayers[id] = L.circle([zone.lat, zone.lng], { radius: zone.radius, color: '#16a34a', fillColor: '#4ade80', fillOpacity: 0.1, weight: 2 }).addTo(map).bindTooltip(String(zone.name || 'Safe zone'));
  });
}