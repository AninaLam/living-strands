// The append-only journal: one JSON envelope per line, each carrying a SHA-256
// checksum of the event it wraps. The journal is the only source of truth; the
// current state of every strand is derived by folding it from the top.
//
// Rules:
//   - lines are only ever appended, never rewritten;
//   - every append is fsynced before it returns;
//   - a line that fails to parse or whose checksum does not match is reported
//     as a problem, and readers refuse to hand back a silently smaller set.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const JOURNAL_VERSION = 1;

export class JournalIntegrityError extends Error {
  constructor(problems, file) {
    const summary = problems.map((p) => `line ${p.line}: ${p.reason}`).join('; ');
    super(`strand journal ${file} failed its integrity check (${summary})`);
    this.name = 'JournalIntegrityError';
    this.problems = problems;
    this.file = file;
  }
}

export function checksum(event) {
  return crypto.createHash('sha256').update(JSON.stringify(event)).digest('hex');
}

export function envelope(event) {
  return JSON.stringify({ journalVersion: JOURNAL_VERSION, checksum: checksum(event), event });
}

export class Journal {
  constructor(file) {
    this.file = path.resolve(file);
  }

  exists() {
    return fs.existsSync(this.file);
  }

  append(event) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const fd = fs.openSync(this.file, 'a+');
    try {
      // If a previous writer died mid-line, start on a fresh line so the new
      // record is never glued onto the torn one.
      const size = fs.fstatSync(fd).size;
      let prefix = '';
      if (size > 0) {
        const last = Buffer.alloc(1);
        fs.readSync(fd, last, 0, 1, size - 1);
        if (last.toString() !== '\n') prefix = '\n';
      }
      fs.writeSync(fd, `${prefix}${envelope(event)}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  // Returns every verified event plus a list of problems. Never throws on
  // damage; callers decide whether damage is fatal.
  read() {
    if (!this.exists()) return { events: [], problems: [] };
    const lines = fs.readFileSync(this.file, 'utf8').split('\n');
    const events = [];
    const problems = [];
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      try {
        const parsed = JSON.parse(line);
        if (parsed?.journalVersion !== JOURNAL_VERSION || !parsed.event || !parsed.checksum) {
          throw new Error('not a checksummed journal record');
        }
        if (checksum(parsed.event) !== parsed.checksum) throw new Error('checksum mismatch');
        events.push(parsed.event);
      } catch (error) {
        problems.push({ line: i + 1, reason: String(error.message || error) });
      }
    });
    return { events, problems };
  }

  // Like read(), but damage is loud.
  readStrict() {
    const result = this.read();
    if (result.problems.length) throw new JournalIntegrityError(result.problems, this.file);
    return result.events;
  }
}
