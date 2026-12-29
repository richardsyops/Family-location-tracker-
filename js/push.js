import { auth, db } from './firebase.js';
import { getUserId } from './session.js';
import { firebaseMessagingVapidKey } from './config.js';

let foregroundListener = null;
let refreshListenersReady = false;
let foregroundToastTimer = null;

function statusElement() {
  return document.getElementById('notification-status');
}

function setPushStatus(message, state = 'info') {
  const element = statusElement();
  if (!element) return;
  element.textContent = message;
  element.dataset.state = state;
}

function readinessError() {
  if (!window.isSecureContext) {
    return 'Background SOS notifications require HTTPS. Open the hosted tracker securely.';
  }
  if (!('serviceWorker' in navigator) || !('Notification' in window)) {
    return 'This browser does not support background web notifications.';
  }
  if (!firebaseMessagingVapidKey) {
    return 'Push is not configured: add the public Web Push VAPID key in js/config.js.';
  }
  if (Notification.permission === 'denied') {
    return 'Notifications are blocked. Allow them in this site’s browser settings, then reload.';
  }
  if (!firebase.messaging || typeof firebase.messaging.isSupported !== 'function') {
    return 'Firebase Messaging is unavailable in this browser.';
  }
  return '';
}

async function getMessaging() {
  const error = readinessError();
  if (error) throw new Error(error);
  if (!(await firebase.messaging.isSupported())) {
    throw new Error('Firebase Messaging is not supported by this browser or device.');
  }
  return firebase.messaging();
}

async function getWorkerRegistration() {
  const workerUrl = new URL('../firebase-messaging-sw.js', import.meta.url);
  const scope = new URL('../', import.meta.url).pathname;
  const registration = await navigator.serviceWorker.register(workerUrl, { scope });
  await navigator.serviceWorker.ready;
  if (!registration.active) {
    throw new Error('The Family Tracker notification service worker is not active yet. Reload and retry.');
  }
  return registration;
}

async function hashToken(token) {
  if (!crypto.subtle) {
    throw new Error('Secure browser cryptography is unavailable. Open the tracker over HTTPS.');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function syncPushToken() {
  if (Notification.permission !== 'granted' || !firebaseMessagingVapidKey) return false;
  const uid = getUserId();
  if (!uid) throw new Error('Sign in with an approved family account before enabling notifications.');

  const messaging = await getMessaging();
  const registration = await getWorkerRegistration();
  const token = await messaging.getToken({
    vapidKey: firebaseMessagingVapidKey,
    serviceWorkerRegistration: registration
  });
  if (!token) throw new Error('Firebase did not issue a push token. Check the Web Push certificate.');

  const tokenId = await hashToken(token);
  const tokenRef = db.ref('pushTokens/' + uid);
  let previousTokenId = null;
  try { previousTokenId = localStorage.getItem('family-tracker-push-token-id-' + uid); }
  catch (error) { console.warn('Previous push token ID is unavailable:', error); }

  await tokenRef.child(tokenId).set({
    token,
    updatedAt: firebase.database.ServerValue.TIMESTAMP
  });

  // Remove only the token previously registered by this browser. Other devices
  // using the same family account retain their own independent registrations.
  if (previousTokenId && previousTokenId !== tokenId) {
    await tokenRef.child(previousTokenId).remove();
  }
  try { localStorage.setItem('family-tracker-push-token-id-' + uid, tokenId); }
  catch (error) { console.warn('Push token refresh marker could not be saved:', error); }
  setPushStatus('SOS notifications are enabled on this device.', 'success');
  return true;
}

// Called after the database confirms a live or user-confirmed queued SOS.
// The API re-checks approval and the active SOS state server-side.
export async function dispatchSosPush() {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated Firebase user is available for SOS push.');
  const idToken = await user.getIdToken();
  const response = await fetch('/api/sos-push', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + idToken,
      Accept: 'application/json'
    }
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'SOS push dispatch failed (' + response.status + ').');
  }
  return response.json();
}

function attachForegroundListener(messaging) {
  if (foregroundListener) return;
  foregroundListener = messaging.onMessage((payload) => {
    const data = payload.data || payload.notification || {};
    const title = data.title || 'Family Tracker SOS';
    const body = data.body || 'A family member has requested help.';
    setPushStatus(title + ' · ' + body, 'alert');
    const toast = document.getElementById('toast');
    if (toast) {
      toast.textContent = title + ' · ' + body;
      toast.classList.remove('hidden');
      clearTimeout(foregroundToastTimer);
      foregroundToastTimer = setTimeout(() => toast.classList.add('hidden'), 10000);
    }
    window.dispatchEvent(new CustomEvent('family-tracker:foreground-push', {
      detail: { title, body, senderUid: data.senderUid || null }
    }));
  });
}

export function initPushNotifications() {
  const error = readinessError();
  if (error) {
    setPushStatus(error, 'warning');
    return false;
  }

  getMessaging().then((messaging) => {
    attachForegroundListener(messaging);
    if (Notification.permission === 'granted') {
      syncPushToken().catch((syncError) => {
        console.warn('Push token refresh failed:', syncError);
        setPushStatus(syncError.message || 'Could not refresh this device’s SOS token.', 'warning');
      });
    } else {
      setPushStatus('Enable notifications on this device to receive background SOS alerts.');
    }
  }).catch((messagingError) => {
    setPushStatus(messagingError.message || 'Firebase Messaging is unavailable.', 'warning');
  });

  if (!refreshListenersReady) {
    const refresh = () => {
      if (document.visibilityState === 'visible' && Notification.permission === 'granted') {
        syncPushToken().catch((error) => {
          console.warn('Push token refresh failed:', error);
          setPushStatus(error.message || 'Could not refresh this device’s SOS token.', 'warning');
        });
      }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    refreshListenersReady = true;
  }
  return true;
}

export async function enablePushNotifications() {
  const initialError = readinessError();
  if (initialError) throw new Error(initialError);

  let permission = Notification.permission;
  if (permission === 'default') permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    const message = 'Notification permission was denied. Allow notifications in this site’s browser settings, then try again.';
    setPushStatus(message, 'warning');
    throw new Error(message);
  }

  const messaging = await getMessaging();
  attachForegroundListener(messaging);
  return syncPushToken();
}
