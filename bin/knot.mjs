#!/usr/bin/env node
// knot: tie, list and settle strands from the command line.
//
//   knot "tomorrow at 18:00 — ask how the interview went"
//   knot "worry: within 3 days — she was worried about the exam"
//   knot --kind want "return to the joke about the umbrella"
//   knot --when "2030-05-04 09:00" "ask whether the seedlings came up"
//   knot --dry "friday evening — ask about the concert"     (shows what would be tied, writes nothing)
//   knot --list [--all]
//   knot --due
//   knot --done <id-or-prefix> --reason "asked, it went well"   (alias --settle)
//   knot --snooze <id-or-prefix> --when "2030-05-05 09:00"
//   knot --supersede <id-or-prefix> "the new line"
//   knot --verify
//
// The journal lives at --file <path>, or $STRANDS_FILE, or ./strands.jsonl.
// This tool never sends anything to anyone. It only writes the journal.

import { Strands } from '../src/strands.mjs';
import { parseWhen } from '../src/time.mjs';

const args = process.argv.slice(2);
const consumed = new Set();
const has = (name) => { const i = args.indexOf(name); if (i !== -1) consumed.add(i); return i !== -1; };
function value(...names) {
  for (const name of names) {
    const i = args.indexOf(name);
    if (i === -1) continue;
    consumed.add(i);
    if (args[i + 1] != null && !args[i + 1].startsWith('--')) { consumed.add(i + 1); return args[i + 1]; }
    return '';
  }
  return null;
}

const file = value('--file');
const kind = value('--kind');
const when = value('--when');
const reason = value('--reason');
const doneRef = value('--done', '--settle');
const snoozeRef = value('--snooze');
const supersedeRef = value('--supersede');
const listMode = has('--list');
const allMode = has('--all');
const dueMode = has('--due');
const dry = has('--dry');
const verifyMode = has('--verify');
const json = has('--json');
const help = has('--help') || has('-h');
const line = args.filter((a, i) => !consumed.has(i) && !a.startsWith('--')).join(' ').trim();

const fail = (msg) => { console.error(`knot: ${msg}`); process.exit(1); };
const fmt = (iso) => {
  if (!iso) return 'no due time';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const show = (s) => `${s.id}  (${s.kind})  ${s.text}  [due: ${fmt(s.dueAt)}${s.knockedAt ? ', knocked' : ''}]`;

if (help) {
  console.log('usage: knot "<when> — <what to come back to>" | --list [--all] | --due | --done <id> --reason "..." | --snooze <id> --when <time> | --supersede <id> "<line>" | --verify  [--file path] [--kind promise|worry|want|follow-up] [--when time] [--dry] [--json]');
  process.exit(0);
}

if (dry && (doneRef != null || snoozeRef != null || supersedeRef != null)) {
  fail('--dry previews a new strand only. Nothing written.');
}

let whenDate = null;
if (when != null) {
  whenDate = parseWhen(when);
  if (!whenDate) fail(`--when "${when}" is not a time I can read: use 2030-05-04T09:00 or "2030-05-04 09:00" (local). Nothing written.`);
}

const strands = new Strands(file ? { path: file } : {});
const out = (data, text) => console.log(json ? JSON.stringify(data, null, 2) : text);

try {
  if (verifyMode) {
    const v = strands.verify();
    out(v, v.ok ? `ok: ${v.events} event(s), checksums intact` : `damaged: ${v.problems.map((p) => `line ${p.line} (${p.reason})`).join(', ')}`);
    process.exit(v.ok ? 0 : 2);
  }

  if (listMode) {
    const rows = strands.list({ status: allMode ? 'all' : 'open' });
    out(rows, rows.length
      ? rows.map((s) => (s.status === 'settled' ? `${show(s)}  settled: ${s.settleReason}` : show(s))).join('\n')
      : 'no strands.');
    process.exit(0);
  }

  if (dueMode) {
    const rows = strands.due({ includeKnocked: true });
    out(rows, rows.length ? rows.map(show).join('\n') : 'nothing due.');
    process.exit(0);
  }

  if (doneRef != null) {
    const s = strands.settle(doneRef, reason || 'done by hand');
    out(s, `settled: ${s.text}  (${s.settleReason})`);
    process.exit(0);
  }

  if (snoozeRef != null) {
    if (!whenDate) fail('--snooze needs --when "<time>"');
    const s = strands.snooze(snoozeRef, whenDate, reason || 'snoozed by hand');
    out(s, `snoozed: ${s.text}  [due: ${fmt(s.dueAt)}]`);
    process.exit(0);
  }

  if (!line) fail('nothing to tie. Try: knot "tomorrow at 18:00 — ask how the interview went"');

  const opts = { text: line, ...(kind ? { kind } : {}), ...(whenDate ? { due: whenDate } : {}) };

  if (dry) {
    const preview = strands.preview(opts);
    out(preview, `would tie: ${preview.text}\n  kind: ${preview.kind}\n  due:  ${fmt(preview.dueAt)}${whenDate ? ' (from --when)' : ' (read from the text)'}\n  horizon: ${preview.horizonAt ? fmt(preview.horizonAt) : 'none'}\n  nothing written.`);
    process.exit(0);
  }

  if (supersedeRef != null) {
    const s = strands.supersede(supersedeRef, opts, reason ? { reason } : {});
    out(s, `superseded ${supersedeRef} -> ${show(s)}`);
    process.exit(0);
  }

  const s = strands.tie(opts);
  out(s, s.absorbed ? `already tied: ${show(s)}` : `tied: ${show(s)}`);
} catch (error) {
  fail(error.message);
}
