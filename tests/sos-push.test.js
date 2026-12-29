import test from 'node:test';
import assert from 'node:assert/strict';
import { createSosPushHandler } from '../api/sos-push.js';

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function makeAdmin({
  uid = 'sender',
  approved = { sender: true, memberA: true, memberB: true, memberUnapproved: false },
  sender = { sos: true, sosAt: 12345, name: 'Ray' },
  tokens = {
    sender: { own: { token: 'sender-token' } },
    memberA: { good: { token: 'member-a-token' }, stale: { token: 'stale-token' } },
    memberB: { other: { token: 'member-b-token' } },
    memberUnapproved: { blocked: { token: 'unapproved-token' } }
  },
  responses
} = {}) {
  const state = {
    approved,
    sender,
    tokens,
    dispatch: null,
    removed: {},
    sentBatches: [],
    verifiedTokens: []
  };
  const database = {
    ref(path = '') {
      return {
        async once() {
          if (path === 'approved') return { val: () => state.approved };
          if (path === 'locations/' + uid) return { val: () => state.sender };
          if (path === 'pushTokens') return { val: () => state.tokens };
          throw new Error('Unexpected read path: ' + path);
        },
        async transaction(update) {
          const next = update(state.dispatch);
          if (next === undefined) return { committed: false, snapshot: { val: () => state.dispatch } };
          state.dispatch = next;
          return { committed: true, snapshot: { val: () => state.dispatch } };
        },
        async update(changes) {
          if (path === '') {
            Object.assign(state.removed, changes);
            for (const key of Object.keys(changes)) {
              const parts = key.split('/');
              if (parts[0] === 'pushTokens' && changes[key] === null) {
                delete state.tokens[parts[1]]?.[parts[2]];
              }
            }
          } else if (path.startsWith('sosPushDispatch/')) {
            Object.assign(state.dispatch, changes);
          }
        }
      };
    }
  };
  const admin = {
    auth: () => ({
      async verifyIdToken(token) {
        state.verifiedTokens.push(token);
        if (token !== 'valid-id-token') throw new Error('invalid token');
        return { uid };
      }
    }),
    database: () => database,
    messaging: () => ({
      async sendEachForMulticast(message) {
        state.sentBatches.push(message);
        return responses || {
          successCount: 2,
          failureCount: 1,
          responses: [
            { success: true },
            { success: false, error: { code: 'messaging/registration-token-not-registered' } },
            { success: true }
          ]
        };
      }
    })
  };
  return { admin, state };
}

async function invoke(options = {}, request = {}) {
  const { admin, state } = makeAdmin(options);
  const handler = createSosPushHandler({ getAdmin: () => admin });
  const response = makeResponse();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer valid-id-token' },
    ...request
  }, response);
  return { response, state };
}

test('SOS push requires POST and a verified Firebase ID token', async () => {
  const { admin } = makeAdmin();
  const handler = createSosPushHandler({ getAdmin: () => admin });
  const methodResponse = makeResponse();
  await handler({ method: 'GET', headers: {} }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);

  const missingResponse = makeResponse();
  await handler({ method: 'POST', headers: {} }, missingResponse);
  assert.equal(missingResponse.statusCode, 401);

  const invalidResponse = makeResponse();
  await handler({ method: 'POST', headers: { authorization: 'Bearer invalid' } }, invalidResponse);
  assert.equal(invalidResponse.statusCode, 401);
});

test('unapproved callers cannot dispatch an SOS push', async () => {
  const { response, state } = await invoke({ approved: { sender: false, memberA: true } });
  assert.equal(response.statusCode, 403);
  assert.equal(state.sentBatches.length, 0);
});

test('a caller without an active SOS and numeric event timestamp cannot dispatch', async () => {
  const inactive = await invoke({ sender: { sos: false, sosAt: 12345 } });
  assert.equal(inactive.response.statusCode, 409);
  assert.equal(inactive.state.sentBatches.length, 0);

  const missingTimestamp = await invoke({ sender: { sos: true } });
  assert.equal(missingTimestamp.response.statusCode, 409);
  assert.equal(missingTimestamp.state.sentBatches.length, 0);
});

test('push targets only other approved members and sends data-only high-priority FCM', async () => {
  const { response, state } = await invoke();
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.sent, 2);
  assert.equal(state.sentBatches.length, 1);
  const payload = state.sentBatches[0];
  assert.deepEqual(payload.tokens, ['member-a-token', 'stale-token', 'member-b-token']);
  assert.equal(payload.tokens.includes('sender-token'), false);
  assert.equal(payload.tokens.includes('unapproved-token'), false);
  assert.equal(payload.data.senderUid, 'sender');
  assert.equal(payload.data.url, 'https://family-location-tracker.vercel.app/');
  assert.equal(payload.webpush.headers.Urgency, 'high');
  assert.equal(payload.webpush.headers.TTL, '300');
  assert.equal('notification' in payload, false);
});

test('invalid and unregistered FCM tokens are deleted from their member records', async () => {
  const { response, state } = await invoke();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(state.removed, { 'pushTokens/memberA/stale': null });
  assert.equal(state.tokens.memberA.stale, undefined);
});

test('a repeated request for the same active SOS event does not send duplicate pushes', async () => {
  const { admin, state } = makeAdmin();
  const handler = createSosPushHandler({ getAdmin: () => admin });
  const first = makeResponse();
  await handler({ method: 'POST', headers: { authorization: 'Bearer valid-id-token' } }, first);
  const second = makeResponse();
  await handler({ method: 'POST', headers: { authorization: 'Bearer valid-id-token' } }, second);
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(state.sentBatches.length, 1);
});
