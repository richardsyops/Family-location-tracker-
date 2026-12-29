# Background SOS push notifications

This setup enables Firebase Cloud Messaging (FCM) web push for the production Family Tracker at https://family-location-tracker.vercel.app/.

## Before deployment

1. Use the Firebase project `family-safety-tracking` and serve the tracker over HTTPS.
2. In Firebase Console, open **Project settings → Cloud Messaging → Web Push certificates**. Generate a key pair if one does not already exist. Copy only the **Key pair / public key** value.
3. Paste that public value into `js/config.js`:
   `export const firebaseMessagingVapidKey = 'YOUR_PUBLIC_WEB_PUSH_VAPID_KEY';`
   Never place the private VAPID key in the repository, browser code, or this file.
4. Confirm Cloud Messaging is enabled and the project is on the **Blaze** plan for Cloud Functions deployment. Review billing before deploying.
5. Ensure the approved family accounts are already present under `approved/{uid}`.

## Actual Realtime Database schema

The current application does **not** use top-level `sos/` or `users/` nodes. Do not create parallel nodes for push. Its existing schema is:

- `locations/{uid}/sos`: boolean SOS state written by `js/sos.js`.
- `locations/{uid}/name`: sender display name.
- `approved/{uid}`: boolean membership approval; admin custom claims are separate.
- `pushTokens/{uid}/{tokenId}`: FCM registration token and server timestamp.

The function listens to `/locations/{uid}/sos`, sends only on a false-to-true activation, and targets other approved accounts with registered tokens. It sends a high-priority data-only Web Push message; the service worker displays it and handles the absolute production URL on click. This avoids relying on `fcm_options.link`, which Firebase documents as unsupported for data-only messages. The sender is excluded. The current `database.rules.json` allows an approved member to read/write only their own push-token records.

## Deploy

From the repository root, after reviewing the rules and confirming the VAPID public key has been committed:

```bash
firebase deploy --only database,functions --project family-safety-tracking
```

The Functions runtime is Node.js 22. The function source is `functions/`; Firebase CLI installs its declared dependencies during deployment. Cloud Functions require Blaze billing.

## Verify on two devices

1. Open https://family-location-tracker.vercel.app/ on Device A and Device B. Use two different approved family accounts.
2. On each device, open **Family** and enable SOS notifications. Grant browser notification permission. The status should say notifications are enabled on that device.
3. Put Device B's browser in the background or lock its screen. Keep its network connection available.
4. On Device A, hold the SOS button until activation is confirmed.
5. Confirm Device B receives a **Family Tracker SOS** notification, even while the app is backgrounded. Tap it and confirm it opens the production tracker.
6. Confirm Device A does not receive its own SOS push. Cancel the SOS from Device A after the test.
7. Repeat with the devices reversed.

If delivery fails, check the Functions logs and FCM token records under `pushTokens/{uid}`. Invalid or expired registration tokens are removed automatically when FCM returns `messaging/registration-token-not-registered` or `messaging/invalid-registration-token`.

## Delivery limitations

Web push is best-effort, not a guaranteed emergency service. It requires HTTPS, a supported browser, notification permission, a valid VAPID public key, an active service worker, network connectivity, and a deployed Cloud Function. iOS web push requires a supported iOS version and, in common cases, an installed Home Screen web app. The tracker must not be treated as a replacement for emergency services.
