import admin from 'firebase-admin';

const DATABASE_URL = 'https://family-safety-tracking-default-rtdb.europe-west1.firebasedatabase.app';
const APP_URL = 'https://family-location-tracker.vercel.app/';
const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token'
]);

function getFirebaseAdmin() {
  if (admin.apps.length) return admin;
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawServiceAccount) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured');

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawServiceAccount);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON');
  }
  if (serviceAccount.project_id !== 'family-safety-tracking') {
    throw new Error('Firebase service account belongs to the wrong project');
  }

  admin.initializeApp({
    credential: admin.credential.cert({
      ...serviceAccount,
      private_key: typeof serviceAccount.private_key === 'string'
        ? serviceAccount.private_key.replace(/\\n/g, '\n')
        : serviceAccount.private_key
    }),
    databaseURL: DATABASE_URL
  });
  return admin;
}

function sendJson(response, status, body) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  return response.status(status).json(body);
}

export function createSosPushHandler({ getAdmin = getFirebaseAdmin } = {}) {
  return async function sosPushHandler(request, response) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendJson(response, 405, { error: 'Method not allowed' });
    }

    const authorization = request.headers?.authorization || request.headers?.Authorization || '';
    const match = /^Bearer\\s+([^\\s]+)$/i.exec(authorization);
    if (!match) return sendJson(response, 401, { error: 'Authentication required' });

    let firebaseAdmin;
    try {
      firebaseAdmin = getAdmin();
    } catch (error) {
      console.error('SOS push configuration error:', error.message);
      return sendJson(response, 500, { error: 'SOS push is not configured' });
    }

    let decodedToken;
    try {
      decodedToken = await firebaseAdmin.auth().verifyIdToken(match[1]);
    } catch {
      return sendJson(response, 401, { error: 'Firebase ID token is invalid or expired' });
    }

    const uid = decodedToken.uid;
    if (typeof uid !== 'string' || !uid || uid.includes('/')) {
      return sendJson(response, 401, { error: 'Invalid authenticated user' });
    }

    try {
      const database = firebaseAdmin.database();
      const [approvedSnapshot, senderSnapshot] = await Promise.all([
        database.ref('approved').once('value'),
        database.ref('locations/' + uid).once('value')
      ]);
      const approved = approvedSnapshot.val() || {};
      const senderLocation = senderSnapshot.val() || {};

      if (approved[uid] !== true) {
        return sendJson(response, 403, { error: 'Account is not approved' });
      }
      if (senderLocation.sos !== true || !Number.isFinite(senderLocation.sosAt)) {
        return sendJson(response, 409, { error: 'No active SOS event exists for this account' });
      }

      const sosAt = senderLocation.sosAt;
      const dispatchRef = database.ref('sosPushDispatch/' + uid);
      const lock = await dispatchRef.transaction((current) => {
        if (current && current.sosAt === sosAt &&
            (current.status === 'sent' ||
             (current.status === 'sending' && Date.now() - current.updatedAt < 120000))) {
          return;
        }
        return { sosAt, status: 'sending', updatedAt: Date.now() };
      });

      if (!lock.committed) {
        return sendJson(response, 200, { ok: true, duplicate: true });
      }

      try {
        const tokenSnapshot = await database.ref('pushTokens').once('value');
        const tokenTree = tokenSnapshot.val() || {};
        const targets = [];

        for (const [memberUid, records] of Object.entries(tokenTree)) {
          if (memberUid === uid || approved[memberUid] !== true || !records || typeof records !== 'object') continue;
          for (const [tokenId, record] of Object.entries(records)) {
            const token = typeof record === 'string' ? record : record?.token;
            if (typeof token === 'string' && token.length > 0) {
              targets.push({ memberUid, tokenId, token });
            }
          }
        }

        if (!targets.length) {
          await dispatchRef.update({ status: 'sent', updatedAt: Date.now(), recipientCount: 0 });
          return sendJson(response, 200, { ok: true, sent: 0 });
        }

        const messaging = firebaseAdmin.messaging();
        const removals = {};
        let successCount = 0;
        let failureCount = 0;

        for (let offset = 0; offset < targets.length; offset += 500) {
          const batch = targets.slice(offset, offset + 500);
          const result = await messaging.sendEachForMulticast({
            tokens: batch.map((item) => item.token),
            data: {
              title: 'Family Tracker SOS',
              body: (senderLocation.name || 'A family member') + ' has requested help.',
              senderUid: uid,
              url: APP_URL,
              sosAt: String(sosAt)
            },
            webpush: {
              headers: { Urgency: 'high', TTL: '300' },
              data: { title: 'Family Tracker SOS' }
            }
          });

          successCount += result.successCount || 0;
          failureCount += result.failureCount || 0;
          result.responses.forEach((itemResult, index) => {
            if (itemResult.success) return;
            if (INVALID_TOKEN_CODES.has(itemResult.error?.code)) {
              const item = batch[index];
              removals['pushTokens/' + item.memberUid + '/' + item.tokenId] = null;
            }
          });
        }

        if (Object.keys(removals).length) await database.ref().update(removals);
        await dispatchRef.update({
          status: 'sent',
          updatedAt: Date.now(),
          recipientCount: targets.length,
          successCount,
          failureCount
        });
        return sendJson(response, 200, { ok: true, sent: successCount, failed: failureCount });
      } catch (error) {
        await dispatchRef.update({ status: 'failed', updatedAt: Date.now() }).catch(() => {});
        throw error;
      }
    } catch (error) {
      console.error('SOS push request failed:', error.message);
      return sendJson(response, 500, { error: 'SOS push could not be processed' });
    }
  };
}

export default createSosPushHandler();
