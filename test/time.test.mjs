import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTime, parseWhen, splitHead } from '../src/index.mjs';

const now = new Date(2030, 4, 6, 22, 30); // Mon 6 May 2030, 22:30 local
const hm = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];

test('only the head is read for a clock', () => {
  assert.deepEqual(splitHead('tomorrow — ask before friday'), { head: 'tomorrow', body: 'ask before friday' });
  // "friday" lives in the body and must not move the due time
  assert.deepEqual(hm(parseTime('in 50h — check in before friday', now)), hm(new Date(+now + 50 * 3600e3)));
  assert.equal(parseTime('ask how the interview went', now), null);
});

test('dates and clocks', () => {
  assert.deepEqual(hm(parseTime('2030-05-08 09:15 — x', now)), [2030, 5, 8, 9, 15]);
  assert.deepEqual(hm(parseTime('2030-05-08 — x', now)), [2030, 5, 8, 9, 0]);
  assert.deepEqual(hm(parseTime('2030-05-08 evening — x', now)), [2030, 5, 8, 19, 0]);
  assert.deepEqual(hm(parseTime('tomorrow at 6:30', now)), [2030, 5, 7, 6, 30]);
  assert.deepEqual(hm(parseTime('tonight at 23:05', now)), [2030, 5, 6, 23, 5]);
  assert.deepEqual(hm(parseTime('at 08:00', now)), [2030, 5, 7, 8, 0]); // already past today -> tomorrow
  assert.deepEqual(hm(parseTime('may 20 at 10:00', now)), [2030, 5, 20, 10, 0]);
  assert.deepEqual(hm(parseTime('3 may', now)), [2031, 5, 3, 9, 0]); // past -> next year
});

test('weekdays resolve to the next such day', () => {
  assert.deepEqual(hm(parseTime('wednesday at 19:00', now)), [2030, 5, 8, 19, 0]);
  assert.deepEqual(hm(parseTime('monday evening', now)), [2030, 5, 13, 19, 0]); // today's evening has passed
});

test('relative times', () => {
  assert.equal(+parseTime('in 2h', now), +now + 2 * 3600e3);
  assert.equal(+parseTime('in 30 minutes', now), +now + 30 * 60e3);
  assert.deepEqual(hm(parseTime('in 3 days at 10:00', now)), [2030, 5, 9, 10, 0]);
  assert.deepEqual(hm(parseTime('in a week', now)), [2030, 5, 13, 22, 30]);
});

test('parseWhen is strict', () => {
  assert.deepEqual(hm(parseWhen('2030-05-04T09:00')), [2030, 5, 4, 9, 0]);
  assert.deepEqual(hm(parseWhen('2030-05-04 09:00')), [2030, 5, 4, 9, 0]);
  assert.equal(parseWhen('2030-05-04T09:00Z').toISOString(), '2030-05-04T09:00:00.000Z');
  assert.equal(parseWhen('2030-05-04'), null);
  assert.equal(parseWhen('2030-02-31 09:00'), null);
  assert.equal(parseWhen('next tuesday'), null);
});
