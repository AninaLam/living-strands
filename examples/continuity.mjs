// Each scene runs in a new Node process. Only the journal carries the intention.
// A fixed clock makes four days pass in a fraction of a second.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Strands } from '../src/index.mjs';

const scenes = {
  Thursday: '2030-05-02T10:00:00Z',
  Friday:   '2030-05-03T18:00:00Z',
  Monday:   '2030-05-06T18:00:00Z',
  Tuesday:  '2030-05-07T10:00:00Z'
};

async function runScene(day, path, answered) {
  const store = new Strands({ path, now: () => new Date(scenes[day]) });
  if (day === 'Thursday') {
    store.tie('ask how the audition went', { due: scenes.Friday });
    console.log('Thursday   Saved a follow-up for Friday after the audition.');
  } else if (day === 'Friday') {
    const [plan] = store.list();
    store.supersede(plan.id, plan.text, { due: scenes.Monday });
    assert.equal(store.due().length, 0);
    console.log('Friday     The audition moved to Monday. No question today.');
  } else if (day === 'Monday') {
    const seen = [];
    // The host supplies the latest context. The library never reads a chat.
    const stop = store.whenDue(knock => {
      seen.push(knock.text);
      if (answered) {
        console.log('Monday     “I got the part!” The host skips the question.');
        knock.settle('They already shared the news.');
      } else {
        console.log('Monday     One follow-up for the host: ' + knock.text + '.');
        knock.settle('The host chose to ask during the conversation.');
      }
    }, { immediate: false, intervalMs: 0 });
    await store.check();
    stop();
    assert.deepEqual(seen, ['ask how the audition went']);
  } else if (day === 'Tuesday') {
    assert.equal(store.verify().ok, true);
    assert.equal(store.list().length, 0);
    assert.equal(store.due().length, 0);
    console.log('Tuesday    Restarted again. No repeat question.');
  }
}

if (process.argv[2] === '--scene') {
  await runScene(process.argv[3], process.argv[4], process.argv[5] === 'answered');
} else {
  const dir = mkdtempSync(join(tmpdir(), 'living-strands-demo-'));
  try {
    for (const day of Object.keys(scenes)) {
      execFileSync(process.execPath, [
        fileURLToPath(import.meta.url), '--scene', day, join(dir, 'demo.jsonl'),
        process.argv.includes('--answered') ? 'answered' : 'pending'
      ], { stdio: 'inherit' });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
