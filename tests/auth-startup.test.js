import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('startup approval checks have a finite timeout and clean up Firebase listeners', async () => {
  const auth = await read('js/auth.js');
  assert.match(auth, /requireApproval\(timeoutMs = 9000\)/);
  assert.match(auth, /setTimeout\(/);
  assert.match(auth, /Access verification timed out/);
  assert.match(auth, /showView\('login'\);\s*armTimeout\(\);/);
  assert.match(auth, /auth\.onAuthStateChanged\([\s\S]*?, fail\)/);
  assert.match(auth, /approvedRef\.off\('value', onApproved\)/);
  assert.match(auth, /rejectedRef\.off\('value', onRejected\)/);
  assert.match(auth, /catch \(error\) \{\s*fail\(error\);\s*\}/);
});

test('approval failures expose retry and logout recovery actions', async () => {
  const auth = await read('js/auth.js');
  const html = await read('index.html');
  assert.match(auth, /showApprovalError\(error, onRetry\)/);
  assert.match(auth, /approvalRetryBtn\.onclick/);
  assert.match(auth, /approvalLogoutBtn\.onclick/);
  assert.match(auth, /await auth\.signOut\(\)/);
  assert.match(html, /id="auth-error-view"/);
  assert.match(html, /id="auth-retry-check"/);
  assert.match(html, /id="auth-error-logout"/);
});

test('main startup routes approval errors to the recoverable auth view', async () => {
  const main = await read('js/main.js');
  assert.match(main, /requireApproval\(9000\)/);
  assert.match(main, /showApprovalError\(error, start\)/);
  assert.match(main, /Access verification failed\. Retry or log out\./);
});

test('service worker advances its shell cache version to invalidate stale scripts', async () => {
  const worker = await read('firebase-messaging-sw.js');
  assert.match(worker, /family-tracker-shell-v8/);
  assert.doesNotMatch(worker, /family-tracker-shell-v7/);
});
