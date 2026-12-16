import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempJournal() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'living-strands-test-')), 'strands.jsonl');
}

// A clock the test can move by hand.
export function fakeClock(start) {
  let t = +start;
  const now = () => new Date(t);
  now.advance = (ms) => { t += ms; };
  now.set = (d) => { t = +d; };
  return now;
}

export const HOUR = 3600e3;
export const DAY = 24 * HOUR;
