import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('Cloud Function listens to the actual application SOS schema', async () => {
  const source = await read('functions/index.js');
  assert.match(source, /ref:\s*'\/locations\/\{uid\}\/sos'/);
  assert.match(source, /database\.ref\('approved'\)/);
  assert.match(source, /database\.ref\('locations\/' \+ senderUid\)/);
  assert.match(source, /database\.ref\('pushTokens'\)/);
  assert.doesNotMatch(source, /database\.ref\('users'\)/);
  assert.doesNotMatch(source, /ref:\s*'\/sos\//);
});

test('SOS push sends only on a new active transition to other approved members', async () => {
  const source = await read('functions/index.js');
  assert.match(source, /if \(wasActive \|\| !isActive\) return/);
  assert.match(source, /approved\[uid\] !== true/);
  assert.match(source, /uid === senderUid/);
  assert.match(source, /sendEachForMulticast/);
});

test('SOS push uses high-priority web push and the production click destination', async () => {
  const source = await read('functions/index.js');
  const worker = await read('firebase-messaging-sw.js');
  assert.match(source, /Urgency:\s*'high'/);
  assert.match(source, /url:\s*APP_URL/);
  assert.doesNotMatch(source, /fcmOptions/);
  assert.match(source, /https:\/\/family-location-tracker\.vercel\.app\//);
  assert.match(worker, /onBackgroundMessage/);
  assert.match(worker, /showNotification/);
  assert.match(worker, /notificationclick/);
  assert.ok(worker.indexOf("self.addEventListener('notificationclick'") < worker.indexOf('importScripts('));
  assert.match(worker, /https:\/\/family-location-tracker\.vercel\.app\//);
});

test('FCM invalid and expired registration tokens are removed', async () => {
  const source = await read('functions/index.js');
  assert.match(source, /messaging\/registration-token-not-registered/);
  assert.match(source, /messaging\/invalid-registration-token/);
  assert.match(source, /removals\['pushTokens\/' \+ item\.uid \+ '\/' \+ item\.tokenId\] = null/);
});

test('browser push handles foreground messages, token refresh and missing VAPID setup', async () => {
  const source = await read('js/push.js');
  assert.match(source, /messaging\.onMessage/);
  assert.match(source, /family-tracker:toast/);
  assert.match(source, /family-tracker:foreground-push/);
  assert.match(source, /messaging\.getToken/);
  assert.match(source, /firebaseMessagingVapidKey/);
  assert.match(source, /public Web Push VAPID key/);
  assert.match(source, /Notification\.permission/);
  assert.match(source, /family-tracker-push-token-id-/);
  assert.match(source, /tokenRef\.child\(previousTokenId\)\.remove/);
});

test('push-token database records are scoped to the approved member', async () => {
  const rules = JSON.parse(await read('database.rules.json')).rules;
  assert.match(rules.pushTokens.$uid['.read'], /auth.uid === \$uid/);
  assert.match(rules.pushTokens.$uid['.write'], /auth.uid === \$uid/);
  assert.match(rules.pushTokens.$uid['.write'], /approved/);
  assert.equal(rules.pushTokens.$uid.$tokenId.$other['.validate'], false);
});

test('Cloud Functions uses Node 22 and declares required Firebase SDKs', async () => {
  const pkg = JSON.parse(await read('functions/package.json'));
  assert.equal(pkg.engines.node, '22');
  assert.ok(pkg.dependencies['firebase-admin']);
  assert.ok(pkg.dependencies['firebase-functions']);
});

test('Vercel SOS API requires ID-token auth, approval, and active SOS before dispatch', async () => {
  const api = await read('api/sos-push.js');
  assert.match(api, /verifyIdToken/);
  assert.match(api, /approved\[uid\] !== true/);
  assert.match(api, /senderLocation\.sos !== true/);
  assert.match(api, /sendEachForMulticast/);
  assert.match(api, /messaging\/registration-token-not-registered/);
  assert.match(api, /messaging\/invalid-registration-token/);
});

test('frontend dispatches push after live and confirmed queued SOS writes', async () => {
  const push = await read('js/push.js');
  const sos = await read('js/sos.js');
  const location = await read('js/location.js');
  assert.match(push, /getIdToken\(\)/);
  assert.match(push, /fetch\('\/api\/sos-push'/);
  assert.match(sos, /dispatchSosPush\(\)\.catch/);
  assert.match(location, /dispatchSosPush\(\)\.catch/);
});

test('service worker bypasses the Vercel API route instead of caching or intercepting it', async () => {
  const worker = await read('firebase-messaging-sw.js');
  assert.match(worker, /apiPath/);
  assert.match(worker, /url\.pathname\.startsWith\(apiPath\)/);
});


test('map uses keyless OpenStreetMap tiles with proper attribution in both themes', async () => {
  const map = await read('js/map.js');
  const css = await read('css/map.css');
  assert.match(map, /https:\/\/\{s\}\.tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png/);
  assert.match(map, /OpenStreetMap contributors/);
  assert.doesNotMatch(map, /basemaps\.cartocdn\.com/);
  assert.match(map, /darkTiles = L\.tileLayer\(openStreetMapTiles/);
  assert.match(css, /body\[data-map-theme="dark"\] #map \.leaflet-tile-pane\{filter:invert\(1\)/);
});

test('mobile UX, toast queue, map interpolation and service worker cache are present', async () => {
  const map = await read('js/map.js');
  const sidebar = await read('js/sidebar.js');
  const toast = await read('js/toast.js');
  const worker = await read('firebase-messaging-sw.js');
  assert.match(map, /requestAnimationFrame/);
  assert.match(map, /flyTo\(/);
  assert.match(sidebar, /sheetState/);
  assert.match(toast, /active.length < 4/);
  assert.match(worker, /family-tracker-shell-v8/);
});
