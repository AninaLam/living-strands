import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { tempJournal } from './helpers.mjs';

const demo = fileURLToPath(new URL('../examples/continuity.mjs', import.meta.url));

for (const answered of [false, true]) {
  const scenario = answered ? 'the answer arrived early' : 'a follow-up is still needed';
  test('four separate processes preserve the changed plan when ' + scenario, () => {
    const privateJournal = tempJournal();
    const out = execFileSync(process.execPath, [demo, ...(answered ? ['--answered'] : [])], {
      encoding: 'utf8', env: { ...process.env, STRANDS_FILE: privateJournal }
    });
    assert.equal(existsSync(privateJournal), false);
    assert.match(out, /Friday .*No question today/);
    assert.match(out, answered ? /Monday .*skips the question/ : /Monday .*ask how the audition went/);
    assert.match(out, /Tuesday .*No repeat question/);
  });
}
