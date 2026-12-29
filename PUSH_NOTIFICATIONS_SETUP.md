# Free Vercel SOS push backend

This setup sends background SOS notifications through a Vercel Serverless Function at `/api/sos-push`. It does not require Firebase Cloud Functions or the Firebase Blaze plan. The existing `functions/` directory remains in the repository as an optional legacy/reference implementation; it is not used by the web app's SOS push path.

Production app: https://family-location-tracker.vercel.app/

## Required configuration

1. In Firebase Console, open **Project settings → Cloud Messaging → Web Push certificates**. Generate a key pair if one does not exist. Copy the **public** Web Push key.
2. In the repository, set `firebaseMessagingVapidKey` in `js/config.js` to that public key. It is intended to be public and is safe in browser code. Never commit the private VAPID key.
3. In Firebase Console, open **Project settings → Service accounts → Generate new private key** for the `family-safety-tracking` project. Keep the downloaded JSON private.
4. In Vercel, open the **Family Tracker project → Settings → Environment Variables**. Add `FIREBASE_SERVICE_ACCOUNT_JSON` with the entire service-account JSON file contents as its value. Enable it for **Production** (and Preview only if you intentionally test with production Firebase data). Redeploy after adding or changing it.
5. Do not add the service-account JSON to Git, `js/config.js`, a client-side environment variable, or any public file.

The API verifies Firebase ID tokens, checks `approved/{uid} === true`, and independently reads `locations/{uid}` to require `sos === true` plus the numeric `sosAt` event timestamp. It sends data-only high-priority FCM messages to tokens belonging to other approved members. The sender and unapproved accounts are excluded. Invalid/unregistered tokens are removed automatically. A server-side event record prevents duplicate sends for the same active SOS timestamp.

The Admin SDK uses the project's actual Realtime Database endpoint:
`https://family-safety-tracking-default-rtdb.europe-west1.firebasedatabase.app`.
Do not substitute the generic `https://firebaseio.com` host; it is not this project's database endpoint.

## Realtime Database schema

- `locations/{uid}/sos`: active SOS boolean.
- `locations/{uid}/sosAt`: Firebase server timestamp for the current SOS event.
- `approved/{uid}`: approved membership boolean.
- `pushTokens/{uid}/{tokenId}`: FCM registration token and update timestamp.
- `sosPushDispatch/{uid}`: server-managed idempotency state; clients cannot write this node under the deployed default-deny rules.

## Verification

1. Deploy the latest `main` branch to Vercel and add the Production environment variable.
2. Set the public VAPID key in `js/config.js`, commit it to `main`, and wait for the Vercel deployment.
3. Sign in on two devices using two different approved family accounts.
4. Enable notifications on both devices and grant browser permission. Confirm each device has a token under `pushTokens/{uid}`.
5. Background Device B. Activate SOS on Device A. Device B should receive the notification; Device A must not receive its own push.
6. Tap the notification and confirm it opens the production tracker. Cancel the SOS and repeat with the devices reversed.

The request is initiated after the SOS write succeeds. It is non-blocking for the SOS button and for confirmed offline-queued SOS sync. If push dispatch fails, the SOS remains active and the browser logs the dispatch error.

Web push is best-effort, not a guaranteed emergency service. It requires HTTPS, a supported browser, notification permission, a valid public VAPID key, an active service worker, network connectivity, a configured Vercel environment variable, and an available FCM service.
