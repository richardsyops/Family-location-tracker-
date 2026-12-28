import test from 'node:test';
import assert from 'node:assert/strict';
import { isStale, timeAgo, STALE_THRESHOLD_MS } from '../js/utils/time.js';

test('invalid and missing timestamps are treated as stale', () => {
  assert.equal(isStale(null), true);
  assert.equal(isStale('not-a-time'), true);
  assert.equal(timeAgo(null), 'never');
});

test('recent timestamps remain active and future timestamps do not go negative', () => {
  assert.equal(isStale(Date.now() - 1000), false);
  assert.equal(timeAgo(Date.now() + 60_000), 'just now');
});

test('locations older than the heartbeat window are marked stale', () => {
  assert.equal(isStale(Date.now() - STALE_THRESHOLD_MS - 1000), true);
  assert.match(timeAgo(Date.now() - 5 * 60_000), /5m ago/);
});
