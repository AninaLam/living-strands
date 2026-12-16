import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Journal, JournalIntegrityError, Strands } from '../src/index.mjs';
import { tempJournal } from './helpers.mjs';

test('every line is a checksummed envelope', () => {
  const file = tempJournal();
  const s = new Strands({ path: file });
  s.tie('ask how the interview went');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const env = JSON.parse(lines[0]);
  assert.equal(env.journalVersion, 1);
  assert.match(env.checksum, /^[0-9a-f]{64}$/);
  assert.equal(env.event.ev, 'tied');
});

test('the journal is append-only: settling adds a line, never rewrites one', () => {
  const file = tempJournal();
  const s = new Strands({ path: file });
  const a = s.tie('return to the joke about the umbrella', { kind: 'want' });
  const before = fs.readFileSync(file, 'utf8');
  s.settle(a.id, 'brought it back, it landed');
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.startsWith(before));
  assert.equal(after.trim().split('\n').length, 2);
});

test('a tampered line fails loudly instead of quietly shrinking the open set', () => {
  const file = tempJournal();
  const s = new Strands({ path: file });
  s.tie('ask how the interview went');
  s.tie('ask whether the seedlings came up');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  lines[1] = lines[1].replace('seedlings', 'saplings');
  fs.writeFileSync(file, `${lines.join('\n')}\n`);

  assert.throws(() => s.list(), JournalIntegrityError);
  const v = s.verify();
  assert.equal(v.ok, false);
  assert.equal(v.problems[0].line, 2);
  assert.match(v.problems[0].reason, /checksum/);
});

test('a torn final line is reported, and the next append starts on a fresh line', () => {
  const file = tempJournal();
  const s = new Strands({ path: file });
  s.tie('ask how the interview went');
  fs.appendFileSync(file, '{"journalVersion":1,"checks'); // a writer died mid-line
  assert.equal(s.verify().ok, false);

  new Journal(file).append({ v: 1, ev: 'noop', id: 'x', ts: new Date().toISOString() });
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.doesNotThrow(() => JSON.parse(lines[2]));
  assert.equal(s.verify().problems.length, 1); // only the torn line itself
});

test('plain JSON without a checksum is not trusted', () => {
  const file = tempJournal();
  fs.writeFileSync(file, `${JSON.stringify({ ev: 'tied', id: 'forged' })}\n`);
  assert.throws(() => new Strands({ path: file }).list(), /integrity/);
});

test('a missing journal is simply empty', () => {
  const s = new Strands({ path: tempJournal() });
  assert.deepEqual(s.list(), []);
  assert.deepEqual(s.verify(), { ok: true, events: 0, problems: [] });
});
