import test from 'node:test';
import assert from 'node:assert/strict';
import { Strands } from '../src/index.mjs';
import { tempJournal, fakeClock, HOUR } from './helpers.mjs';

const start = new Date(2030, 4, 6, 10, 0);

function setup() {
  const now = fakeClock(start);
  return { s: new Strands({ path: tempJournal(), now }), now };
}

test('a due strand knocks once, with what the host needs to decide', async () => {
  const { s, now } = setup();
  s.tie('in 1h — ask how the interview went', { context: { turn: 3 } });
  const knocks = [];
  const stop = s.whenDue((k) => { knocks.push(k); }, { intervalMs: 0, immediate: false });

  await s.check();
  assert.equal(knocks.length, 0); // not yet

  now.advance(90 * 60e3);
  await s.check();
  assert.equal(knocks.length, 1);
  const k = knocks[0];
  assert.equal(k.kind, 'follow-up');
  assert.equal(k.text, 'in 1h — ask how the interview went');
  assert.deepEqual(k.context, { turn: 3 });
  assert.equal(k.lateByMs, 30 * 60e3);

  await s.check();
  assert.equal(knocks.length, 1); // no hammering on the door
  assert.equal(s.list()[0].status, 'open'); // knocking is not settling
  stop();
});

test('the host can settle from inside the knock', async () => {
  const { s, now } = setup();
  s.tie('in 1h — she was worried about the exam', { kind: 'worry' });
  s.whenDue((k) => k.settle('asked; she passed'), { intervalMs: 0, immediate: false });
  now.advance(2 * HOUR);
  await s.check();
  assert.equal(s.list().length, 0);
  assert.equal(s.list({ status: 'settled' })[0].settleReason, 'asked; she passed');
});

test('the host can decide "not now" and snooze', async () => {
  const { s, now } = setup();
  s.tie('in 1h — return to the joke about the umbrella', { kind: 'want' });
  let count = 0;
  s.whenDue((k) => { count += 1; if (count === 1) k.snooze(3 * HOUR, 'she is busy; later feels better'); }, { intervalMs: 0, immediate: false });
  now.advance(2 * HOUR);
  await s.check();
  assert.equal(count, 1);
  now.advance(1 * HOUR);
  await s.check();
  assert.equal(count, 1); // snoozed until 5h after start
  now.advance(3 * HOUR);
  await s.check();
  assert.equal(count, 2); // knocks again when the new time arrives
});

test('a callback that throws is not recorded as a knock, so it comes back', async () => {
  const { s, now } = setup();
  s.tie('in 1h — ask about the bike repair');
  let calls = 0;
  const errors = [];
  s.whenDue(() => { calls += 1; if (calls === 1) throw new Error('host was offline'); }, {
    intervalMs: 0, immediate: false, onError: (e) => errors.push(e.message),
  });
  now.advance(2 * HOUR);
  await s.check();
  await s.check();
  assert.equal(calls, 2);
  assert.deepEqual(errors, ['host was offline']);
  await s.check();
  assert.equal(calls, 2);
});

test('without a watcher nothing is consumed', async () => {
  const { s, now } = setup();
  s.tie('in 1h — ask how the interview went');
  now.advance(2 * HOUR);
  assert.deepEqual(await s.check(), []);
  assert.equal(s.due().length, 1);
});

test('whenDue polls on an interval and stops cleanly', async () => {
  const s = new Strands({ path: tempJournal() });
  s.tie('ask how the interview went', { due: new Date(Date.now() - 1000) });
  const seen = await new Promise((resolve) => {
    const stop = s.whenDue((k) => { stop(); resolve(k.text); }, { intervalMs: 20, immediate: false, unref: false });
  });
  assert.equal(seen, 'ask how the interview went');
});

test('the library never reaches outward: no network or process modules are imported', async () => {
  const fs = await import('node:fs');
  const url = await import('node:url');
  const path = await import('node:path');
  const dir = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..', 'src');
  for (const file of fs.readdirSync(dir)) {
    const code = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(code, /from ['"]node:(http|https|net|dgram|child_process|tls|dns)['"]/, file);
    assert.doesNotMatch(code, /\bfetch\s*\(/, file);
  }
});

test('settling and postponing other due intentions during a check takes effect immediately', async () => {
  const { s, now } = setup();
  const first = s.tie('in 1h - review current plans');
  const resolved = s.tie('in 2h - ask about the audition');
  const later = s.tie('in 3h - ask about the concert');
  now.advance(4 * HOUR);
  const seen = [];
  s.whenDue((k) => {
    seen.push(k.id);
    if (k.id === first.id) {
      s.settle(resolved.id, 'already answered');
      s.snooze(later.id, HOUR, 'concert delayed');
    }
  }, { intervalMs: 0, immediate: false });
  assert.deepEqual(await s.check(), [first.id]);
  assert.deepEqual(seen, [first.id]);
  now.advance(HOUR);
  assert.deepEqual(await s.check(), [later.id]);
});

test('stopping a watcher leaves the rest of the batch due for a future host', async () => {
  const { s, now } = setup();
  const first = s.tie('in 1h - a');
  const second = s.tie('in 2h - b');
  now.advance(3 * HOUR);
  const stop = s.whenDue(() => stop(), { intervalMs: 0, immediate: false });
  assert.deepEqual(await s.check(), [first.id]);
  assert.deepEqual(new Strands({ path: s.path, now }).due().map(x => x.id), [second.id]);
});

test('a direct snooze in the host callback survives the end of the check', async () => {
  const { s, now } = setup();
  const first = s.tie('in 1h - ask about the audition');
  s.whenDue(k => s.snooze(k.id, HOUR), { intervalMs: 0, immediate: false });
  now.advance(HOUR);
  await s.check();
  now.advance(HOUR);
  assert.deepEqual(s.due().map(x => x.id), [first.id]);
});
