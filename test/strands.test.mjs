import test from 'node:test';
import assert from 'node:assert/strict';
import { Strands, KINDS } from '../src/index.mjs';
import { tempJournal, fakeClock, HOUR, DAY } from './helpers.mjs';

const start = new Date(2030, 4, 6, 10, 0); // Mon 6 May 2030, 10:00 local

function store() {
  const now = fakeClock(start);
  return { s: new Strands({ path: tempJournal(), now }), now };
}

test('the four kinds', () => {
  assert.deepEqual([...KINDS], ['promise', 'worry', 'want', 'follow-up']);
  const { s } = store();
  assert.throws(() => s.tie('x', { kind: 'chore' }), /kind must be one of/);
});

test('tie with a clock read from the head of the line', () => {
  const { s } = store();
  const a = s.tie('tomorrow at 18:00 — ask how the interview went');
  assert.equal(a.kind, 'follow-up');
  assert.equal(a.text, 'tomorrow at 18:00 — ask how the interview went');
  assert.equal(new Date(a.dueAt).getDate(), 7);
  assert.equal(new Date(a.dueAt).getHours(), 18);
  assert.equal(a.status, 'open');
});

test('a kind prefix in the text sets the kind', () => {
  const { s } = store();
  const a = s.tie('worry: tonight — she was worried about the exam');
  assert.equal(a.kind, 'worry');
  assert.equal(a.text, 'tonight — she was worried about the exam');
  assert.equal(new Date(a.dueAt).getHours(), 21);
});

test('an explicit due wins over the text', () => {
  const { s } = store();
  const due = new Date(2030, 4, 9, 8, 30);
  const a = s.tie('tomorrow — ask about the concert', { due });
  assert.equal(a.dueAt, due.toISOString());
  const b = s.tie('ask about the bike repair', { due: '2030-05-10 12:00' });
  assert.equal(new Date(b.dueAt).getHours(), 12);
  assert.throws(() => s.tie('x', { due: '2030-05-10' }), /not a time I can read/);
});

test('a strand with no clock is held until settled and never comes due', () => {
  const { s, now } = store();
  const a = s.tie('return to the joke about the umbrella', { kind: 'want' });
  assert.equal(a.dueAt, null);
  now.advance(365 * DAY);
  assert.equal(s.due().length, 0);
  assert.equal(s.list().length, 1);
});

test('within N days gives a soft window', () => {
  const { s } = store();
  const a = s.tie('within 4 days — ask whether the seedlings came up');
  assert.equal(Date.parse(a.dueAt), +start + 2 * DAY);
  assert.equal(Date.parse(a.horizonAt), +start + 4 * DAY);
  const b = s.tie('within 0 days — tiny window');
  assert.equal(Date.parse(b.dueAt), +start + 6 * HOUR); // never sooner than six hours
});

test('due lists only what has arrived, in due order', () => {
  const { s, now } = store();
  s.tie('in 3h — second');
  s.tie('in 1h — first');
  s.tie('in 2 days — later');
  assert.equal(s.due().length, 0);
  now.advance(4 * HOUR);
  assert.deepEqual(s.due().map((x) => x.text), ['in 1h — first', 'in 3h — second']);
});

test('settle needs a reason and is final', () => {
  const { s } = store();
  const a = s.tie('in 1h — ask how the interview went');
  assert.throws(() => s.settle(a.id, ''), /reason/);
  const done = s.settle(a.id, 'asked; she got the job');
  assert.equal(done.status, 'settled');
  assert.equal(done.settleReason, 'asked; she got the job');
  assert.equal(s.list().length, 0);
  assert.equal(s.list({ status: 'settled' }).length, 1);
  assert.throws(() => s.settle(a.id, 'again'), /already settled/);
});

test('settle by unique prefix; ambiguous prefixes are refused', () => {
  const { s } = store();
  const a = s.tie('one thing');
  s.tie('another thing');
  assert.throws(() => s.settle('s-', 'x'), /ambiguous/);
  assert.equal(s.settle(a.id.slice(0, a.id.length - 2), 'done').status, 'settled');
  assert.throws(() => s.settle('nope', 'x'), /unknown strand/);
});

test('tying the same open intention twice returns the first', () => {
  const { s } = store();
  const a = s.tie('ask how the interview went');
  const b = s.tie('Ask how the   interview went');
  assert.equal(b.id, a.id);
  assert.equal(b.absorbed, true);
  assert.equal(s.list().length, 1);
});

test('a strand holds the intention, never a pre-written message', () => {
  const { s } = store();
  assert.throws(() => s.tie({ text: 'ask about the exam', message: 'Hey! How did it go?' }), /not a message written in advance/);
  assert.throws(() => s.tie({ text: 'ask about the exam', draft: '...' }), /not a message/);
});

test('supersede settles the old strand and ties the new one', () => {
  const { s } = store();
  const a = s.tie('friday at 10:00 — ask about the concert');
  const b = s.supersede(a.id, 'saturday at 11:00 — ask about the concert (moved)');
  assert.equal(s.get(a.id).status, 'settled');
  assert.match(s.get(a.id).settleReason, new RegExp(b.id));
  assert.equal(s.list().length, 1);
});

test('context travels with the strand', () => {
  const { s } = store();
  const a = s.tie('in 1h — ask how the interview went', { context: { conversationId: 'c-42', turn: 17 } });
  assert.deepEqual(s.get(a.id).context, { conversationId: 'c-42', turn: 17 });
});

test('state survives a new process: a fresh instance reads the same journal', () => {
  const file = tempJournal();
  const now = fakeClock(start);
  const first = new Strands({ path: file, now });
  const a = first.tie('in 1h — ask how the interview went');
  first.tie('in 2h — ask about the bike repair');
  first.settle(a.id, 'asked');
  const second = new Strands({ path: file, now });
  assert.deepEqual(second.list().map((x) => x.text), ['in 2h — ask about the bike repair']);
});

test('rescheduling the same intention leaves one open replacement after a restart', () => {
  const { s, now } = store();
  const first = s.tie('ask about the audition', { due: new Date(+now() + HOUR) });
  const next = s.supersede(first.id, 'Ask about the audition', { due: new Date(+now() + 2 * HOUR) });
  const restarted = new Strands({ path: s.path, now });
  assert.notEqual(next.id, first.id);
  assert.equal(restarted.get(first.id).status, 'settled');
  assert.deepEqual(restarted.list().map(x => x.id), [next.id]);
  now.advance(HOUR);
  assert.deepEqual(restarted.due(), []);
  now.advance(HOUR);
  assert.deepEqual(restarted.due().map(x => x.id), [next.id]);
  assert.equal(restarted.tie('ask about the audition').id, next.id);
});
