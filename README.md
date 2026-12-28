# Archived: Family Live Location Tracker (legacy mirror)

> **ARCHIVED — NOT THE SOURCE OF TRUTH**

This repository is **not the source of truth** and should not be used for new development, Firebase configuration or deployment.

## Canonical project

- **Source repository:** https://github.com/Team-Daredevil/Family-location-tracker-
- **Live application:** https://family-location-tracker.vercel.app

All code changes, Firebase Realtime Database rules, custom-claim administration, Cloud Functions and release instructions belong in the canonical repository.

## Important security warning

The Firebase setup instructions previously documented in this legacy repository used an older `admins/{uid}` data model. They are obsolete and do not match the current canonical security rules, which use trusted Firebase Authentication custom claims.

**Do not follow the old admin-seeding instructions in this repository.** In particular, do not create an `admins/{uid}` record or deploy these legacy rules to the production Firebase project.

Use the canonical repository's current README and safety playbook for setup. Its first-admin bootstrap command requires a verified Firebase Auth UID, trusted Application Default Credentials and an explicit typed confirmation.

## Historical contents

The files in this repository are retained for reference only. They may not match the deployed application or the current security model.
