# Family Live Location Tracker

A consent-based family location-sharing prototype built with vanilla JavaScript, Leaflet and Firebase Realtime Database.

## What works

- Email/password sign-in and an admin approval gate.
- Live GPS sharing while the approved member keeps the app open.
- A family sidebar with last-seen state and map focus.
- SOS status visible to other approved family members.
- Database rules that restrict location reads to approved accounts and location writes to each member's own record.

The Games and shake-detection controls are intentionally marked as coming soon; they are not wired up yet.

## Firebase setup

1. In Firebase Console, enable **Authentication → Email/Password**.
2. Create a **Realtime Database** in the configured project.
3. Deploy the included rules:

   ```bash
   npm install -g firebase-tools
   firebase login
   firebase deploy --only database
   ```

4. Open **Authentication → Users**, create your own account in the app, and copy its Firebase UID.
5. In **Realtime Database → Data**, manually create this first-admin record:

   ```json
   {
     "admins": {
       "YOUR_FIREBASE_UID": true
     }
   }
   ```

   Replace the placeholder with your actual UID. Client-side rules do not permit users to add themselves as admins.
6. In the database, set `approved/YOUR_FIREBASE_UID` to `true` so your admin account can enter the map.
7. When another person requests access, find their UID in Authentication → Users and set `approved/THEIR_UID` to `true`. Their pending request is visible to admins under `pending`.

To revoke access, set the member's `approved/{uid}` value to `false` or remove it. Also delete `locations/{uid}` if their last known location should no longer remain in the database.

## Verify the JavaScript

Node.js 20 or newer is required for the lightweight checks:

\`\`\`bash
npm test
npm run check
\`\`\`

GitHub Actions runs both checks on pushes and pull requests to \`main\`.

## Run locally

Geolocation requires HTTPS or localhost. From the repository root:

```bash
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). Allow location permission only if you intend to share your location with the approved group.

## Privacy and security

- Location sharing starts only after sign-in and explicit admin approval.
- Approved members can read the shared locations; each member can write only their own location record.
- The Firebase web configuration in `js/config.js` is a client identifier, not a server secret. Realtime Database rules are the security boundary.
- Do not add passwords, service-account keys or Admin SDK credentials to this repository.
- Use this only with informed consent from every person whose location is shared. Closing the page stops GPS updates; the last stored point remains until removed or overwritten.
- SOS is a visible status signal, not an emergency-services dispatch system. Contact local emergency services directly when immediate help is needed.
