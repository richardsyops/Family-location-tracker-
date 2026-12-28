import { firebaseConfig } from './config.js';

// Firebase compat SDK is loaded before the module entry point in index.html.
// Keep initialization idempotent so every module shares one app instance.
if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

export const db = firebase.database();
export const auth = firebase.auth();
