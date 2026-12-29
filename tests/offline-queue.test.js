import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enqueueOfflineAction,
  getOfflineActionCount,
  hasOfflineAction,
  flushOfflineActions
} from '../js/offline-queue.js';

async function useStorage(callback) {
  const previous = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); }
  };
  try { return await callback(); } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
}

test('offline queue stores one latest action per user and type', async () => {
  await useStorage(() => {
    assert.equal(enqueueOfflineAction('user-a', 'location', { lat: 1, lng: 2 }, 1000), true);
    assert.equal(enqueueOfflineAction('user-a', 'location', { lat: 3, lng: 4 }, 2000), true);
    assert.equal(enqueueOfflineAction('user-b', 'checkin', { status: 'safe' }, 2000), true);
    assert.equal(getOfflineActionCount('user-a', 2000), 1);
    assert.equal(getOfflineActionCount('user-b', 2000), 1);
    assert.equal(hasOfflineAction('user-a', 'location', 2000), true);
    assert.equal(enqueueOfflineAction('../other', 'sos', {}, 2000), false);
    assert.equal(enqueueOfflineAction('user-a', 'unknown', {}, 2000), false);
  });
});

test('offline queue expires actions and does not send another user action', async () => {
  await useStorage(async () => {
    enqueueOfflineAction('user-a', 'location', { lat: 1, lng: 2 }, 1000);
    enqueueOfflineAction('user-b', 'checkin', { status: 'safe' }, 1000);
    let locationSent = 0;
    const sent = await flushOfflineActions('user-a', {
      location: async () => { locationSent += 1; }
    }, 2000);
    assert.equal(sent, 1);
    assert.equal(locationSent, 1);
    assert.equal(getOfflineActionCount('user-a', 2000), 0);
    assert.equal(getOfflineActionCount('user-b', 2000), 1);
  });
});

test('offline SOS requires explicit confirmation before sending', async () => {
  await useStorage(async () => {
    enqueueOfflineAction('user-a', 'sos', { name: 'Member' }, 1000);
    let sent = false;
    const first = await flushOfflineActions('user-a', {
      confirmSOS: async () => false,
      sos: async () => { sent = true; }
    }, 2000);
    assert.equal(first, 0);
    assert.equal(sent, false);
    assert.equal(getOfflineActionCount('user-a', 2000), 0);
  });
});

test('failed queued actions remain available for a later retry', async () => {
  await useStorage(async () => {
    enqueueOfflineAction('user-a', 'checkin', { status: 'safe' }, 1000);
    await flushOfflineActions('user-a', {
      checkin: async () => { throw new Error('network'); }
    }, 2000);
    assert.equal(getOfflineActionCount('user-a', 2000), 1);
  });
});

test('stale queued location fixes are discarded without being counted as synced', async () => {
  await useStorage(async () => {
    enqueueOfflineAction('user-a', 'location', { lat: 1, lng: 2 }, 1000);
    let called = 0;
    const sent = await flushOfflineActions('user-a', {
      location: async () => { called += 1; return false; }
    }, 2000);
    assert.equal(called, 1);
    assert.equal(sent, 0);
    assert.equal(hasOfflineAction('user-a', 'location', 2000), false);
  });
});
