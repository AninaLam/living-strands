import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempJournal } from './helpers.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'knot.mjs');
const knot = (file, ...args) => execFileSync(process.execPath, [BIN, '--file', file, ...args], { encoding: 'utf8' });

test('tie, list, settle from the command line', () => {
  const file = tempJournal();
  assert.match(knot(file, 'in 2h — ask how the interview went'), /^tied: s-/);
  assert.match(knot(file, '--kind', 'want', 'return to the joke about the umbrella'), /\(want\)/);
  const listed = knot(file, '--list');
  assert.match(listed, /ask how the interview went/);
  assert.match(listed, /no due time/);

  const id = JSON.parse(knot(file, '--list', '--json'))[0].id;
  assert.match(knot(file, '--done', id, '--reason', 'asked, it went well'), /settled: .*asked, it went well/);
  assert.equal(JSON.parse(knot(file, '--list', '--json')).length, 1);
  assert.equal(JSON.parse(knot(file, '--list', '--all', '--json')).length, 2);
  assert.match(knot(file, '--verify'), /checksums intact/);
});

test('--dry writes nothing', () => {
  const file = tempJournal();
  const out = knot(file, '--dry', '--when', '2030-05-04 09:00', 'ask whether the seedlings came up');
  assert.match(out, /would tie/);
  assert.match(out, /2030-05-04 09:00 \(from --when\)/);
  assert.equal(fs.existsSync(file), false);
});

test('an unreadable --when refuses and writes nothing', () => {
  const file = tempJournal();
  const r = spawnSync(process.execPath, [BIN, '--file', file, '--when', 'next-ish', 'x'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a time I can read/);
  assert.equal(fs.existsSync(file), false);
});

test('--verify exits non-zero on a damaged journal', () => {
  const file = tempJournal();
  knot(file, 'ask how the interview went');
  fs.appendFileSync(file, 'garbage\n');
  const r = spawnSync(process.execPath, [BIN, '--file', file, '--verify'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /damaged: line 2/);
});

test('dry runs cannot accidentally settle, snooze or replace a strand', () => {
  const file = tempJournal();
  const { id } = JSON.parse(knot(file, '--json', 'ask about the audition'));
  const original = fs.readFileSync(file, 'utf8');
  for (const args of [['--done', id], ['--snooze', id, '--when', '2030-05-04 10:00'], ['--supersede', id, 'another intention']]) {
    const r = spawnSync(process.execPath, [BIN, '--file', file, '--dry', ...args], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--dry/);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  }
});
