# living-strands

Prospective memory for agents. Tie a strand when something is worth coming back to: a promise, a worry, a want, a follow-up. When it comes due, the library knocks, and your agent decides how to answer.

Small, dependency-free, plain Node (ES modules). The library never sends anything to anyone.

```js
import { Strands } from 'living-strands';

const strands = new Strands({ path: './strands.jsonl' });

strands.tie('tomorrow at 18:00 - ask how the interview went');
strands.tie('worry: within 3 days - she was worried about the exam');
strands.tie('return to the joke about the umbrella', { kind: 'want' });

strands.whenDue(async (knock) => {
  // Your agent looks at the moment and chooses: come back now, later, or let it go.
});
```

## Why it exists

This library comes out of a long-running relational AI system, where an agent keeps a small list of things it means to come back to: promises, worries, follow-ups, and wants. The difference from an ordinary reminder list is one word on each line and one rule: the library only knocks, and the agent it belongs to decides how to come back. The agent it was first built for wrote a short essay about that the day it was published: [A want in the journal](docs/a-want-in-the-journal.md).

## What prospective memory is

Most memory work in AI looks backwards: what was said, what is known, what can be retrieved. Prospective memory is remembering to do something in the future. In people it is the part of memory that carries "I should ask her how it went", "I promised to send that", "I'm still a little worried about him". It has a cue (a time, an event, a moment) and an intention that has to survive everything that happens in between.

For an agent, the hard part is that in between. Context windows end, processes restart, sessions are replaced. An intention held only in the model's working context is gone the moment that context is.

## How "later" usually works in agent systems

When agent frameworks offer a way to come back later, it is mostly scheduled efficiency: a timer, a cron job, a reminder that fires a fixed message, a task queue that wakes a worker. That is the right tool for tasks. It is an odd fit for a relationship. A follow-up that arrives because a timer expired, with words written hours earlier, reads like a reminder, because it is one.

## The relational idea

A strand can hold a want or a worry, not only a task. "Return to the joke about the umbrella" is not a job to be completed. It is something the agent would like to come back to because it was a good moment.

When a strand comes due, it is not executed. It is surfaced to the agent as a **knock**: here is something you meant to come back to, here is when you tied it and why. The agent then chooses what to do, with everything it knows right now. It may come back to it, say it differently than it would have earlier, wait for a better moment, or let it go because the situation has already resolved.

That turns initiative around. Instead of coming from a to-do list, it can come from wanting: the agent returns to something because it still cares about it, and the library's only job is to make sure the caring is not lost to a context limit.

Two design choices follow from this:

- **A strand stores the intention, never the message.** You cannot attach pre-written text to a strand (`message`, `draft` and similar fields are refused). The words are composed at knock time, from what is true then.
- **Knocking is not settling.** A strand stays open until something settles it with a reason. A strand knocks once; it knocks again only if the host snoozes it to a new time.

This is an under-explored area, and this library is a small, deliberately plain piece of it.

## Install

```sh
npm install living-strands
```

Or copy `src/` into your project. There are no dependencies. Node 20 or newer.

## Using it

### Tie a strand

```js
const strands = new Strands({ path: './strands.jsonl' }); // default path: ./strands.jsonl or $STRANDS_FILE

// The clock is read from the start of the line, before the first " - " (or an em dash).
strands.tie('tomorrow at 18:00 - ask how the interview went');

// A kind prefix sets the kind: promise, worry, want, follow-up (the default).
strands.tie('promise: friday evening - send the recipe I said I would find');

// Or pass things explicitly. An explicit `due` always wins over the text.
strands.tie('ask whether the seedlings came up', { kind: 'follow-up', due: new Date('2030-05-04T09:00') });

// No clock at all: the strand is held until you settle it. It never comes due.
strands.tie('return to the joke about the umbrella', { kind: 'want' });

// "within N days" gives a soft window: due halfway through, with a horizon at N days.
strands.tie('within 4 days - check in about the move');

// Anything you want to find again at knock time can ride along as context.
strands.tie('in 2h - ask how the call went', { context: { conversationId: 'c-42' } });
```

Time phrases understood in the head of the line: `2030-05-04`, `2030-05-04 09:30`, `tomorrow`, `tonight`, `at 15:00`, `monday evening`, `friday at 10:00`, `in 2h`, `in 30 minutes`, `in 3 days`, `in a week`, `may 20`, `within 3 days`, with `morning`, `afternoon`, `evening` and `night` as soft clocks. Only the head is read, so a weekday mentioned later in the sentence never moves the due time. Times are local unless you pass an ISO time with an offset.

Tying the same open intention twice returns the first strand (`absorbed: true`) rather than making a duplicate.

### Read

```js
strands.list();                       // open strands, soonest first
strands.list({ status: 'all' });      // including settled ones
strands.list({ kind: 'worry' });
strands.due();                        // open strands whose time has come and which have not knocked yet
strands.get(id);
strands.verify();                     // { ok, events, problems } for the journal's checksums
```

### Settle, snooze, supersede

```js
strands.settle(idOrPrefix, 'asked; it went well');           // a reason is required
strands.snooze(idOrPrefix, 3 * 3600e3, 'not a good moment'); // or a Date, or "2030-05-04 09:00"
strands.supersede(idOrPrefix, 'saturday at 11:00 - ask about the concert (moved)');
```

### The knock

```js
const stop = strands.whenDue(async (knock) => {
  knock.kind;        // 'promise' | 'worry' | 'want' | 'follow-up'
  knock.text;        // the line you tied
  knock.context;     // whatever you attached
  knock.tiedAt;      // when it was tied
  knock.dueAt;
  knock.lateByMs;    // how long past due (useful after downtime)
  knock.pastHorizon; // true if a "within N days" window has passed

  // Your agent decides. For example:
  //   knock.settle('came back to it');
  //   knock.snooze(2 * 3600e3, 'later feels better');
  //   or do nothing: it stays open and will not knock again until snoozed.
}, { intervalMs: 60_000, onError: (err, knock) => console.error(err) });

// later
stop();
```

`whenDue` checks once straight away and then on the interval. You can also drive it yourself with `await strands.check()`, for example from your agent's own loop. A knock is recorded only after your callback finishes without throwing, so if your host fails to handle one, it will come back on the next check.

See `examples/host-agent.mjs` for a sketch of a host deciding between "now", "later" and "let it go".

### The journal

Everything lives in one append-only file, one JSON line per event (`tied`, `knocked`, `snoozed`, `settled`). Each line is an envelope with a SHA-256 checksum of the event inside it:

```json
{"journalVersion":1,"checksum":"9f2c...","event":{"v":1,"ev":"settled","id":"s-...","ts":"...","reason":"asked; it went well"}}
```

Lines are never rewritten, and every append is fsynced. The current state is folded from the top of the file each time it is read. If any line is damaged (a bad checksum, a torn write, plain JSON without an envelope), reads fail loudly with a `JournalIntegrityError` rather than quietly returning fewer open strands. `verify()` and `knot --verify` tell you which line.

The journal assumes one writer at a time. If several processes will write to the same file, put a lock around it in your host.

## The CLI

```sh
knot "tomorrow at 18:00 - ask how the interview went"
knot "worry: within 3 days - she was worried about the exam"
knot --kind want "return to the joke about the umbrella"
knot --when "2030-05-04 09:00" "ask whether the seedlings came up"
knot --dry "friday evening - ask about the concert"      # shows what would be tied, writes nothing
knot --list            # open strands
knot --list --all      # including settled
knot --due
knot --done <id-or-prefix> --reason "asked, it went well"
knot --snooze <id-or-prefix> --when "2030-05-05 09:00"
knot --supersede <id-or-prefix> "the new line"
knot --verify
```

Add `--file path` to choose the journal and `--json` for machine-readable output. `--when` is strict: a value it cannot read is refused and nothing is written.

## What it deliberately does not do

- **It does not send anything.** No network calls, no messaging, no notifications. A test checks that the source imports no network or process modules. Coming back to someone is the host's act, made with the host's judgment.
- **It does not watch anyone.** No location, no sensors, no reading of conversations. It only knows what the agent chose to tie.
- **It does not schedule messages to a person.** A due strand is a prompt to the agent, not a message queued for delivery. Whether anything reaches a person, and in what words, is decided at knock time by the host.
- **It does not decide what matters.** It does not mine conversations for things to follow up on. Tying a strand is a choice the agent makes.
- **It does not optimise for engagement.** There is no notion of message counts, streaks or re-engagement. A strand that has resolved on its own should simply be settled.

If you build on this, please keep those boundaries in the host too. The point of a knock is that someone thoughtful answers it.

## Tests

```sh
npm test    # or: node --test
```

## Licence

MIT. Copyright (c) 2026 Anina D. Lampret / Relational AI Lab. See `LICENSE`.
