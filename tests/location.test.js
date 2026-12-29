import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAdaptiveLocationConfig,
  isValidGpsFix,
  distanceBetweenPoints,
  shouldAcceptGpsFix,
  shouldRecordBreadcrumb
} from '../js/utils/location.js';

test('adaptive polling prioritizes movement and reduces work on low battery', () => {
  assert.deepEqual(getAdaptiveLocationConfig({ speed: 0 }), {
    intervalMs: 60000, maximumAge: 30000, enableHighAccuracy: false
  });
  assert.deepEqual(getAdaptiveLocationConfig({ speed: 10 }), {
    intervalMs: 10000, maximumAge: 5000, enableHighAccuracy: true
  });
  assert.deepEqual(getAdaptiveLocationConfig({ speed: 0, batteryLevel: 12 }), {
    intervalMs: 90000, maximumAge: 60000, enableHighAccuracy: false
  });
  assert.equal(getAdaptiveLocationConfig({ speed: 2, batteryLevel: 25 }).intervalMs, 45000);
});

test('GPS validation rejects malformed coordinates and weak or invalid accuracy', () => {
  assert.equal(isValidGpsFix({ lat: 0, lng: 0, accuracy: 10 }), true);
  assert.equal(isValidGpsFix({ lat: 91, lng: 0, accuracy: 10 }), false);
  assert.equal(isValidGpsFix({ lat: 0, lng: 181, accuracy: 10 }), false);
  assert.equal(isValidGpsFix({ lat: 0, lng: 0, accuracy: 0 }), false);
  assert.equal(isValidGpsFix({ lat: 0, lng: 0, accuracy: 5001 }), false);
});

test('distance calculation is finite and approximately correct', () => {
  const distance = distanceBetweenPoints(
    { lat: 0, lng: 0, accuracy: 5 },
    { lat: 0, lng: 0.001, accuracy: 5 }
  );
  assert.ok(distance > 110 && distance < 112);
  assert.ok(Number.isNaN(distanceBetweenPoints(null, null)));
});

test('GPS jitter is ignored while meaningful movement is accepted', () => {
  const previous = { lat: 0, lng: 0, accuracy: 15, speed: 0 };
  assert.equal(shouldAcceptGpsFix(previous, { lat: 0, lng: 0.00001, accuracy: 15, speed: 0 }), false);
  assert.equal(shouldAcceptGpsFix(previous, { lat: 0, lng: 0.001, accuracy: 15, speed: 0 }), true);
  assert.equal(shouldAcceptGpsFix(previous, { lat: 0, lng: 0.00001, accuracy: 15, speed: 2 }), true);
  assert.equal(shouldAcceptGpsFix(previous, { lat: 91, lng: 0, accuracy: 10 }), false);
});

test('breadcrumbs are recorded only after the configured distance threshold', () => {
  const previous = { lat: 0, lng: 0, accuracy: 5 };
  assert.equal(shouldRecordBreadcrumb(null, previous), true);
  assert.equal(shouldRecordBreadcrumb(previous, { lat: 0, lng: 0.0001, accuracy: 5 }), false);
  assert.equal(shouldRecordBreadcrumb(previous, { lat: 0, lng: 0.0004, accuracy: 5 }), true);
});
